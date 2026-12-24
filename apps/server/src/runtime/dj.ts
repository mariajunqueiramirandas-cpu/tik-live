import { djTracksFor, type DjMood, type DjSound, type DjStatus, type DjStyle, type DjTrack } from "@tik-live/shared";

/** Where the DJ's tracks go: the stage hub, which turns ids into stage URLs. */
export interface DjOutput {
  dj(track: DjTrack | null, startedAt?: number, next?: DjTrack): void;
}

/** The tracks on disk (DjCache). */
export interface DjStock {
  stock(tracks: readonly DjTrack[]): void;
  /** Measured length, or undefined while the track isn't on disk. */
  seconds(id: string): number | undefined;
  lastError(): string | null;
  onChange(listener: () => void): () => void;
}

export interface DjOptions {
  stage: DjOutput;
  stock: DjStock;
  /** The energy the show wants now. */
  mood?: () => DjMood;
  /** Styles the creator picked; all of them when unset. */
  styles?: readonly DjStyle[];
  /** The tracks to play, by style. Default the catalog. */
  tracks?: (styles: readonly DjStyle[] | undefined) => readonly DjTrack[];
  random?: () => number;
  now?: () => number;
  /** Runs `fn` after `ms`; returns a canceller. Default setTimeout (tests inject a manual one). */
  after?: (fn: () => void, ms: number) => () => void;
}

/**
 * The next track starts this long before the current one is due to end, so
 * the stage crossfades over its tail instead of leaving a gap.
 */
export const DJ_CROSSFADE_MS = 4_000;
/** A track a stage couldn't play isn't put on again for this long. */
const BENCH_MS = 15 * 60_000;
/** A mood with fewer tracks than this on disk borrows from the rest, so the show doesn't loop two songs. */
const MOOD_MIN = 4;
/** This many failures in a row and it's the stage that can't play, not the tracks: stop skipping, it keeps trying by itself. */
const MAX_SKIPS = 3;

/** What a mood may draw from. The show's normal energy is anything that isn't sleepy. */
const FITS: Record<DjMood, readonly DjMood[]> = { calm: ["calm"], groove: ["groove", "hype"], hype: ["hype"] };

/**
 * The DJ (ADR-0055): plays recorded tracks one after another for as long as
 * the host is on the air. It only puts on tracks that are already on the
 * server's disk, picks what fits the show's mood and was played longest ago,
 * and moves on at once when the stage says a track isn't sounding. With
 * nothing on disk yet it waits, and starts with the first track that lands.
 */
