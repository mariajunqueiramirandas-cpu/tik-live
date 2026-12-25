import { estimateTtsCostUsd, PRODUCT_NAME, type Emotion } from "@tik-live/shared";
import { mp3Seconds } from "../mp3";
import { speakable } from "./speakable";
import { estimateSpeechMs, Limiter, TtsError, type AudioClip, type AudioStream, type TtsProvider } from "./tts";

export interface VoxtralTtsOptions {
  apiKey: string;
  /** Mistral's API root, e.g. https://api.mistral.ai. */
  baseUrl: string;
  /** e.g. voxtral-mini-tts-3-1. */
  model: string;
  /** A Voxtral voice id. Always sent: without one, the model picks a different speaker for every line. */
  voice: string;
  fetch?: typeof fetch;
  /** Wait before the one retry; tests pass 0. */
  retryDelayMs?: number;
  /** Per attempt; tests shorten it. */
  timeoutMs?: number;
}

/** One limiter for every host in the process; VOXTRAL_TTS_MAX_CONCURRENCY sets it. */
export const voxtralLimiter = new Limiter(8);

/** A line usually takes about a second, a voice's first line up to 3 s; past this, the line airs as captions. */
const ATTEMPT_TIMEOUT_MS = 8_000;
const RETRY_DELAY_MS = 400;
/** Waiting longer than this for a rate limit means the line would air too late: caption it instead. */
const MAX_RETRY_AFTER_MS = 2_000;
/**
 * Mistral's `response_format: "pcm"` streams raw 24 kHz mono 32-bit IEEE-754
 * little-endian floats (4 bytes/sample). Our stage audio pipeline carries
 * 24 kHz mono 16-bit signed little-endian PCM (2 bytes/sample).
 */
export const VOXTRAL_PCM_SAMPLE_RATE = 24_000;
const PCM16_BYTES_PER_SECOND = VOXTRAL_PCM_SAMPLE_RATE * 2;
const FLOAT32_BYTES_PER_SAMPLE = 4;

/**
 * Converts 32-bit IEEE-754 little-endian float PCM samples ([-1, 1]) to
 * signed 16-bit little-endian PCM. Non-finite values become silence and
 * out-of-range samples are clamped to prevent wrap-around distortion.
 */
export function float32PcmToInt16(f32: Buffer): Buffer {
  const samples = Math.floor(f32.length / FLOAT32_BYTES_PER_SAMPLE);
  const out = Buffer.allocUnsafe(samples * 2);
  for (let i = 0; i < samples; i++) {
    const v = f32.readFloatLE(i * FLOAT32_BYTES_PER_SAMPLE);
    const clamped = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    const scaled = clamped < 0 ? Math.round(clamped * 32_768) : Math.round(clamped * 32_767);
    out.writeInt16LE(Math.max(-32_768, Math.min(32_767, scaled)), i * 2);
  }
  return out;
}

/** Voxtral 3 emotion tags, mapped from the show's emotions. Neutral lines get none. */
export const VOXTRAL_DIRECTIONS: Record<Emotion, string | null> = {
  neutral: null,
  happy: "happy",
  excited: "excited",
  laugh: "amused",
  surprised: "surprised",
  thinking: "reflective",
  sad: "sad",
  love: "calm",
  mischief: "playful",
  confused: "confused",
  shy: "calm",
  sleepy: "tired",
  proud: "proud",
  pout: "disappointed",
};

/** What Voxtral reads for a line: its emotion tag, then the line in words. Null when nothing is left to say. */
export function voxtralInput(text: string, emotion: Emotion): string | null {
  const words = speakable(text);
  if (!/\p{L}/u.test(words)) return null;
  const direction = VOXTRAL_DIRECTIONS[emotion];
  return direction ? `[emotion=${direction}] ${words}` : words;
}

/** Voxtral TTS through the Mistral API, billed per character of text. */
export class VoxtralTts implements TtsProvider {
  readonly name = "voxtral";

