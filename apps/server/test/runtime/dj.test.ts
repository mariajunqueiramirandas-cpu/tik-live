import { describe, expect, it } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { djTrack, type DjMood, type DjSound, type DjStyle, type DjTrack } from "@tik-live/shared";
import { AudioStore } from "../../src/runtime/audio-store";
import { Dj, DJ_CROSSFADE_MS } from "../../src/runtime/dj";
import { DjCache, parseRange } from "../../src/runtime/dj-cache";
import { mp3Seconds } from "../../src/runtime/mp3";
import type { Peer } from "../../src/runtime/peer";
import { StageHub } from "../../src/runtime/stage-hub";
import { fakeMp3 } from "../mp3-fixture";
import { fakeClock, persona } from "./helpers";

const make = (id: string, mood: DjMood = "groove", style: DjStyle = "disco"): DjTrack => ({
  id,
  title: `Track ${id}`,
  artist: "A",
  style,
  mood,
  seconds: 100,
  license: "CC0 1.0",
  source: "example.test",
  page: "https://example.test/",
  upstream: `https://example.test/${id}.mp3`,
});
const tracks = (n: number, mood: DjMood = "groove"): DjTrack[] => Array.from({ length: n }, (_, i) => make(`${mood}${i}`, mood));

/** A manual `after`: `fire()` runs the pending timer. */
function manualTimer() {
  const pending: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
  return {
    after: (fn: () => void, ms: number) => {
      const entry = { fn, ms, cancelled: false };
      pending.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    /** The one live timer's delay. */
    get ms() {
      return pending.filter((p) => !p.cancelled).at(-1)?.ms;
    },
    fire() {
      const live = pending.filter((p) => !p.cancelled);
      pending.length = 0;
      for (const p of live) p.fn();
    },
  };
}

/** The disk, by hand: `land` puts tracks on it. */
function fakeStock(ready: readonly DjTrack[]) {
  const lengths = new Map(ready.map((t) => [t.id, t.seconds]));
  const listeners = new Set<() => void>();
  return {
    error: null as string | null,
    wanted: [] as string[],
    stock(list: readonly DjTrack[]) {
      this.wanted.push(...list.map((t) => t.id));
    },
    seconds: (id: string) => lengths.get(id),
    lastError() {
      return this.error;
    },
    onChange(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    land(track: DjTrack, seconds = track.seconds) {
      lengths.set(track.id, seconds);
      for (const fn of listeners) fn();
    },
    get listening() {
      return listeners.size;
    },
  };
}

function setup(list = tracks(5), options: { ready?: readonly DjTrack[]; random?: () => number } = {}) {
  const clock = fakeClock();
  const timer = manualTimer();
  const stock = fakeStock(options.ready ?? list);
  const sent: Array<{ id: string | null; startedAt?: number; next?: string }> = [];
  const show = { mood: "groove" as DjMood };
  const dj = new Dj({
    stage: { dj: (track, startedAt, next) => void sent.push({ id: track?.id ?? null, ...(startedAt !== undefined ? { startedAt } : {}), ...(next ? { next: next.id } : {}) }) },
    stock,
    mood: () => show.mood,
    tracks: (styles) => (styles?.length ? list.filter((t) => styles.includes(t.style)) : list),
    random: options.random ?? Math.random,
    now: clock.now,
    after: timer.after,
  });
  /** Plays on for `n` tracks and returns their ids. */
  const run = (n: number) => {
    for (let i = 0; i < n; i++) timer.fire();
    return sent.slice(-n).map((s) => s.id!);
  };
  return { dj, clock, timer, sent, stock, show, run };
}

describe("Dj", () => {
  it("plays every track once before any repeats, and never the same one twice in a row", () => {
    const { dj, sent, run } = setup(tracks(4));
    dj.start();
    run(11);
    const ids = sent.map((s) => s.id);
    for (let cycle = 0; cycle < 3; cycle++) expect(new Set(ids.slice(cycle * 4, cycle * 4 + 4)).size).toBe(4);
    for (let i = 1; i < ids.length; i++) expect(ids[i]).not.toBe(ids[i - 1]);
  });

  it("starts the next track a crossfade before the file ends, by its measured length", () => {
    const list = tracks(5);
    const { dj, clock, timer, sent, stock } = setup(list, { ready: [] });
    dj.start();
    // Published as 100 s, really 61: without measuring, the show would be silent for the difference.
    for (const track of list) stock.land(track, 61);
    expect(sent[0]!.startedAt).toBe(clock.now());
    clock.advance(timer.ms!);
    timer.fire();
    expect(timer.ms).toBe(61_000 - DJ_CROSSFADE_MS);
    expect(dj.nowPlaying()).toMatchObject({ track: { seconds: 61 }, endsAt: clock.now() + 61_000 });
  });

  it("only puts on what's on disk: it waits with nothing, then starts with the first track that lands", () => {
    const list = tracks(6);
    const { dj, sent, stock, run } = setup(list, { ready: [] });
    dj.start();
    expect(sent).toEqual([]);
    expect(stock.wanted).toHaveLength(6);
    stock.error = "archive.org: HTTP 503";
    expect(dj.status()).toEqual({ track: null, sound: null, stock: { ready: 0, total: 6, error: "archive.org: HTTP 503" } });
    stock.land(list[3]!);
    expect(sent.map((s) => s.id)).toEqual(["groove3"]);
    // The only one there is loops until another lands, and then "next" is that other one.
    expect(run(1)).toEqual(["groove3"]);
    expect(dj.skip()).toBeNull();
    stock.land(list[1]!);
    expect(dj.skip()?.id).toBe("groove1");
    expect(new Set(run(2))).toEqual(new Set(["groove1", "groove3"]));
    expect(dj.status()).toMatchObject({ track: { artist: "A" }, stock: { ready: 2, total: 6 } });
  });

  it("follows the show's mood from the next track on, and borrows when a mood has too little", () => {
    const { dj, show, run } = setup([...tracks(5, "groove"), ...tracks(5, "hype"), ...tracks(2, "calm")]);
    dj.start();
    expect(run(10).some((id) => id.startsWith("calm"))).toBe(false);
    show.mood = "hype";
    expect(run(6).every((id) => id.startsWith("hype"))).toBe(true);
    // Two calm tracks alone would loop all night.
    show.mood = "calm";
    expect(new Set(run(12)).size).toBeGreaterThan(4);
  });

  it("switches at once when asked, to the mood asked for", () => {
    const { dj, sent } = setup([...tracks(6), ...tracks(2, "hype")]);
    expect(dj.skip()).toBeNull();
    dj.start();
    dj.start(); // already running: nothing new
    expect(sent).toHaveLength(1);
    expect(dj.skip("hype")?.mood).toBe("hype");
    expect(sent.at(-1)!.id).toStartWith("hype");
    // Without one, it's what was announced as next.
    const { next } = sent.at(-1)!;
    expect(dj.skip()?.id).toBe(next!);
    dj.stop();
    expect(sent.at(-1)).toEqual({ id: null });
    expect(dj.nowPlaying()).toBeNull();
  });

  it("moves on when the stage can't play a track, and leaves that one out for a while", () => {
    const { dj, sent, run, clock } = setup(tracks(5));
    dj.start();
    const bad = sent[0]!.id!;
    dj.hear("something-else", "failed");
    expect(sent).toHaveLength(1);
    dj.hear(bad, "loading");
    expect(dj.status().sound).toBe("loading");
    dj.hear(bad, "failed");
    expect(sent).toHaveLength(2);
    expect(run(8)).not.toContain(bad);
    clock.advance(15 * 60_000);
    expect(run(6)).toContain(bad);
  });

  it("stops skipping when every track fails: then it's the stage, and the studio says so", () => {
    const { dj, sent } = setup(tracks(8));
    dj.start();
    const fail = () => {
      const { id } = sent.at(-1)!;
      for (const sound of ["loading", "failed", "failed"] as DjSound[]) dj.hear(id!, sound);
    };
    for (let i = 0; i < 6; i++) fail();
    expect(sent).toHaveLength(4);
    expect(dj.status()).toMatchObject({ sound: "failed" });
    // It plays again: from here, a bad track is skipped like before.
    dj.hear(sent.at(-1)!.id!, "playing");
    fail();
    expect(sent).toHaveLength(5);
  });

  it("moves on when a file runs out early", () => {
    const { dj, sent } = setup();
    dj.start();
    dj.hear(sent[0]!.id!, "ended");
    expect(sent).toHaveLength(2);
  });

  it("changes styles without cutting a track that still fits", () => {
    const list = [make("a"), make("b"), make("c", "groove", "lofi"), make("d", "groove", "lofi")];
    const { dj, sent, stock, run } = setup(list);
    dj.start();
    dj.setStyles(["disco", "lofi"]);
    expect(sent).toHaveLength(1);
    const other = djStyleOf(list, sent[0]!.id!) === "disco" ? "lofi" : "disco";
    dj.setStyles([other]);
    expect(sent).toHaveLength(2);
    expect(run(4).every((id) => djStyleOf(list, id) === other)).toBe(true);
    dj.stop();
    expect(stock.listening).toBe(0);
  });
});

const djStyleOf = (list: readonly DjTrack[], id: string) => list.find((t) => t.id === id)?.style;

describe("mp3Seconds", () => {
  it("measures a file by its frames, whatever comes before or after them", () => {
    expect(mp3Seconds(fakeMp3(60))).toBeCloseTo(60, 1);
    // Cut short in the middle of a download: only what's there counts.
    const whole = fakeMp3(60);
    expect(mp3Seconds(whole.slice(0, whole.length / 2))).toBeCloseTo(30, 0);
    const junk = new Uint8Array(whole.length + 128);
    junk.set(whole);
    junk.fill(0x20, whole.length);
    expect(mp3Seconds(junk)).toBeCloseTo(60, 1);
  });

  it("is zero for anything else", () => {
    expect(mp3Seconds(new TextEncoder().encode("<!doctype html><p>not found</p>".repeat(100)))).toBe(0);
    expect(mp3Seconds(new Uint8Array([0xff]))).toBe(0);
    expect(mp3Seconds(new Uint8Array())).toBe(0);
  });
});

describe("DjCache", () => {
  async function withDir(run: (dir: string) => Promise<void>) {
    const dir = await mkdtemp(path.join(tmpdir(), "dj-test-"));
    try {
      await run(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  /** A cache over `answer`, with its retries fired by hand; `settled` waits until `n` tracks landed or failed. */
  function open(dir: string, answer: (url: string) => Response | Promise<Response>, options: { fetching?: boolean } = {}) {
    const calls: string[] = [];
    const timer = manualTimer();
    const cache = new DjCache({
      dir,
      ...options,
      after: timer.after,
      fetch: (async (url: string) => {
        calls.push(url);
        return answer(url);
      }) as unknown as typeof fetch,
    });
    const settled = (n: number) =>
      new Promise<void>((resolve) => {
        const off = cache.onChange(() => {
          if (--n === 0) {
            off();
            resolve();
          }
        });
      });
    return { cache, calls, timer, settled };
  }

  it("gets every track once, ahead of time, and finds them on disk after a restart", () =>
    withDir(async (dir) => {
      const list = tracks(5);
      const first = open(dir, () => new Response(fakeMp3(60)));
      let done = first.settled(5);
      first.cache.stock(list);
      first.cache.stock(list);
      expect(first.cache.file(list[0]!)).toBeNull();
      await done;
      expect(first.calls.toSorted()).toEqual(list.map((t) => t.upstream));
      expect(first.cache.file(list[0]!)).toBe(path.join(dir, "groove0.mp3"));
      expect(first.cache.seconds("groove0")).toBeCloseTo(60, 1);
      expect((await readdir(dir)).toSorted()).toEqual(list.map((t) => `${t.id}.mp3`));

      const second = open(dir, () => new Response("down", { status: 503 }));
      done = second.settled(5);
      second.cache.stock(list);
      await done;
      expect(second.calls).toEqual([]);
      expect(list.every((t) => second.cache.ready(t.id))).toBe(true);
    }));

  it("keeps trying a track that failed, waiting longer each time, and says why meanwhile", () =>
    withDir(async (dir) => {
      const [track] = tracks(1);
      const answers = [new Response("busy", { status: 503 }), new Response("<html>not found</html>"), new Response(fakeMp3(5)), new Response(fakeMp3(60))];
      const { cache, timer, settled } = open(dir, () => answers.shift()!);
      for (const [error, wait] of [["example.test: HTTP 503", 30_000], ["example.test: not a whole MP3", 60_000], ["example.test: not a whole MP3", 120_000]] as const) {
        const done = settled(1);
        if (wait === 30_000) cache.stock([track!]);
        else timer.fire();
        await done;
        expect(cache.lastError()).toBe(error);
        expect(cache.ready(track!.id)).toBe(false);
        expect(timer.ms).toBe(wait);
      }
      const done = settled(1);
      timer.fire();
      await done;
      expect(cache.ready(track!.id)).toBe(true);
      expect(cache.lastError()).toBeNull();
      // Nothing half-written is left behind.
      expect(await readdir(dir)).toEqual(["groove0.mp3"]);
    }));

  it("fetches a damaged file again, and fetches nothing when told not to", () =>
    withDir(async (dir) => {
      const [track] = tracks(1);
      await Bun.write(path.join(dir, "groove0.mp3"), "half a file");
      const offline = open(dir, () => new Response(fakeMp3(60)), { fetching: false });
      offline.cache.stock([track!]);
      await Bun.sleep(20);
      expect(offline.calls).toEqual([]);
      expect(offline.cache.ready("groove0")).toBe(false);
      const { cache, settled } = open(dir, () => new Response(fakeMp3(60)));
      const done = settled(1);
      cache.stock([track!]);
      await done;
      expect(cache.ready("groove0")).toBe(true);
    }));

  it("parses single byte ranges", () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBe("invalid");
    expect(parseRange("bytes=20-10", 100)).toBe("invalid");
    expect(parseRange("bytes=-", 100)).toBe("invalid");
    expect(parseRange("bytes=0-1,5-6", 100)).toBeNull();
    expect(parseRange("items=0-1", 100)).toBeNull();
  });
});

class FakePeer implements Peer {
  readonly sent: Array<{ t: string } & Record<string, unknown>> = [];
  constructor(readonly id: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data) as { t: string });
  }
  bufferedAmount(): number {
    return 0;
  }
  close(): void {}
}

describe("StageHub and the DJ", () => {
  it("sends stages the track's credit and a same-origin URL, and joins late stages mid-track", () => {
    const clock = fakeClock();
    const audio = new AudioStore();
    const hub = new StageHub({ channelId: "c1", stageKey: "key123", name: persona.name, look: persona.look, audio, now: clock.now });
    const obs = new FakePeer("obs");
    hub.attach(obs, "program");
    const [werq, realizer] = [djTrack("werq")!, djTrack("realizer")!];
    hub.dj(werq, clock.now(), realizer);
    expect(obs.sent.at(-1)).toEqual({
      v: 1,
      t: "dj",
      track: { id: "werq", title: "Werq", artist: "Kevin MacLeod", credit: "Kevin MacLeod (incompetech.com) · CC BY 4.0", url: "/api/stage/key123/dj/werq", seconds: werq.seconds },
      offsetMs: 0,
      next: "/api/stage/key123/dj/realizer",
      volume: 50,
    });

    // Turned down mid-track (ADR-0071): the same track, where it is, and only when it really changed.
    const heard = obs.sent.length;
    hub.setDjVolume(20);
    hub.setDjVolume(20);
    expect(obs.sent).toHaveLength(heard + 1);
    expect(obs.sent.at(-1)).toMatchObject({ t: "dj", track: { id: "werq" }, volume: 20 });

    clock.advance(30_000);
    const late = new FakePeer("late");
    hub.attach(late, "broadcast");
    expect(late.sent.find((m) => m.t === "dj")).toMatchObject({ track: { id: "werq" }, offsetMs: 30_000, volume: 20 });

    // Past the track's end there's nothing to join.
    clock.advance(werq.seconds * 1000);
    const later = new FakePeer("later");
    hub.attach(later, "program");
    expect(later.sent.some((m) => m.t === "dj")).toBe(false);

    hub.dj(null);
    expect(obs.sent.at(-1)).toEqual({ v: 1, t: "dj", track: null });
    const fresh = new FakePeer("fresh");
    hub.attach(fresh, "program");
    expect(fresh.sent.some((m) => m.t === "dj")).toBe(false);
    audio.close();
  });

  it("passes on what stages on air hear: the best of them, never a preview or an older track", () => {
    const audio = new AudioStore();
    const hub = new StageHub({ channelId: "c1", stageKey: "key123", name: persona.name, look: persona.look, audio });
    const heard: Array<[string, DjSound]> = [];
    hub.setDjListener((id, sound) => heard.push([id, sound]));
    hub.attach(new FakePeer("obs"), "program");
    hub.attach(new FakePeer("cloud"), "broadcast");
    hub.attach(new FakePeer("dash"), "preview");
    hub.dj(djTrack("werq")!);
    const say = (peer: string, id: string, sound: DjSound) => hub.handleMessage(peer, { v: 1, t: "telemetry", fps: 60, frameP95: 4, quality: 0, dj: { id, sound } });
    say("dash", "werq", "playing");
    say("obs", "realizer", "failed");
    expect(heard).toEqual([]);
    say("obs", "werq", "playing");
    say("cloud", "werq", "failed");
    // One stage still has sound: the track isn't pulled from under it.
    expect(heard).toEqual([["werq", "playing"], ["werq", "playing"]]);
    say("obs", "werq", "failed");
    expect(heard.at(-1)).toEqual(["werq", "failed"]);
    audio.close();
  });
});
