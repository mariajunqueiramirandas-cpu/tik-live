import type { Emotion } from "@tik-live/shared";

/**
 * Progressive synthesis: float32 LE mono PCM chunks that still arrive after the
 * clip is handed out. `chunks` yields every chunk from the first; `done`
 * resolves with the actual duration in ms once synthesis finishes (or
 * rejects if the stream fails mid-line).
 */
export interface AudioStream {
  chunks: AsyncIterable<Buffer>;
  /** PCM sample rate (Voxtral streams 24 kHz mono float32 LE). */
  sampleRate: number;
  done: Promise<number>;
}

export interface AudioClip {
  mime: string;
  data: Buffer;
  /** Best-effort duration estimate, used as a fallback when no stage reports playback. */
  durationMs: number;
  /** Estimated spend for this clip (USD), from providers billed per request; counts toward the daily cap. */
  costUsd?: number;
  /** Present when the audio is still streaming in; `data` holds the first chunk. */
  stream?: AudioStream;
}

/** Why a voice failed: "account" needs the operator (key, credits, spend limit); the rest pass. */
export type TtsFailure = "account" | "busy" | "unavailable" | "rejected";

/** A synthesis failure with a reason. The line still airs, as captions. */
export class TtsError extends Error {
  readonly retryable: boolean;
  /** From a Retry-After header, when the provider sent one. */
  readonly retryAfterMs: number | undefined;

  constructor(
    message: string,
    readonly reason: TtsFailure,
    options: { retryable?: boolean; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = "TtsError";
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export interface TtsProvider {
  readonly name: string;
  /** Set when the voice speaks only one language (BCP 47); the host is told to speak it. */
  readonly language?: string;
  /** Returns audio for the text, or null for caption-only mode. */
  synthesize(text: string, emotion: Emotion, signal?: AbortSignal): Promise<AudioClip | null>;
  /**
   * Progressive synthesis: resolves once the first audio chunk arrives, with
   * the rest still streaming. Providers without it are synthesized in batch.
   * Falls back to `synthesize` when the stream cannot start.
   */
  synthesizeStream?(text: string, emotion: Emotion, signal?: AbortSignal): Promise<AudioClip | null>;
}

/** Roughly how long it takes to say (or read) a line: ~15 characters per second. */
export function estimateSpeechMs(text: string): number {
  return Math.max(1_200, Math.round((text.length / 15) * 1000));
}

/** Caption-only mode: the stage shows text and the character "talks" without audio. */
export class NoTts implements TtsProvider {
  readonly name = "none";
  async synthesize(): Promise<AudioClip | null> {
    return null;
  }
}

export interface ElevenLabsOptions {
  apiKey: string;
  voiceId: string;
  model: string;
}

/** Per-emotion delivery tweaks. Lower stability = more expressive. */
const STYLE: Partial<Record<Emotion, { stability: number; style: number }>> = {
  excited: { stability: 0.3, style: 0.6 },
  laugh: { stability: 0.3, style: 0.7 },
  surprised: { stability: 0.35, style: 0.5 },
  sad: { stability: 0.6, style: 0.3 },
  thinking: { stability: 0.6, style: 0.2 },
};

const MP3_BITRATE_BPS = 128_000;

/** A counting semaphore: at most `limit` tasks run at once, the rest wait in order. */
export class Limiter {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(public limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }

  get pending(): number {
    return this.waiting.length;
  }
}

/** One limiter for every host in the process: ElevenLabs rate limits are per account (ADR-0012). */
export const elevenLabsLimiter = new Limiter(4);

export class ElevenLabsTts implements TtsProvider {
  readonly name = "elevenlabs";

  constructor(private readonly options: ElevenLabsOptions) {}

  synthesize(text: string, emotion: Emotion, signal?: AbortSignal): Promise<AudioClip> {
    return elevenLabsLimiter.run(() => this.request(text, emotion, signal));
  }

  private async request(text: string, emotion: Emotion, signal?: AbortSignal): Promise<AudioClip> {
    signal?.throwIfAborted();
    const { apiKey, voiceId, model } = this.options;
    const style = STYLE[emotion] ?? { stability: 0.45, style: 0.35 };
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "xi-api-key": apiKey, "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: model,
        voice_settings: { stability: style.stability, similarity_boost: 0.75, style: style.style },
      }),
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`ElevenLabs ${response.status}: ${detail.slice(0, 200)}`);
    }
    const data = Buffer.from(await response.arrayBuffer());
    return { mime: "audio/mpeg", data, durationMs: Math.round((data.length * 8 * 1000) / MP3_BITRATE_BPS) };
  }
}

export interface PocketTtsOptions {
  /** The tts sidecar (services/tts), e.g. http://lantern-tts:8793. */
  url: string;
  secret: string;
  voice: string;
  fetch?: typeof fetch;
}

/** The sidecar batches requests itself; this only keeps one process from queueing past its 503. */
export const pocketLimiter = new Limiter(8);

const POCKET_TIMEOUT_MS = 20_000;

/**
 * Self-hosted Pocket TTS (services/tts, ADR-0021): Brazilian Portuguese on our
 * own CPUs, no per-character bill. WAV, not Ogg/Opus: every browser decodes it
 * and the stream re-encodes the audio anyway, so one lossy pass is enough.
 */
export class PocketTts implements TtsProvider {
  readonly name = "pocket";
  readonly language = "pt-BR";

  constructor(private readonly options: PocketTtsOptions) {}

  synthesize(text: string, _emotion: Emotion, signal?: AbortSignal): Promise<AudioClip> {
    return pocketLimiter.run(() => speakPocket(this.options, text, signal));
  }
}

/** One request to the sidecar. Also used for voice samples in the dashboard. */
export async function speakPocket(options: PocketTtsOptions, text: string, signal?: AbortSignal): Promise<AudioClip> {
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(POCKET_TIMEOUT_MS);
  const response = await (options.fetch ?? fetch)(`${options.url.replace(/\/+$/, "")}/v1/speak`, {
    method: "POST",
    headers: { authorization: `Bearer ${options.secret}`, "content-type": "application/json", accept: "audio/wav" },
    body: JSON.stringify({ text, voice: options.voice, format: "wav" }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const code = await response
      .json()
      .then((body) => (body as { error?: unknown }).error)
      .catch(() => undefined);
    throw new Error(`Pocket TTS ${response.status}${typeof code === "string" ? ` ${code}` : ""}`);
  }
  const data = Buffer.from(await response.arrayBuffer());
  const seconds = Number(response.headers.get("x-tts-seconds"));
  // 24 kHz, 16-bit mono after a 44-byte header, if the header is ever missing.
  const durationMs = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : Math.round(((data.length - 44) / 48_000) * 1000);
  return { mime: "audio/wav", data, durationMs };
}
