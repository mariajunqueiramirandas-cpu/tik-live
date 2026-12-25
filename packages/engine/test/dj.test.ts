import { afterEach, describe, expect, test } from "bun:test";
import type { DjStageTrack } from "@tik-live/shared";
import { DjDeck, type DjMedia } from "../src/audio/dj";
import { FakeAudioContext, FakeNode, ManualInterval } from "./audio-fakes";

/** Like an HTMLAudioElement: a file that fails sets `error`, rejects `play()` and stays "not paused"; only a new `src` clears it. */
class FakeMedia implements DjMedia {
  preload = "none";
  currentTime = 0;
  paused = true;
  ended = false;
  error: unknown = null;
  plays = 0;
  loads = 0;
  /** The browser won't start sound without a click. */
  blocked = false;
  /** URLs the server can't serve. */
  static broken = new Set<string>();
  /** Downloads that never get anywhere. */
  static hung = new Set<string>();
  private url = "";
  private metadata: Array<() => void> = [];
  get src(): string {
    return this.url;
  }
  set src(url: string) {
    this.url = url;
    this.loads += 1;
    this.currentTime = 0;
    this.ended = false;
    this.paused = true;
    this.error = url && FakeMedia.broken.has(url) ? new Error("MEDIA_ERR_SRC_NOT_SUPPORTED") : null;
  }
  play(): Promise<void> {
    this.plays += 1;
    if (this.blocked) return Promise.reject(Object.assign(new Error("click first"), { name: "NotAllowedError" }));
    this.paused = false;
    return this.error ? Promise.reject(this.error) : Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  removeAttribute(): void {
    this.src = "";
  }
  load(): void {}
  addEventListener(_type: "loadedmetadata", listener: () => void): void {
    this.metadata.push(listener);
  }
  /** The file's header arrived. */
  loaded(): void {
    const listeners = this.metadata;
    this.metadata = [];
    for (const fn of listeners) fn();
  }
  /** Time passes: it plays, if it can. */
  run(seconds: number): void {
    if (!this.paused && !this.error && !this.ended && !FakeMedia.hung.has(this.url)) this.currentTime += seconds;
  }
}

afterEach(() => {
  FakeMedia.broken.clear();
  FakeMedia.hung.clear();
});

const track = (id: string, seconds = 200): DjStageTrack => ({ id, title: `Title ${id}`, artist: "Kevin MacLeod", credit: "Kevin MacLeod (incompetech.com) · CC BY 4.0", url: `/api/stage/k/dj/${id}`, seconds });

function setup() {
  const ctx = new FakeAudioContext();
  const mix = ctx.createGain();
  const interval = new ManualInterval();
  let ms = 0;
  const media: FakeMedia[] = [];
  const host = { speaking: false, isMuted: false, mixInput: () => ({ context: ctx as unknown as BaseAudioContext, node: mix as unknown as AudioNode }) };
  const heard: Array<string | null> = [];
  const deck: DjDeck = new DjDeck(host, {
    onSound: () => heard.push(deck.sound()?.sound ?? null),
    createMedia: () => {
      const m = new FakeMedia();
      media.push(m);
      return m;
    },
    connectMedia: (c) => new FakeNode(c as unknown as FakeAudioContext, "media-source") as unknown as AudioNode,
    now: () => ms,
    every: interval.every,
  });
  const advance = (seconds: number) => {
    ms += seconds * 1000;
    ctx.advance(seconds);
    for (const m of media) m.run(seconds);
    interval.tick();
  };
  /** A while, tick by tick, letting promises settle. */
  const pass = async (seconds: number) => {
    for (let left = seconds; left > 0; left -= 0.25) {
      advance(0.25);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  /** The gain node right after a deck's media source. */
  const deckGain = (i: number) => {
    const sources = ctx.created.filter((n) => n.kind === "media-source");
    return [...sources[i]!.outputs][0] as unknown as { gain: { events: Array<[string, number, number]> } };
  };
  const gainNamed = (kind: string) => ctx.created.filter((n) => n.kind === kind);
  return { ctx, deck, media, host, heard, advance, pass, interval, deckGain, gainNamed };
}

describe("DjDeck", () => {
  test("streams the first track with a short fade-in and shows its credit", () => {
    const { deck, media, deckGain } = setup();
    expect(deck.nowPlaying()).toBeNull();
    expect(deck.handle({ t: "dj", track: track("a"), offsetMs: 0, next: "/api/stage/k/dj/b" })).toBe(true);
    expect(media).toHaveLength(2);
    expect(media[0]!.src).toBe("/api/stage/k/dj/a");
    expect(media[0]!.paused).toBe(false);
    expect(media[0]!.currentTime).toBe(0);
    expect(deckGain(0).gain.events.at(-1)).toEqual(["linear", 1, 0.8]);
    expect(deck.nowPlaying()).toMatchObject({ title: "Title a", credit: "Kevin MacLeod (incompetech.com) · CC BY 4.0", endsAt: 200_000 });
    expect(deck.handle({ t: "sfx", sound: "pop" })).toBe(false);
  });

  test("a stage that joins mid-track seeks to where the track is once the file's header is in", () => {
    const { deck, media, advance } = setup();
    deck.handle({ t: "dj", track: track("a"), offsetMs: 42_000 });
    expect(media[0]!.currentTime).toBe(42);
    // Loading took two seconds: still in step with everyone else.
    advance(2);
    media[0]!.loaded();
    expect(media[0]!.currentTime).toBe(44);
  });

  test("crossfades into the next track on the other deck, then preloads the one after", () => {
    const { deck, media, advance, deckGain } = setup();
    deck.handle({ t: "dj", track: track("a"), offsetMs: 0, next: "/api/stage/k/dj/b" });
    advance(100);
    deck.handle({ t: "dj", track: track("b"), offsetMs: 0, next: "/api/stage/k/dj/c" });
    expect(media[1]!.src).toBe("/api/stage/k/dj/b");
    expect(media[1]!.paused).toBe(false);
    expect(deckGain(1).gain.events.at(-1)).toEqual(["linear", 1, 103]);
    expect(deckGain(0).gain.events.at(-1)).toEqual(["linear", 0, 103]);
    // Mid-fade both decks sound.
    advance(1);
    expect(media[0]!.paused).toBe(false);
    advance(3);
    expect(media[0]!.paused).toBe(true);
    expect(media[0]!.src).toBe("/api/stage/k/dj/c");
    expect(media[0]!.preload).toBe("auto");
    // The preloaded deck takes the next track without loading it again.
    const plays = media[0]!.plays;
    deck.handle({ t: "dj", track: track("c"), offsetMs: 0 });
    expect(media[0]!.src).toBe("/api/stage/k/dj/c");
    expect(media[0]!.plays).toBe(plays + 1);
  });

  test("the same track again (a reconnect) doesn't restart it, unless the stage drifted", () => {
    const { deck, media, advance } = setup();
    deck.handle({ t: "dj", track: track("a"), offsetMs: 0 });
    advance(10);
    media[0]!.currentTime = 10;
    const plays = media[0]!.plays;
    deck.handle({ t: "dj", track: track("a"), offsetMs: 11_000 });
    expect(media[0]!.currentTime).toBe(10);
    expect(media[0]!.plays).toBe(plays);
    deck.handle({ t: "dj", track: track("a"), offsetMs: 60_000 });
    expect(media[0]!.currentTime).toBe(60);
  });

  test("ducks under speech", () => {
    const { deck, host, advance, gainNamed } = setup();
    deck.handle({ t: "dj", track: track("a") });
    // After the test's mix: the bus's level and duck gains, then the decks'.
    const [, duck] = gainNamed("gain").slice(1) as unknown as Array<{ gain: { events: Array<[string, number, number]> } }>;
    host.speaking = true;
    advance(0.25);
    expect(duck!.gain.events.at(-1)?.[1]).toBe(0.3);
    host.speaking = false;
    advance(0.25);
    expect(duck!.gain.events.at(-1)?.[1]).toBe(1);
  });

  test("plays at the creator's volume, and changes it without touching the track", () => {
    const { deck, media, gainNamed } = setup();
    deck.handle({ t: "dj", track: track("a"), volume: 80 });
    const volume = gainNamed("gain")[3] as unknown as { gain: { value: number; events: Array<[string, number, number]> } };
    expect(volume.gain.value).toBeCloseTo(0.64, 5);
    const plays = media[0]!.plays;
    deck.handle({ t: "dj", track: track("a"), volume: 20 });
    expect(volume.gain.events.at(-1)?.[1]).toBeCloseTo(0.04, 5);
    expect(media[0]!.plays).toBe(plays);
  });

  test("is a quiet background until told otherwise", () => {
    const { deck, gainNamed } = setup();
    deck.handle({ t: "dj", track: track("a") });
    expect((gainNamed("gain")[3] as unknown as { gain: { value: number } }).gain.value).toBeCloseTo(0.25, 5);
  });

  test("loads a file again after it fails, instead of staying silent for the whole track", async () => {
    const { deck, media, pass, heard } = setup();
    FakeMedia.broken.add("/api/stage/k/dj/a");
    deck.handle({ t: "dj", track: track("a") });
    await pass(3);
    expect(deck.sound()).toEqual({ id: "a", sound: "loading" });
    FakeMedia.broken.clear();
    await pass(3);
    expect(media[0]!.error).toBeNull();
    expect(media[0]!.paused).toBe(false);
    // Back in step with everyone else, not from the top.
    expect(media[0]!.currentTime).toBeGreaterThan(3);
    expect(heard).toEqual(["loading", "playing"]);
  });

  test("a next track whose preload failed is loaded again when its turn comes", async () => {
    const { deck, media, pass } = setup();
    deck.handle({ t: "dj", track: track("a"), next: "/api/stage/k/dj/b" });
    await pass(10);
    FakeMedia.broken.add("/api/stage/k/dj/c");
    deck.handle({ t: "dj", track: track("b"), next: "/api/stage/k/dj/c" });
    await pass(10);
    expect(media[0]!.src).toBe("/api/stage/k/dj/c");
    expect(media[0]!.error).not.toBeNull();
    FakeMedia.broken.clear();
    deck.handle({ t: "dj", track: track("c") });
    await pass(1);
    expect(deck.sound()).toEqual({ id: "c", sound: "playing" });
  });

  test("says a track failed when it keeps failing, takes its title down, and keeps trying", async () => {
    const { deck, media, pass, heard } = setup();
    FakeMedia.broken.add("/api/stage/k/dj/a");
    deck.handle({ t: "dj", track: track("a") });
    await pass(8);
    expect(heard).toEqual(["loading", "failed"]);
    expect(deck.nowPlaying()).toBeNull();
    FakeMedia.broken.clear();
    await pass(4);
    expect(deck.sound()?.sound).toBe("playing");
    expect(deck.nowPlaying()).toMatchObject({ title: "Title a" });
    expect(media[0]!.currentTime).toBeGreaterThan(8);
  });

  test("starts a download over when it hangs, and gives up on it after three", async () => {
    const { deck, media, pass } = setup();
    FakeMedia.hung.add("/api/stage/k/dj/a");
    deck.handle({ t: "dj", track: track("a") });
    await pass(11);
    expect(media[0]!.loads).toBe(1);
    expect(deck.sound()?.sound).toBe("loading");
    await pass(3);
    expect(media[0]!.loads).toBe(2);
    await pass(30);
    expect(deck.sound()?.sound).toBe("failed");
  });

  test("a browser that wants a click first is blocked, not failed, and starts after it", async () => {
    const { ctx, deck, media, pass } = setup();
    deck.handle({ t: "dj", track: null });
    deck.handle({ t: "dj", track: track("a") });
    media[0]!.pause();
    media[0]!.blocked = true;
    ctx.state = "suspended";
    await pass(30);
    expect(deck.sound()?.sound).toBe("blocked");
    expect(media[0]!.loads).toBe(1);
    media[0]!.blocked = false;
    ctx.state = "running";
    await pass(4);
    expect(deck.sound()?.sound).toBe("playing");
    expect(media[0]!.currentTime).toBeGreaterThan(30);
  });

  test("says when a file runs out before the server moved on, and doesn't replay it", async () => {
    const { deck, media, pass } = setup();
    deck.handle({ t: "dj", track: track("a") });
    await pass(5);
    media[0]!.paused = true;
    media[0]!.ended = true;
    const { plays } = media[0]!;
    await pass(4);
    expect(media[0]!.plays).toBe(plays);
    expect(deck.sound()?.sound).toBe("ended");
  });

  test("levels a loud master down and a quiet one up, within limits, and leaves pauses alone", async () => {
    for (const [signal, trim] of [[0.4, 0.5], [0.15, 0.2 / 0.15], [0.05, 1.8]] as const) {
      const { ctx, deck, pass } = setup();
      ctx.signal = signal;
      deck.handle({ t: "dj", track: track("a") });
      const source = ctx.created.find((n) => n.kind === "media-source")!;
      const fade = [...source.outputs][0] as FakeNode;
      const { gain } = [...fade.outputs][0] as unknown as { gain: { events: Array<[string, number, number]> } };
      await pass(2);
      expect(gain.events.at(-1)?.[1]).toBeCloseTo(trim, 5);
      ctx.signal = 0.001;
      const count = gain.events.length;
      await pass(2);
      expect(gain.events).toHaveLength(count);
    }
  });

  test("a muted stage doesn't stream, and picks the track up where it is when unmuted", () => {
    const { deck, media, host, advance } = setup();
    host.isMuted = true;
    deck.handle({ t: "dj", track: track("a"), offsetMs: 0 });
    advance(0.25);
    expect(media[0]!.paused).toBe(true);
    const plays = media[0]!.plays;
    advance(30);
    expect(media[0]!.plays).toBe(plays);
    host.isMuted = false;
    advance(0.25);
    expect(media[0]!.paused).toBe(false);
    expect(media[0]!.currentTime).toBeCloseTo(30.5, 5);
  });

  test("fades out and stops on null, then lets the scheduler rest", () => {
    const { deck, media, advance, interval, deckGain } = setup();
    deck.handle({ t: "dj", track: track("a") });
    advance(5);
    deck.handle({ t: "dj", track: null });
    expect(deck.nowPlaying()).toBeNull();
    expect(deckGain(0).gain.events.at(-1)).toEqual(["linear", 0, 6.5]);
    advance(2);
    expect(media[0]!.paused).toBe(true);
    expect(interval.running).toBe(false);
    deck.destroy();
    expect(media.every((m) => m.src === "")).toBe(true);
  });
});
