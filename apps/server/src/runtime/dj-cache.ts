import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { DjTrack } from "@tik-live/shared";
import type { Logger } from "../log";
import { mp3Seconds } from "./mp3";

export interface DjCacheOptions {
  dir: string;
  /** False: play only what's already on disk (tests, a server with no way out). */
  fetching?: boolean;
  fetch?: typeof fetch;
  log?: Logger;
  now?: () => number;
  /** Runs `fn` after `ms`; returns a canceller. Default setTimeout. */
  after?: (fn: () => void, ms: number) => () => void;
}

/** The longest catalog file is under 15 MB; anything much bigger isn't the track. */
const MAX_BYTES = 30 * 1024 * 1024;
/** A file much shorter than a track is an excerpt or an error page that sounds like nothing. */
const MIN_SECONDS = 30;
const FETCH_TIMEOUT_MS = 120_000;
/** Fetches at a time: enough to start quickly, gentle on the archives that host the files. */
const CONCURRENCY = 2;
/** A failed track is tried again after this, doubling up to the longest. */
const RETRY_MS = 30_000;
const RETRY_MAX_MS = 30 * 60_000;

/**
 * The DJ's tracks on disk (ADR-0054). `stock` fetches them all ahead of
 * time, in the background, and keeps trying what fails; only a track that is
 * whole on disk counts as ready, so the DJ never puts on one a stage would
 * have to wait for. Files are written next to their final name and renamed
 * into place, so a half-written one is never served, and each one's length is
 * measured, not trusted. Only catalog tracks can be asked for, so this is no
 * open proxy.
 */
export class DjCache {
  private readonly fetcher: typeof fetch;
  private readonly after: (fn: () => void, ms: number) => () => void;
  /** Measured length of every track on disk, in seconds. */
  private readonly lengths = new Map<string, number>();
  private readonly wanted = new Map<string, DjTrack>();
  private readonly queue: DjTrack[] = [];
  private readonly failures = new Map<string, number>();
  private readonly timers = new Map<string, () => void>();
  private readonly listeners = new Set<() => void>();
  private active = 0;
  private error: string | null = null;
  private closed = false;

  constructor(private readonly options: DjCacheOptions) {
    this.fetcher = options.fetch ?? fetch;
    this.after =
      options.after ??
      ((fn, ms) => {
        const timer = setTimeout(fn, ms);
        (timer as { unref?: () => void }).unref?.();
        return () => clearTimeout(timer);
      });
  }

  /** Gets every one of these tracks on disk, in this order, and keeps at it until they are. Safe to call again. */
  stock(tracks: readonly DjTrack[]): void {
    for (const track of tracks) {
      if (this.wanted.has(track.id)) continue;
      this.wanted.set(track.id, track);
      this.queue.push(track);
    }
    this.pump();
  }

  /** The track's length in seconds, as measured in its file; undefined until it's on disk. */
  seconds(id: string): number | undefined {
    return this.lengths.get(id);
  }

  ready(id: string): boolean {
    return this.lengths.has(id);
  }

  /** Why the last fetch that failed did, while something is still missing. */
  lastError(): string | null {
    return this.error;
  }

  /** The track's file, or null when it isn't on disk (or is no longer whole). */
  file(track: DjTrack): string | null {
    return this.lengths.has(track.id) ? this.pathFor(track) : null;
  }

  /** Calls back when a track becomes ready or fails. Returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.closed = true;
    for (const cancel of this.timers.values()) cancel();
    this.timers.clear();
    this.queue.length = 0;
  }

  private pathFor(track: DjTrack): string {
    return path.join(this.options.dir, `${track.id}.mp3`);
  }

  private pump(): void {
    while (!this.closed && this.active < CONCURRENCY) {
      const track = this.queue.shift();
      if (!track) return;
      this.active += 1;
      void this.obtain(track).finally(() => {
        this.active -= 1;
        this.pump();
      });
    }
  }

  private async obtain(track: DjTrack): Promise<void> {
    try {
      const seconds = (await this.measure(track)) ?? (this.options.fetching === false ? undefined : await this.download(track));
      if (seconds === undefined) return;
      this.lengths.set(track.id, seconds);
      this.failures.delete(track.id);
      if (this.failures.size === 0) this.error = null;
    } catch (err) {
      if (this.closed) return;
      const failures = (this.failures.get(track.id) ?? 0) + 1;
      this.failures.set(track.id, failures);
      this.error = reason(track, err);
      this.options.log?.warn(`dj: could not get "${track.title}": ${this.error}`);
      const cancel = this.after(
        () => {
          this.timers.delete(track.id);
          this.queue.push(track);
          this.pump();
        },
        Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (failures - 1)),
      );
      this.timers.set(track.id, cancel);
    }
    for (const listener of this.listeners) listener();
  }

  /** The length of the file on disk; undefined when there's none, or it isn't a whole track (fetch it again). */
  private async measure(track: DjTrack): Promise<number | undefined> {
    const file = Bun.file(this.pathFor(track));
    if (!(await file.exists())) return undefined;
    const seconds = mp3Seconds(new Uint8Array(await file.arrayBuffer()));
    return seconds >= MIN_SECONDS ? seconds : undefined;
  }

  private async download(track: DjTrack): Promise<number> {
    const target = this.pathFor(track);
    const partial = `${target}.${process.pid}.part`;
    try {
      await mkdir(this.options.dir, { recursive: true });
      const response = await this.fetcher(track.upstream, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "follow" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const declared = Number(response.headers.get("content-length") ?? 0);
      if (declared > MAX_BYTES) throw new Error(`file too big (${declared} bytes)`);
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.byteLength > MAX_BYTES) throw new Error(`file too big (${data.byteLength} bytes)`);
      const seconds = mp3Seconds(data);
      if (seconds < MIN_SECONDS) throw new Error("not a whole MP3");
      await Bun.write(partial, data);
      await rename(partial, target);
      this.options.log?.info(`dj: got "${track.title}" (${Math.round(data.byteLength / 1024)} KB, ${Math.round(seconds)} s)`);
      return seconds;
    } catch (err) {
      await rm(partial, { force: true }).catch(() => {});
      throw err;
    }
  }
}

/** "archive.org: HTTP 503": who failed and how, short enough for the studio. */
function reason(track: DjTrack, err: unknown): string {
  const text = err instanceof Error ? (err.name === "TimeoutError" ? "timeout" : err.message) : String(err);
  return `${new URL(track.upstream).hostname}: ${text}`.slice(0, 160);
}

/**
 * Parses a single-range `Range: bytes=...` header against a file of `size`
 * bytes: the inclusive byte range, "invalid" (answer 416), or null (no usable
 * range: send the whole file).
 */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, from, to] = match as unknown as [string, string, string];
  if (!from && !to) return "invalid";
  if (!from) {
    const suffix = Number(to);
    if (suffix === 0) return "invalid";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(from);
  const end = to ? Math.min(Number(to), size - 1) : size - 1;
  if (start >= size || end < start) return "invalid";
  return { start, end };
}
