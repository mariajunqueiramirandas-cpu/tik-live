import type { AudioClip } from "./voice/tts";

interface StoredClip {
  channelId: string;
  data: Buffer;
  mime: string;
  expires: number;
}

interface ProgressiveClip {
  channelId: string;
  mime: string;
  sampleRate: number;
  chunks: Buffer[];
  bytes: number;
  closed: boolean;
  error: unknown | null;
  expires: number;
  waiters: Set<() => void>;
}

/**
 * Pull-based reader over a progressive clip: each `read` returns the next
 * chunk, waiting when the synthesis is still running, and null once the
 * stream ended (cleanly or not — `failed()` tells which).
 */
export interface ClipStreamReader {
  readonly sampleRate: number;
  read(): Promise<Buffer | null>;
  failed(): boolean;
}

/**
 * Short-lived speech audio served to stage clients over HTTP (ADR-0008:
 * audio never travels over the socket). Bounded by age and total size.
 *
 * Clips are either complete (batch synthesis) or progressive: chunks are
 * appended as the provider streams them, and readers — including ones that
 * connect late — pull them in order, waiting while synthesis runs.
 */
export class AudioStore {
  private readonly clips = new Map<string, StoredClip>();
  private readonly streams = new Map<string, ProgressiveClip>();
  private bytes = 0;
  private readonly sweeper: ReturnType<typeof setInterval>;

  constructor(
    private readonly ttlMs = 120_000,
    private readonly maxBytes = 200 * 1024 * 1024,
    private readonly now: () => number = Date.now,
  ) {
    this.sweeper = setInterval(() => this.sweep(), 30_000);
    (this.sweeper as { unref?: () => void }).unref?.();
  }

  put(channelId: string, cueId: string, clip: AudioClip): void {
    this.remove(cueId);
    this.clips.set(cueId, { channelId, data: clip.data, mime: clip.mime, expires: this.now() + this.ttlMs });
    this.bytes += clip.data.length;
    this.evict();
  }

  /** Returns the clip only if it belongs to `channelId` and hasn't expired. */
  get(channelId: string, cueId: string): { data: Buffer; mime: string } | undefined {
    const clip = this.clips.get(cueId);
    if (!clip || clip.channelId !== channelId || clip.expires < this.now()) return undefined;
    return clip;
  }

  /** Whether any audio (complete or progressive) is registered for this cue. */
  has(channelId: string, cueId: string): boolean {
    return this.get(channelId, cueId) !== undefined || this.streamOf(channelId, cueId) !== undefined;
  }

  /**
   * Registers a progressive clip. Idempotent: calling it again for the same
   * cue keeps the existing stream, so prefetch and play can share one URL.
   */
  openStream(channelId: string, cueId: string, mime: string, sampleRate: number): void {
    if (this.clips.has(cueId) || this.streams.has(cueId)) return;
    this.streams.set(cueId, {
      channelId,
      mime,
      sampleRate,
      chunks: [],
      bytes: 0,
      closed: false,
      error: null,
      expires: this.now() + this.ttlMs,
      waiters: new Set(),
    });
  }

  /** Appends a chunk and wakes every reader waiting for more audio. */
  writeChunk(cueId: string, data: Buffer): void {
    const clip = this.streams.get(cueId);
    if (!clip || clip.closed) return;
    clip.chunks.push(data);
    clip.bytes += data.length;
    this.bytes += data.length;
    this.notify(clip);
    this.evict();
  }

  /** Ends the stream: cleanly, or with an error (readers still drain what arrived). */
  closeStream(cueId: string, error?: unknown): void {
    const clip = this.streams.get(cueId);
    if (!clip || clip.closed) return;
    clip.closed = true;
    clip.error = error ?? null;
    this.notify(clip);
  }

  /** A reader over a progressive clip, from the first chunk; null when there's no such stream. */
  createStreamReader(channelId: string, cueId: string): ClipStreamReader | null {
    const clip = this.streamOf(channelId, cueId);
    if (!clip) return null;
    let index = 0;
    const read = (): Promise<Buffer | null> => {
      if (index < clip.chunks.length) return Promise.resolve(clip.chunks[index++] as Buffer);
      if (clip.closed || clip.expires < this.now()) return Promise.resolve(null);
      return new Promise<Buffer | null>((resolve) => {
        const waiter = () => {
          clip.waiters.delete(waiter);
          resolve(read());
        };
        clip.waiters.add(waiter);
      });
    };
    return { sampleRate: clip.sampleRate, read, failed: () => clip.error !== null && index >= clip.chunks.length };
  }

  private streamOf(channelId: string, cueId: string): ProgressiveClip | undefined {
    const clip = this.streams.get(cueId);
    if (!clip || clip.channelId !== channelId || clip.expires < this.now()) return undefined;
    return clip;
  }

  private notify(clip: ProgressiveClip): void {
    for (const waiter of clip.waiters) waiter();
    clip.waiters.clear();
  }

  private evict(): void {
    while (this.bytes > this.maxBytes && this.clips.size + this.streams.size > 1) {
      const oldestBatch = this.clips.keys().next().value as string | undefined;
      const oldestStream = this.streams.keys().next().value as string | undefined;
      if (oldestBatch !== undefined) this.remove(oldestBatch);
      else if (oldestStream !== undefined) this.removeStream(oldestStream);
      else break;
    }
  }

  close(): void {
    clearInterval(this.sweeper);
    for (const clip of this.streams.values()) {
      clip.closed = true;
      this.notify(clip);
    }
    this.clips.clear();
    this.streams.clear();
    this.bytes = 0;
  }

  private remove(cueId: string): void {
    const clip = this.clips.get(cueId);
    if (!clip) return;
    this.bytes -= clip.data.length;
    this.clips.delete(cueId);
  }

  private removeStream(cueId: string): void {
    const clip = this.streams.get(cueId);
    if (!clip) return;
    this.bytes -= clip.bytes;
    clip.closed = true;
    clip.error = new Error("evicted");
    this.streams.delete(cueId);
    this.notify(clip);
  }

  private sweep(): void {
    const now = this.now();
    for (const [id, clip] of this.clips) if (clip.expires < now) this.remove(id);
    for (const [id, clip] of this.streams) if (clip.expires < now) this.removeStream(id);
  }
}