  constructor(private readonly options: VoxtralTtsOptions) {}

  /** The Voxtral voice id this host speaks with. */
  get voice(): string {
    return this.options.voice;
  }

  async synthesize(text: string, emotion: Emotion, signal?: AbortSignal): Promise<AudioClip | null> {
    const input = voxtralInput(text, emotion);
    // Only emoji or symbols: the line airs as a caption.
    if (!input) return null;
    return voxtralLimiter.run(() => speakVoxtral(this.options, input, signal));
  }

  /**
   * Progressive synthesis: resolves once the first PCM chunk arrives, with
   * the rest still streaming over SSE. Any failure before the first chunk
   * falls back to the batch path, so a line never goes silent because
   * streaming misbehaved.
   */
  async synthesizeStream(text: string, emotion: Emotion, signal?: AbortSignal): Promise<AudioClip | null> {
    const input = voxtralInput(text, emotion);
    if (!input) return null;
    return voxtralLimiter.run(async () => {
      try {
        return await speakVoxtralStream(this.options, input, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        // Streaming unavailable (proxy, older API, timeout): batch still works.
        return speakVoxtral(this.options, input, signal);
      }
    });
  }
}

/**
 * One line as an SSE stream of base64 PCM chunks. Resolves with the first
 * chunk in hand; `stream.done` resolves with the real duration when the
 * synthesis finishes and rejects if the stream breaks mid-line.
 */
export async function speakVoxtralStream(options: VoxtralTtsOptions, input: string, signal?: AbortSignal): Promise<AudioClip> {
  signal?.throwIfAborted();
  const timeoutMs = options.timeoutMs ?? ATTEMPT_TIMEOUT_MS;
  // Time out connecting + receiving the first chunk, then let an active stream
  // finish without getting cut off mid-sentence.
  const firstChunkTimeout = new AbortController();
  let timedOut = false;
  const connectTimer = setTimeout(() => {
    timedOut = true;
    firstChunkTimeout.abort();
  }, timeoutMs);
  const fetchSignal = signal ? AbortSignal.any([signal, firstChunkTimeout.signal]) : firstChunkTimeout.signal;

  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(`${options.baseUrl.replace(/\/+$/, "")}/v1/audio/speech`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json", accept: "text/event-stream", "x-title": PRODUCT_NAME },
      body: JSON.stringify({ model: options.model, input, voice_id: options.voice, response_format: "pcm", stream: true }),
      signal: fetchSignal,
    });
  } catch (err) {
    clearTimeout(connectTimer);
    if (signal?.aborted) throw err;
    const why = timedOut ? "timed out" : `unreachable (${err instanceof Error ? err.message : String(err)})`;
    throw new TtsError(`Voxtral TTS stream ${why}`, "unavailable", { retryable: true });
  }
  if (!response.ok || !response.body) {
    clearTimeout(connectTimer);
    throw await failure(response);
  }

  const stream = pcmStreamFromSSE(response, signal);
  const iterator = stream.chunks[Symbol.asyncIterator]();
  // Wait for the first chunk (or the timeout) so a broken stream falls back
  // to batch instead of airing a silent line.
  const first = await raceFirstChunk(iterator, timeoutMs, signal).finally(() => clearTimeout(connectTimer));
  if (!first) {
    await iterator.return?.().catch(() => {});
    throw new TtsError("Voxtral TTS stream sent no audio", "unavailable", { retryable: true });
  }

  const chunks: AsyncIterable<Buffer> = {
    [Symbol.asyncIterator]: () => {
      let sent = false;
      return {
        next: async () => {
          if (!sent) {
            sent = true;
            return { done: false, value: first };
          }
          return iterator.next();
        },
        return: async () => {
          await iterator.return?.();
          return { done: true, value: undefined };
        },
      };
    },
  };
  return {
    mime: "audio/pcm",
    data: first,
    // The emotion tag is a direction, not words to say.
    durationMs: estimateSpeechMs(input.replace(/^\[emotion=[^\]]*\]\s*/, "")),
    costUsd: estimateTtsCostUsd(options.model, Buffer.byteLength(input)),
    stream: { chunks, sampleRate: stream.sampleRate, done: stream.done },
  };
}

