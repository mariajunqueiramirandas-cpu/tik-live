import type { VoiceEffect } from "@tik-live/shared";
import { VOICE_RATE, voiceChain } from "./voice-fx";
import { syllableEnvelope, type Envelope, type MouthShape } from "./envelope";

/**
 * Speech playback (ADR-0009): one AudioContext, decoded clips scheduled on
 * the audio clock, an analyser that drives the mouth, and (for cloud
 * broadcast) a capture stream. The next line's audio is prefetched while the
 * current one plays. Lines without audio play a text-derived envelope so the
 * character still talks in captions-only mode.
 */
export interface PlaybackHandle {
  /** Resolves when the line finished (or was stopped). */
  done: Promise<void>;
  /** Seconds the line will take. For a line still streaming in, the best estimate so far; read it live. */
  duration: number;
  /** Seconds of the line heard so far, on the audio clock. Absent without audio: the caller's own clock is right. */
  elapsed?(): number;
  stop(): void;
}

export interface AudioEngineOptions {
  muted?: boolean;
  /** Fixes the AudioContext's rate (cloud broadcast: 48 kHz, what the encoder is told). */
  sampleRate?: number;
  now?: () => number;
  fetch?: (url: string) => Promise<Response>;
}

export type AudioState = "running" | "suspended" | "unavailable";

const PREFETCH_LIMIT = 6;
/**
 * A clip that isn't fetched and decoded this soon after its line is due plays
 * as captions instead: a line that starts late puts the stage out of sync
 * with the show, and the server stops waiting for it a few seconds later.
 */
