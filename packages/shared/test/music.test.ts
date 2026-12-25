import { describe, expect, it } from "bun:test";
import { DJ_CATALOG, DJ_LICENSES, DJ_STYLES, djCredit, djOn, djStageTrackSchema, djTrack, djTracksFor, gameSceneSchema, hostPicksMusic, parseMessage, stageClientMessageSchema, stageServerMessageSchema, studioClientMessageSchema } from "../src";

describe("the music catalog", () => {
  it("is hours of licensed music with a page to check each license on", () => {
    expect(DJ_CATALOG.reduce((sum, t) => sum + t.seconds, 0)).toBeGreaterThan(3 * 3600);
    expect(new Set(DJ_CATALOG.map((t) => t.id)).size).toBe(DJ_CATALOG.length);
    expect(new Set(DJ_CATALOG.map((t) => t.upstream)).size).toBe(DJ_CATALOG.length);
    const hosts = new Set(["archive.org", "audionautix.com", "incompetech.com"]);
    for (const track of DJ_CATALOG) {
      expect(track.id).toMatch(/^[a-z0-9-]+$/);
      expect(DJ_LICENSES[track.license], track.id).toStartWith("https://creativecommons.org/");
      expect(hosts.has(new URL(track.upstream).hostname), track.id).toBe(true);
      expect(new URL(track.page).hostname, track.id).toBe(new URL(track.upstream).hostname);
      expect(track.upstream).toEndWith(".mp3");
      expect(track.seconds, track.id).toBeGreaterThan(60);
      expect(djTrack(track.id)).toBe(track);
      expect(djStageTrackSchema.safeParse({ ...track, credit: djCredit(track), url: `/api/stage/${"k".repeat(22)}/dj/${track.id}` }).success, track.id).toBe(true);
    }
    expect(djTrack("cant-stop-my-feet")?.upstream).toEndWith("/Loyalty%20Freak%20Music%20-%20ROLLER%20DISCO%20DANCE%20DANCE%20-%2004%20Can't%20Stop%20My%20Feet%20!.mp3");
    expect(djCredit(djTrack("trap-bed")!)).toBe("Jason Shaw (Audionautix.com) · CC BY 4.0");
    expect(djCredit(djTrack("roller-fever")!)).toBe("Loyalty Freak Music (archive.org) · CC0 1.0");
  });

  it("has every style, and plays all of them when none is picked", () => {
    for (const style of DJ_STYLES) expect(djTracksFor([style]).length, style).toBeGreaterThanOrEqual(8);
    expect(djTracksFor([])).toBe(DJ_CATALOG);
    expect(djTracksFor(undefined)).toBe(DJ_CATALOG);
  });

  it("is on unless the creator turned it off", () => {
    expect(djOn({})).toBe(true);
    expect(djOn({ sound: { music: true, effects: true } })).toBe(true);
    expect(djOn({ sound: { music: true, effects: true, dj: false } })).toBe(false);
    expect(hostPicksMusic({ sound: { music: true, effects: true, dj: false } })).toBe(false);
    expect(hostPicksMusic({ sound: { music: false, effects: true } })).toBe(false);
    expect(hostPicksMusic({})).toBe(true);
  });
});

describe("game, effect and music messages", () => {
  it("round-trips the new stage messages", () => {
    const track = { id: "werq", title: "Werq", artist: "Kevin MacLeod", credit: "Kevin MacLeod (incompetech.com) · CC BY 4.0", url: "/api/stage/k/dj/werq", seconds: 162 };
    const messages = [
      { v: 1, t: "speak", id: "c1", text: "Here we go!", emotion: "proud", audioUrl: null, durationMs: 900, fx: ["confetti", "spin"] },
      { v: 1, t: "fx", fx: "fireworks", intensity: 2 },
      { v: 1, t: "dj", track, offsetMs: 0 },
      { v: 1, t: "dj", track: null },
      { v: 1, t: "sfx", sound: "win" },
      { v: 1, t: "game", scene: null },
      {
        v: 1,
        t: "game",
        scene: { kind: "number", round: 1, rounds: 3, phase: "open", remainingMs: 5000, durationMs: 60000, min: 1, max: 100, low: 20, high: 64, guesses: 4, last: { name: "ana", value: 19, hint: "higher" }, answer: null, winner: null },
      },
      { v: 1, t: "game", scene: { kind: "scoreboard", title: "Trivia: final scores", rows: [{ name: "ana", points: 15 }] } },
    ];
    for (const message of messages) expect(parseMessage(stageServerMessageSchema, JSON.stringify(message))).toEqual(message as never);
    expect(parseMessage(stageServerMessageSchema, { v: 1, t: "fx", fx: "explode" })).toBeUndefined();
    expect(parseMessage(stageServerMessageSchema, { v: 1, t: "sfx", sound: "foghorn" })).toBeUndefined();
  });

  it("validates game scenes and studio game and music commands", () => {
    expect(gameSceneSchema.safeParse({ kind: "trivia", round: 1, rounds: 1, phase: "open", remainingMs: 1, durationMs: 1, question: "Q?", options: ["only one"], answers: 0, tally: null, correct: null, winners: [] }).success).toBe(false);
    const command = (c: unknown) => parseMessage(studioClientMessageSchema, { v: 1, t: "command", id: "a", command: c });
    expect(command({ kind: "game_start", game: { kind: "riddle" } })?.command).toEqual({ kind: "game_start", game: { kind: "riddle", rounds: 5 } });
    expect(command({ kind: "game_start", game: { kind: "chess" } })).toBeUndefined();
    expect(command({ kind: "dj_skip" })).toBeDefined();
    expect(command({ kind: "dj_skip", mood: "hype" })?.command).toEqual({ kind: "dj_skip", mood: "hype" });
    expect(command({ kind: "dj_skip", mood: "sleepy" })).toBeUndefined();
    const telemetry = { v: 1, t: "telemetry", fps: 60, frameP95: 4, quality: 0 };
    expect(parseMessage(stageClientMessageSchema, { ...telemetry, dj: { id: "werq", sound: "playing" } })).toMatchObject({ dj: { sound: "playing" } });
    expect(parseMessage(stageClientMessageSchema, { ...telemetry, dj: { id: "werq", sound: "loud" } })).toBeUndefined();
  });
});