/** First chunk within `ms`, or null on timeout/abort/end-of-stream. */
async function raceFirstChunk(iterator: AsyncIterator<Buffer>, ms: number, signal?: AbortSignal): Promise<Buffer | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  const aborted = new Promise<null>((resolve) => {
    signal?.addEventListener("abort", () => resolve(null), { once: true });
  });
  try {
    const result = await Promise.race([iterator.next(), timeout, aborted]);
    if (!result) return null;
    return result.done ? null : (result.value ?? null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads a Voxtral SSE response (`data: {"type":"speech.audio.delta","audio_data":"<base64 float32le PCM>"}`)
 * and converts each chunk to 16-bit signed LE PCM. Any `data:` JSON object with
 * string `audio_data` carries audio; `[DONE]` and `speech.audio.done` end the
 * stream. `done` resolves with the actual duration in ms.
 */
function pcmStreamFromSSE(response: Response, signal?: AbortSignal): AudioStream {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let f32Leftover: Buffer = Buffer.alloc(0);
  let totalPcm16Bytes = 0;
  let resolveDone!: (ms: number) => void;
  let rejectDone!: (err: unknown) => void;
  const done = new Promise<number>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  // Avoid an unhandled rejection when nobody awaits `done` (dropped lines).
  done.catch(() => {});
  const onAbort = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", onAbort, { once: true });

  const chunks = (async function* (): AsyncGenerator<Buffer> {
    let finished = false;
    try {
      read: for (;;) {
        const { done: readDone, value } = await reader.read();
        if (readDone) break;
        buffered += decoder.decode(value, { stream: true });
        // Normalize after joining TCP reads so a CRLF split between reads still parses.
        buffered = buffered.replace(/\r\n/g, "\n");
        let boundary: number;
        while ((boundary = buffered.indexOf("\n\n")) >= 0) {
          const event = buffered.slice(0, boundary);
          buffered = buffered.slice(boundary + 2);
          for (const line of event.split("\n")) {
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            if (payload === "[DONE]") {
              finished = true;
              break read;
            }
            let obj: { audio_data?: unknown; type?: unknown; message?: unknown };
            try {
              obj = JSON.parse(payload) as { audio_data?: unknown; type?: unknown; message?: unknown };
            } catch {
              continue;
            }
            if (obj.type === "error") {
              const detail = typeof obj.message === "string" ? `: ${obj.message.slice(0, 200)}` : "";
              throw new TtsError(`Voxtral TTS stream failed${detail}`, "unavailable", { retryable: true });
            }
            if (typeof obj.audio_data === "string" && obj.audio_data.length > 0) {
              const raw = Buffer.from(obj.audio_data, "base64");
              if (raw.length > 0) {
                const combined = f32Leftover.length > 0 ? Buffer.concat([f32Leftover, raw]) : raw;
                const aligned = combined.length - (combined.length % FLOAT32_BYTES_PER_SAMPLE);
                f32Leftover = aligned < combined.length ? combined.subarray(aligned) : Buffer.alloc(0);
                if (aligned > 0) {
                  const pcm16 = float32PcmToInt16(combined.subarray(0, aligned));
                  totalPcm16Bytes += pcm16.length;
                  yield pcm16;
                }
              }
            }
            if (obj.type === "speech.audio.done") {
              finished = true;
              break read;
            }
          }
        }
      }
      if (finished) await reader.cancel().catch(() => {});
      resolveDone(Math.round((totalPcm16Bytes / PCM16_BYTES_PER_SECOND) * 1000));
    } catch (err) {
      rejectDone(err);
      throw err;
    } finally {
      signal?.removeEventListener("abort", onAbort);
      reader.releaseLock();
    }
  })();

  return { chunks, sampleRate: VOXTRAL_PCM_SAMPLE_RATE, done };
}

/** One line, retried once when Mistral is busy or unreachable. Also used for voice samples in the dashboard. */
export async function speakVoxtral(options: VoxtralTtsOptions, input: string, signal?: AbortSignal): Promise<AudioClip> {
  try {
    return await attempt(options, input, signal);
  } catch (err) {
    if (!(err instanceof TtsError) || !err.retryable || signal?.aborted) throw err;
    const wait = err.retryAfterMs ?? options.retryDelayMs ?? RETRY_DELAY_MS;
    if (wait > MAX_RETRY_AFTER_MS) throw err;
    await delay(wait, signal);
    return attempt(options, input, signal);
  }
}

async function attempt(options: VoxtralTtsOptions, input: string, signal?: AbortSignal): Promise<AudioClip> {
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(options.timeoutMs ?? ATTEMPT_TIMEOUT_MS);
  let response: Response;
  let data: Buffer;
  try {
    response = await (options.fetch ?? fetch)(`${options.baseUrl.replace(/\/+$/, "")}/v1/audio/speech`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json", "x-title": PRODUCT_NAME },
      body: JSON.stringify({ model: options.model, input, voice_id: options.voice, response_format: "mp3" }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw await failure(response);
    const body = (await response.json()) as { audio_data?: unknown };
    if (typeof body.audio_data !== "string") {
      throw new TtsError("Voxtral TTS response had no audio_data", "unavailable", { retryable: true });
    }
    data = Buffer.from(body.audio_data, "base64");
  } catch (err) {
    if (err instanceof TtsError || signal?.aborted) throw err;
    const why = timeout.aborted ? "timed out" : `unreachable (${err instanceof Error ? err.message : String(err)})`;
    throw new TtsError(`Voxtral TTS ${why}`, "unavailable", { retryable: true });
  }
  const seconds = mp3Seconds(data);
  if (data.length === 0 || seconds <= 0) {
    throw new TtsError("Voxtral TTS sent invalid MP3 audio", "unavailable", { retryable: true });
  }
  return {
    mime: "audio/mpeg",
    data,
    durationMs: Math.round(seconds * 1000),
    costUsd: estimateTtsCostUsd(options.model, Buffer.byteLength(input)),
  };
}

/** Mistral's error shape is `{ message }` or `{ error: { message } }`; failed generations aren't billed. */
async function failure(response: Response): Promise<TtsError> {
  const message = await response
    .json()
    .then((body) => {
      const b = body as { message?: unknown; error?: { message?: unknown } };
      return typeof b.message === "string" ? b.message : typeof b.error?.message === "string" ? b.error.message : undefined;
    })
    .catch(() => undefined);
  const detail = `Voxtral TTS ${response.status}${typeof message === "string" ? `: ${message.slice(0, 200)}` : ""}`;
  switch (response.status) {
    // A wrong or disabled key, no credits, a spend limit reached.
    case 401:
    case 402:
    case 403:
      return new TtsError(detail, "account");
    case 429:
      return new TtsError(detail, "busy", { retryable: true, ...retryAfter(response) });
    case 408:
    case 500:
    case 502:
    case 503:
    case 504:
      return new TtsError(detail, "unavailable", { retryable: true, ...retryAfter(response) });
    // 400: an unknown voice or text the provider won't read. Retrying won't change it.
    default:
      return new TtsError(detail, "rejected");
  }
}

function retryAfter(response: Response): { retryAfterMs?: number } {
  const seconds = Number(response.headers.get("retry-after"));
  return response.headers.has("retry-after") && Number.isFinite(seconds) && seconds >= 0 ? { retryAfterMs: seconds * 1000 } : {};
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