const LOAD_TIMEOUT_MS = 3_500;
/** Past a clip's length plus this, a line counts as done even if the audio clock never got there (a suspended context). */
const END_SLACK_MS = 1_000;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private output: GainNode | null = null;
  /** Voice, music and sound effects together, before volume and mute. */
  private mix: GainNode | null = null;
  /** A brickwall-ish limiter after the mix: speech near 0 dBFS plus music must not clip. */
  private limiter: DynamicsCompressorNode | null = null;
  private readonly samples = new Float32Array(1024);
  private readonly spectrum = new Uint8Array(512);
  private source: AudioBufferSourceNode | null = null;
  /** Scheduled chunk sources of a progressive (streaming) line, if any. */
  private streamSources: AudioBufferSourceNode[] | null = null;
  private envelope: { fn: Envelope; start: number } | null = null;
  private resolveCurrent: (() => void) | null = null;
  /** Bumped by every play and stop, so a clip that finishes loading late can't start over a newer line. */
  private token = 0;
  private readonly cache = new Map<string, Promise<AudioBuffer | null>>();
  private readonly now: () => number;
  private readonly fetcher: (url: string) => Promise<Response>;
  private muted: boolean;
  private volume = 1;
  /** A gift's effect on the voice (ADR-0054): from the next line on. */
  private effect: VoiceEffect | null = null;
  private readonly stateListeners = new Set<(state: AudioState) => void>();

  constructor(private readonly options: AudioEngineOptions = {}) {
    this.muted = options.muted ?? false;
    this.now = options.now ?? (() => performance.now());
    this.fetcher = options.fetch ?? ((url) => fetch(url));
  }

  /** "running" means sound will play; "suspended" needs a user gesture (see unlock). */
  get state(): AudioState {
    if (typeof AudioContext === "undefined") return "unavailable";
    return this.ensure()?.state === "running" ? "running" : "suspended";
  }

  /** Notifies when autoplay gets unlocked or suspended (for the "tap for sound" prompt). */
  onStateChange(listener: (state: AudioState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  async unlock(): Promise<void> {
    await this.ensure()?.resume();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  /** Puts an effect on the voice from the next line on, or takes it off with null. */
  setVoiceEffect(effect: VoiceEffect | null): void {
    this.effect = effect;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyGain();
  }

  /**
   * The stage's sound as it leaves the engine (voice, music and sound
   * effects), before volume and mute: cloud broadcast capture connects its
   * PCM tap here (ADR-0020).
   */
  tap(): { context: AudioContext; node: AudioNode } | null {
    const ctx = this.ensure();
    return ctx && this.limiter ? { context: ctx, node: this.limiter } : null;
  }

  /**
   * Where music and sound effects join the voice: after the
   * speech analyser, so they don't move the mouth, and before volume, mute
   * and the broadcast tap.
   */
  mixInput(): { context: AudioContext; node: AudioNode } | null {
    const ctx = this.ensure();
    return ctx && this.mix ? { context: ctx, node: this.mix } : null;
  }

  /** Starts fetching and decoding a clip so `play` can start it without delay. */
  prefetch(url: string): void {
    // Progressive clips are fetched fresh in play(): a prefetch would consume
    // the stream into a decode that can only finish once synthesis ends.
    if (url.includes("stream=1")) return;
    void this.load(url);
  }

  /**
   * Plays a line. With `audioUrl`, fetches (or takes the prefetched clip),
   * decodes and schedules it; without one (or if anything fails), plays a
   * silent envelope of `fallbackMs`.
   */
  async play(text: string, audioUrl: string | null, fallbackMs: number): Promise<PlaybackHandle> {
    this.stop();
    const token = this.token;
    const ctx = audioUrl ? this.ensure() : null;
    if (ctx && audioUrl) {
      if (audioUrl.includes("stream=1")) return this.playStreamed(ctx, text, audioUrl, fallbackMs, token);
      const buffer = await this.loadWithin(audioUrl, LOAD_TIMEOUT_MS);
      this.cache.delete(audioUrl);
      // Stopped (or replaced) while loading: start nothing.
      if (token !== this.token) return inertHandle(buffer?.duration ?? fallbackMs / 1000);
      if (buffer && ctx.state === "running") return this.playBuffer(ctx, buffer, token);
    }
    return this.playEnvelope(text, fallbackMs, token);
  }

  /**
   * Progressive playback: the server streams PCM16LE mono chunks as synthesis
   * delivers them. Each chunk becomes a small AudioBuffer scheduled back to
   * back on the audio clock, so sound starts with the first chunk instead of
   * waiting for the whole line. Any failure falls back to the silent envelope.
   */
  private async playStreamed(ctx: AudioContext, text: string, url: string, fallbackMs: number, token: number): Promise<PlaybackHandle> {
    // Same rule as batch clips: no audio within LOAD_TIMEOUT_MS means captions.
    const response = await Promise.race([this.fetcher(url).catch(() => null), nullAfter(LOAD_TIMEOUT_MS)]);
    if (token !== this.token) return inertHandle(fallbackMs / 1000);
    if (!response) return this.playEnvelope(text, fallbackMs, token);
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && response.body && type.startsWith("audio/pcm")) {
      const sampleRate = Number(response.headers.get("x-audio-sample-rate")) || 24_000;
      const reader = response.body.getReader();
      const first = await Promise.race([reader.read().catch(() => null), nullAfter(LOAD_TIMEOUT_MS)]);
      if (token !== this.token) {
        await reader.cancel().catch(() => {});
        return inertHandle(fallbackMs / 1000);
      }
      if (!first || first.done || ctx.state !== "running") {
        await reader.cancel().catch(() => {});
        return this.playEnvelope(text, fallbackMs, token);
      }
      return this.pumpPcm(ctx, reader, first.value, sampleRate, fallbackMs, token);
    }
    // Not a stream after all (expired or evicted): decode whatever came, else captions.
    try {
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (token !== this.token) return inertHandle(buffer.duration);
      if (ctx.state === "running") return this.playBuffer(ctx, buffer, token);
    } catch {
      // falls through to the envelope
    }
    return this.playEnvelope(text, fallbackMs, token);
  }

  private pumpPcm(
    ctx: AudioContext,
    reader: ReadableStreamDefaultReader<Uint8Array>,
    first: Uint8Array,
    sampleRate: number,
    fallbackMs: number,
    token: number,
  ): PlaybackHandle {
    const { effect } = this;
    const rate = effect ? VOICE_RATE[effect] : 1;
    const chain = effect ? voiceChain(ctx, effect, this.analyser!) : null;
    const sources: AudioBufferSourceNode[] = [];
    let nextTime = ctx.currentTime + 0.06;
    let totalSeconds = 0;
    /** How long the line should take until the stream ends and says how long it is. */
    const estimate = fallbackMs / 1000 / rate;
    let leftover = new Uint8Array(0);
    let endedCount = 0;
    let streamDone = false;
    let settled = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;

    const handle: PlaybackHandle = {
      done: Promise.resolve(),
      duration: estimate,
      // What's scheduled minus what's still ahead: holds still while the stream runs dry.
      elapsed: () => Math.max(0, totalSeconds - Math.max(0, nextTime - ctx.currentTime)),
      stop: () => this.stopIf(token),
    };

    handle.done = new Promise<void>((resolve) => {
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        void reader.cancel().catch(() => {});
        // An echo rings out after the line.
        if (chain) setTimeout(() => chain.dispose(), chain.tail * 1000);
        for (const source of sources) {
          try {
            source.onended = null;
            source.stop();
          } catch {
            // already stopped
          }
          source.disconnect();
        }
        if (this.streamSources === sources) this.streamSources = null;
        if (this.resolveCurrent === finish) this.resolveCurrent = null;
        resolve();
      };
      this.resolveCurrent = finish;
      // Hard cap so a stalled stream can never hang the show on this line.
      watchdog = setTimeout(finish, fallbackMs + 20_000);

      void (async () => {
        const scheduleEnd = () => {
          clearTimeout(watchdog);
          if (endedCount >= sources.length) {
            finish();
            return;
          }
          const remainingMs = Math.max(0, (nextTime - ctx.currentTime) * 1000);
          // Backstop if the audio context gets suspended mid-line and `onended` never fires.
          watchdog = setTimeout(finish, remainingMs + END_SLACK_MS);
        };
        const incoming = (async function* (): AsyncGenerator<Uint8Array> {
          yield first;
          for (;;) {
            const { done: readDone, value } = await reader.read();
            if (readDone) return;
            yield value;
          }
        })();
        try {
          for await (const value of incoming) {
            if (token !== this.token) {
              await reader.cancel().catch(() => {});
              return;
            }
            const combined = new Uint8Array(leftover.length + value.length);
            combined.set(leftover);
            combined.set(value, leftover.length);
            const usable = combined.length - (combined.length % 2);
            leftover = combined.slice(usable);
            if (usable === 0) continue;
            const view = new DataView(combined.buffer, combined.byteOffset, usable);
            const samples = new Float32Array(usable / 2);
            for (let i = 0; i < samples.length; i++) samples[i] = (view.getInt16(i * 2, true) as number) / 32768;
            const buffer = ctx.createBuffer(1, samples.length, sampleRate);
            buffer.copyToChannel(samples, 0);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.playbackRate.value = rate;
            source.connect(chain?.input ?? this.analyser!);
            source.onended = () => {
              endedCount += 1;
              if (streamDone && endedCount >= sources.length) finish();
            };
            // Never schedule in the past: a slow network must not glitch.
            nextTime = Math.max(nextTime, ctx.currentTime + 0.02);
            source.start(nextTime);
            nextTime += buffer.duration / rate;
            totalSeconds += buffer.duration / rate;
            sources.push(source);
            // The chunks so far are not the line: the first one is a fraction of a second.
            handle.duration = Math.max(estimate, totalSeconds);
          }
        } catch {
          // Stream broke mid-line: play out what was scheduled, then finish.
        }
        streamDone = true;
        handle.duration = totalSeconds;
        scheduleEnd();
      })();
    });
    this.streamSources = sources;
    return handle;
  }

  stop(): void {
    this.token += 1;
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
      } catch {
        // already stopped
      }
      this.source.disconnect();
      this.source = null;
    }
    if (this.streamSources) {
      for (const source of this.streamSources) {
        try {
          source.onended = null;
          source.stop();
        } catch {
          // already stopped
        }
        source.disconnect();
      }
      this.streamSources = null;
    }
    this.envelope = null;
    // Also takes the line's effect down.
    this.resolveCurrent?.();
    this.resolveCurrent = null;
  }

  /** 0..1 loudness right now, for the mouth and glow. */
  amplitude(): number {
    if ((this.source || this.streamSources) && this.analyser) {
      this.analyser.getFloatTimeDomainData(this.samples);
      let sum = 0;
      for (let i = 0; i < this.samples.length; i++) {
        const v = this.samples[i] as number;
        sum += v * v;
      }
      return Math.min(1, Math.sqrt(sum / this.samples.length) * 4.5);
    }
    if (this.envelope) return this.envelope.fn(this.now() - this.envelope.start);
    return 0;
  }

  /**
   * Rough mouth shape right now. From audio: the balance of energy in the
   * low (round: o, u), and high (wide: i, e) formant bands. From the
   * envelope: the vowel of the current syllable.
   */
  mouthShape(out: MouthShape): MouthShape {
    if ((this.source || this.streamSources) && this.analyser && this.ctx) {
      this.analyser.getByteFrequencyData(this.spectrum);
      const binHz = this.ctx.sampleRate / 2 / this.spectrum.length;
      const low = this.band(250, 700, binHz);
      const mid = this.band(700, 1600, binHz);
      const high = this.band(1800, 3200, binHz);
      const total = low + mid + high;
      if (total < 1) {
        out.round = 0;
        out.wide = 0;
      } else {
        out.round = clamp01((low / total - 0.45) * 3);
        out.wide = clamp01((high / total - 0.2) * 3);
      }
      return out;
    }
    if (this.envelope) return this.envelope.fn.shape(this.now() - this.envelope.start, out);
    out.round = 0;
    out.wide = 0;
    return out;
  }

  get speaking(): boolean {
    return this.source !== null || this.streamSources !== null || this.envelope !== null;
  }

  destroy(): void {
    this.stop();
    this.cache.clear();
    this.stateListeners.clear();
    void this.ctx?.close();
    this.ctx = null;
    this.streamSources = null;
  }

  private band(fromHz: number, toHz: number, binHz: number): number {
    const from = Math.max(0, Math.floor(fromHz / binHz));
    const to = Math.min(this.spectrum.length - 1, Math.ceil(toHz / binHz));
    let sum = 0;
    for (let i = from; i <= to; i++) sum += this.spectrum[i] as number;
    return sum / Math.max(1, to - from + 1);
  }

  /** The clip, or null if it isn't ready within `ms` (it keeps loading for the cache). */
  private loadWithin(url: string, ms: number): Promise<AudioBuffer | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    });
    return Promise.race([this.load(url), late]).finally(() => clearTimeout(timer));
  }

  private load(url: string): Promise<AudioBuffer | null> {
    const cached = this.cache.get(url);
    if (cached) return cached;
    const ctx = this.ensure();
    if (!ctx) return Promise.resolve(null);
    const promise = (async () => {
      try {
        const response = await this.fetcher(url);
        if (!response.ok) return null;
        return await ctx.decodeAudioData(await response.arrayBuffer());
      } catch {
        // Fall back to the silent envelope: captions still play in time.
        return null;
      }
    })();
    this.cache.set(url, promise);
    while (this.cache.size > PREFETCH_LIMIT) this.cache.delete(this.cache.keys().next().value as string);
    return promise;
  }

  private applyGain(): void {
    if (this.output) this.output.gain.value = this.muted ? 0 : this.volume;
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === "undefined") return null;
    const ctx = new AudioContext({ latencyHint: "interactive", ...(this.options.sampleRate ? { sampleRate: this.options.sampleRate } : {}) });
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.5;
    this.output = ctx.createGain();
    this.mix = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.1;
    this.limiter = limiter;
    this.analyser.connect(this.mix).connect(limiter).connect(this.output).connect(ctx.destination);
    ctx.addEventListener("statechange", () => {
      const state: AudioState = ctx.state === "running" ? "running" : "suspended";
      for (const listener of this.stateListeners) listener(state);
    });
    this.ctx = ctx;
    this.applyGain();
    return ctx;
  }

  /** Stops this line only if it's still the one playing. */
  private stopIf(token: number): void {
    if (token === this.token) this.stop();
  }

  private playBuffer(ctx: AudioContext, buffer: AudioBuffer, token: number): PlaybackHandle {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const { effect } = this;
    const rate = effect ? VOICE_RATE[effect] : 1;
    source.playbackRate.value = rate;
    const duration = buffer.duration / rate;
    const chain = effect ? voiceChain(ctx, effect, this.analyser!) : null;
    source.connect(chain?.input ?? this.analyser!);
    this.source = source;
    const done = new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(watchdog);
        source.onended = null;
        // An echo rings out after the line.
        if (chain) setTimeout(() => chain.dispose(), chain.tail * 1000);
        if (this.source === source) {
          try {
            source.stop();
          } catch {
            // already stopped
          }
          source.disconnect();
          this.source = null;
          this.resolveCurrent = null;
        }
        resolve();
      };
      this.resolveCurrent = finish;
      source.onended = finish;
      // If the audio clock stalls (the context got suspended), `onended` never
      // fires: without this the stage would hang on this line for good.
      const watchdog = setTimeout(finish, duration * 1000 + END_SLACK_MS);
    });
    // A hair of lead time keeps the start sample-accurate and glitch-free.
    const startAt = ctx.currentTime + 0.02;
    source.start(startAt);
    return { done, duration, elapsed: () => Math.max(0, ctx.currentTime - startAt), stop: () => this.stopIf(token) };
  }

  private playEnvelope(text: string, durationMs: number, token: number): PlaybackHandle {
    const fn = syllableEnvelope(text, durationMs);
    const envelope = { fn, start: this.now() };
    this.envelope = envelope;
    const done = new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        if (this.envelope === envelope) {
          this.envelope = null;
          this.resolveCurrent = null;
        }
        resolve();
      };
      this.resolveCurrent = finish;
      const timer = setTimeout(finish, durationMs);
    });
    return { done, duration: durationMs / 1000, stop: () => this.stopIf(token) };
  }
}

function inertHandle(duration: number): PlaybackHandle {
  return { done: Promise.resolve(), duration, stop: () => {} };
}

/** Resolves null after `ms`: races a fetch or a first chunk against a deadline. */
function nullAfter(ms: number): Promise<null> {
  return new Promise((resolve) => setTimeout(() => resolve(null), ms));
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