export class Dj {
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly after: (fn: () => void, ms: number) => () => void;
  private tracks: readonly DjTrack[];
  private on = false;
  private current: { track: DjTrack; startedAt: number } | null = null;
  private upcoming: DjTrack | null = null;
  private heard: DjSound | null = null;
  /** The order tracks were played in: a higher number is more recent. */
  private readonly played = new Map<string, number>();
  private plays = 0;
  /** Tracks in a row the stage said it couldn't play. */
  private skips = 0;
  private readonly benched = new Map<string, number>();
  private cancel: (() => void) | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly options: DjOptions) {
    this.tracks = this.tracksFor(options.styles);
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.after =
      options.after ??
      ((fn, ms) => {
        const timer = setTimeout(fn, ms);
        (timer as { unref?: () => void }).unref?.();
        return () => clearTimeout(timer);
      });
  }

  start(): void {
    if (this.on) return;
    this.on = true;
    this.unsubscribe = this.options.stock.onChange(() => {
      if (!this.current) this.advance();
    });
    this.options.stock.stock(this.tracks);
    this.advance();
  }

  stop(): void {
    this.on = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.halt();
  }

  /** The creator changed the styles: what's on finishes, unless it's no longer wanted. */
  setStyles(styles: readonly DjStyle[] | undefined): void {
    this.tracks = this.tracksFor(styles);
    this.upcoming = null;
    if (!this.on) return;
    this.options.stock.stock(this.tracks);
    if (!this.current || !this.tracks.some((t) => t.id === this.current?.track.id)) this.advance();
  }

  /** Puts on another track now, of this mood if one is given. Returns it, or null when nothing is ready. */
  skip(mood?: DjMood): DjTrack | null {
    if (!this.on) return null;
    const before = this.current?.track.id;
    this.advance(mood);
    const track = this.current?.track ?? null;
    return track?.id === before ? null : track;
  }

  /** What the stage on air hears of a track. One that failed or ran out makes way for the next. */
  hear(id: string, sound: DjSound): void {
    if (this.current?.track.id !== id) return;
    const news = sound !== this.heard;
    this.heard = sound;
    if (sound === "playing") this.skips = 0;
    if (sound === "ended") this.advance();
    if (sound !== "failed" || !news) return;
    this.benched.set(id, this.now() + BENCH_MS);
    if (++this.skips <= MAX_SKIPS) this.advance();
  }

  /** The track playing, when it started and when it ends (server clock). */
  nowPlaying(): { track: DjTrack; startedAt: number; endsAt: number } | null {
    const c = this.current;
    return c ? { ...c, endsAt: c.startedAt + c.track.seconds * 1000 } : null;
  }

  status(): DjStatus {
    const playing = this.nowPlaying();
    const ready = this.tracks.filter((t) => this.options.stock.seconds(t.id) !== undefined).length;
    return {
      track: playing && {
        id: playing.track.id,
        title: playing.track.title,
        artist: playing.track.artist,
        endsInSec: Math.max(0, Math.ceil((playing.endsAt - this.now()) / 1000)),
      },
      sound: playing ? this.heard : null,
      stock: { ready, total: this.tracks.length, error: ready < this.tracks.length ? this.options.stock.lastError() : null },
    };
  }

  private tracksFor(styles: readonly DjStyle[] | undefined): readonly DjTrack[] {
    return (this.options.tracks ?? djTracksFor)(styles);
  }

  private halt(): void {
    this.cancel?.();
    this.cancel = null;
    this.upcoming = null;
    this.heard = null;
    if (!this.current) return;
    this.current = null;
    this.options.stage.dj(null);
  }

  private advance(mood: DjMood | undefined = undefined): void {
    if (!this.on) return;
    const wanted = mood ?? this.options.mood?.() ?? "groove";
    // What was announced as next plays next, unless the show changed since. (With one track on disk, "next" was that one again.)
    const planned = this.upcoming && this.upcoming.id !== this.current?.track.id && this.playable(this.upcoming) && this.rested(this.upcoming) && FITS[wanted].includes(this.upcoming.mood) ? this.upcoming : null;
    const track = planned ?? this.draw(wanted, mood ? 1 : MOOD_MIN);
    if (!track) return this.halt();
    this.cancel?.();
    const startedAt = this.now();
    // The catalog's length is what its publisher says; the file's is what will be heard.
    const measured = { ...track, seconds: this.options.stock.seconds(track.id) ?? track.seconds };
    this.current = { track: measured, startedAt };
    this.heard = null;
    this.played.set(track.id, ++this.plays);
    this.upcoming = this.draw(this.options.mood?.() ?? "groove");
    this.options.stage.dj(measured, startedAt, this.upcoming ?? undefined);
    this.cancel = this.after(() => this.advance(), Math.max(1_000, measured.seconds * 1000 - DJ_CROSSFADE_MS));
  }

  private playable(track: DjTrack): boolean {
    return this.options.stock.seconds(track.id) !== undefined;
  }

  private rested(track: DjTrack): boolean {
    return this.now() >= (this.benched.get(track.id) ?? 0);
  }

  /** A track that fits the mood, one of those not played for longest. The one that's on only when there's no other. `enough`: with fewer fitting, any will do. */
  private draw(mood: DjMood, enough = MOOD_MIN): DjTrack | null {
    const stocked = this.tracks.filter((t) => this.playable(t));
    if (!stocked.length) return null;
    const rested = stocked.filter((t) => this.rested(t));
    const ready = rested.length ? rested : stocked;
    const on = this.current?.track.id;
    const others = ready.length > 1 ? ready.filter((t) => t.id !== on) : ready;
    const fitting = others.filter((t) => FITS[mood].includes(t.mood));
    const pool = fitting.length >= Math.min(enough, others.length) ? fitting : others;
    const oldest = Math.min(...pool.map((t) => this.played.get(t.id) ?? 0));
    const candidates = pool.filter((t) => (this.played.get(t.id) ?? 0) === oldest);
    return candidates[Math.min(candidates.length - 1, Math.floor(this.random() * candidates.length))] as DjTrack;
  }
}
