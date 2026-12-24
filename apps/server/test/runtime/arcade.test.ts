import { describe, expect, it } from "bun:test";
import { ARCADE_HZ, type ArcadeState, type LiveEvent, type Persona, stageServerMessageSchema, type Ticker, tickerSchema } from "@tik-live/shared";
import { ArcadeSession } from "../../src/runtime/arcade/session";
import { ChatPush, pushTarget } from "../../src/runtime/arcade/push";
import { AudioStore } from "../../src/runtime/audio-store";
import { Director, type StageNotifier } from "../../src/runtime/brain/director";
import type { HostBrain } from "../../src/runtime/brain/host";
import { ViewerMemory } from "../../src/runtime/brain/memory";
import { type TurnRequest } from "../../src/runtime/brain/prompt";
import type { Utterance } from "../../src/runtime/brain/sentences";
import { Triage } from "../../src/runtime/brain/triage";
import { GameMaster } from "../../src/runtime/games/master";
import { SafetyGate } from "../../src/runtime/safety/gate";
import { StageHub } from "../../src/runtime/stage-hub";
import { arcadeTicker } from "../../src/runtime/ticker";
import { SpeechPipeline } from "../../src/runtime/voice/pipeline";
import { NoTts } from "../../src/runtime/voice/tts";
import { simulate } from "../sim/live-sim";
import { chat, fakeClock, gift, persona } from "./helpers";

function session(kind: "lava" | "garcom" | "capivara" | null = "lava") {
  const clock = fakeClock();
  const sent: Array<string | null> = [];
  const arcade = new ArcadeSession({
    stage: { arcade: (state) => sent.push(state ? JSON.stringify(state) : null) },
    now: clock.now,
    random: () => 0.42,
    sounds: () => true,
  });
  arcade.start(kind);
  const run = (ms: number, covered = false) => {
    for (let left = ms; left > 0; left -= 200) {
      clock.advance(Math.min(200, left));
      arcade.tick(covered);
    }
  };
  const last = () => JSON.parse(sent.at(-1) ?? "null") as ArcadeState | null;
  return { arcade, clock, sent, run, last };
}

describe("the robot's session (ADR-0053)", () => {
  it("keeps to the clock, and sends the game at the start, on a gift and every five seconds", () => {
    const { arcade, sent, run, last } = session();
    expect(sent.length).toBe(1);
    run(4_800);
    expect(sent.length).toBe(1);
    expect(arcade.gift("Doughnut", 30, "caio")).toContain("meteoro");
    expect(sent.length).toBe(2);
    expect(last()).toMatchObject({ tick: 4.8 * ARCADE_HZ, log: [{ side: "hurt", tier: 2, by: "caio" }] });
    run(5_000);
    expect(sent.length).toBe(3);
  });

  it("a gift between runs lands on the next one", () => {
    const { arcade, run, last } = session();
    run(400);
    expect(last()?.phase).toBe("ready");
    expect(arcade.gift("Rose", 1, "duda")).toContain("next run");
    run(3_000);
    expect(last()).toMatchObject({ phase: "play", log: [{ side: "hurt", tier: 0, by: "duda" }] });
  });

  it("waits under a minigame and goes on from the same moment", () => {
    const { arcade, clock, sent, run, last } = session();
    run(6_000);
    run(200, true);
    expect(sent.at(-1)).toBeNull();
    expect(arcade.gift("Rose", 1, "duda")).toBeUndefined();
    expect(arcade.hostContext()).toBeUndefined();
    clock.advance(90_000);
    run(200);
    expect(last()?.tick).toBe(6 * ARCADE_HZ);
  });

  it("doesn't fast-forward after the process slept", () => {
    const { clock, arcade, run, last } = session();
    run(6_000);
    clock.advance(3_600_000);
    arcade.tick(false);
    run(5_000);
    expect(last()?.tick).toBeLessThan(12 * ARCADE_HZ);
  });

  it("blames whoever ended the run, and the host's words fade instead of queuing", () => {
    const { arcade, run } = session("capivara");
    expect(arcade.takeCue()?.worth).toBe(580);
    run(3_000);
    for (let i = 0; i < 60 && !arcade.peekCue(); i++) {
      arcade.gift("Galaxy", 5_000, "rafa");
      run(1_000);
    }
    const cue = arcade.takeCue();
    expect(cue?.note).toContain("rafa's fault");
    expect(cue?.line).toContain("rafa");
    // The next losses are too soon to talk about.
    for (let i = 0; i < 8; i++) {
      arcade.gift("Galaxy", 5_000, "rafa");
      run(1_000);
    }
    expect(arcade.peekCue()).toBeNull();
  });
});

describe("chat's free push", () => {
  it("fills with the room, not with one person, and rests after it fills", () => {
    const push = new ChatPush();
    let now = 0;
    expect(push.type("a", "oi FERRA", 10, now)).toBeNull();
    expect(push.type("a", "ajudaria", 10, now)).toBeNull();
    for (let i = 0; i < 20; i++) expect(push.type("a", "FERRA", 10, (now += 3_000))?.full).toBe(false);
    expect(push.status()).toMatchObject({ hurt: 3, target: 4 });
    expect(push.type("b", "ferraaa!!", 10, now)).toEqual({ side: "hurt", full: true });
    expect(push.status()).toMatchObject({ hurt: 0, help: 0 });
    expect(push.type("c", "AJUDA", 10, now + 1_000)).toEqual({ side: "help", full: false });
    expect(push.status().help).toBe(0);
    expect(push.type("c", "AJUDA", 10, now + 60_000)).toEqual({ side: "help", full: false });
    expect(push.status().help).toBe(1);
  });

  it("asks more of a bigger room, up to a point", () => {
    expect([0, 10, 50, 200, 5_000].map(pushTarget)).toEqual([4, 4, 10, 40, 40]);
    expect(tickerSchema.safeParse(arcadeTicker({ hurt: 39, help: 39, target: 40 })).success).toBe(true);
  });
});

class Host implements HostBrain {
  readonly name = "fake";
  turns: TurnRequest[] = [];
  async *generate(turn: TurnRequest): AsyncGenerator<Utterance> {
    this.turns.push(turn);
    yield { text: `line for ${turn.kind}`, emotion: "neutral" };
  }
  reconfigure(): void {}
}

function show(changes: Partial<Persona> = {}) {
  const clock = fakeClock();
  const memory = new ViewerMemory({ now: clock.now });
  const triage = new Triage({ blocklist: [], hostName: persona.name, memory, now: clock.now });
  const speech = new SpeechPipeline(new NoTts(), new SafetyGate({ blocklist: [] }), { play: async () => {}, interrupt: () => {} }, {}, clock.now);
  const host = new Host();
  const log = { arcade: [] as Array<ArcadeState | null>, segments: [] as string[], perks: 0, tickers: [] as Array<Ticker | null> };
  const stage: StageNotifier = {
    alert: () => {},
    segment: (segment) => log.segments.push(segment.title),
    stats: () => {},
    arcade: (state) => log.arcade.push(state && (JSON.parse(JSON.stringify(state)) as ArcadeState)),
    perk: () => (log.perks += 1),
    ticker: (ticker) => log.tickers.push(ticker),
  };
  const quiet = new Proxy({}, { get: () => () => undefined }) as ConstructorParameters<typeof GameMaster>[0]["stage"];
  const games = new GameMaster({ writer: null, gate: new SafetyGate({ blocklist: [] }), stage: quiet, blocklist: () => [], language: () => "pt-BR", sounds: () => false, now: clock.now });
  const settings = { ...persona, ...changes };
  const director = new Director({ persona: settings, host, triage, memory, speech, stage, games, deadAirMs: 7_000, showSeed: 0, random: () => 0.3, now: clock.now });
  const step = async (ms = 200) => {
    for (let left = ms; left > 0; left -= 200) {
      clock.advance(Math.min(200, left));
      await director.tick();
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    }
  };
  const send = (event: LiveEvent) => director.handleEvent({ ...event, at: clock.now() });
  send({ kind: "viewers", at: 0, count: 10 });
  return { director, host, log, games, clock, step, send, settings };
}

describe("the show while the robot plays", () => {
  it("puts gifts on the game instead of unlocking powers, and the thank-you is about what they did", async () => {
    const { director, host, log, step, send } = show();
    await step();
    director.startArcade("garcom");
    expect(log.segments.at(-1)).toBe("A IA joga");
    await step(6_000);
    host.turns.length = 0;
    send(gift("caio", "Doughnut", 30));
    expect(log.arcade.at(-1)?.log).toEqual([expect.objectContaining({ side: "hurt", tier: 2, by: "caio" })]);
    await step(2_000);
    const thanks = host.turns.find((turn) => turn.kind === "thanks") as TurnRequest;
    expect(thanks.items[0]?.tags).toContain('hit your game with "gato no topo"');
    expect(thanks.game).toContain('caio hit your game with "gato no topo"');
    expect(thanks.note).toContain("your reaction to that is the thank-you");
    expect(thanks.game).toContain("Never ask for a gift");
    expect(log.perks).toBe(0);
    // Back to the run of show, a gift unlocks its power again.
    expect(director.stopArcade()).toBe(true);
    expect(log.arcade.at(-1)).toBeNull();
    expect(log.segments.at(-1)).toBe("Segment A");
    send(gift("bia", "Doughnut", 30));
    expect(log.perks).toBe(1);
    expect(director.stopArcade()).toBe(false);
  });

  it("holds the run of show, however long it plays", async () => {
    const { director, log, step } = show();
    await step();
    director.startArcade();
    await step(12 * 60_000);
    expect(new Set(log.segments.slice(-1))).toEqual(new Set(["A IA joga"]));
    expect(log.segments).not.toContain("Segment B");
    expect(director.upNext()).toEqual([]);
    expect(director.arcadeStatus()?.run).toBeGreaterThan(2);
    // The creator picks a segment: that's the show again.
    expect(director.forceSegment("b")).toBe(true);
    await step(2_000);
    expect(director.arcadeStatus()).toBeNull();
    expect(log.segments.at(-1)).toBe("Segment B");
  }, 20_000);

  it("chat's FERRA goes to the game, not to the host, and shows on the ticker", async () => {
    const { director, log, step, send } = show();
    await step();
    director.startArcade("lava");
    await step(4_000);
    for (const who of ["ana", "bia", "caio"]) send(chat(who, "FERRA"));
    await step(2_400);
    expect(log.tickers.at(-1)?.lines[0]?.text).toBe("Digita FERRA: 3 de 4");
    send(chat("duda", "ferra"));
    expect(log.arcade.at(-1)?.log.at(-1)).toMatchObject({ side: "hurt", tier: 1, by: "o chat" });
    director.stopArcade();
    await step();
    expect(log.tickers.at(-1)?.title).toBe("APOIE A LIVE");
  });

  it("waits under a minigame the creator starts", async () => {
    const { director, log, games, step } = show();
    await step();
    director.startArcade("lava");
    await step(4_000);
    const { run } = director.arcadeStatus() as { run: number };
    expect(games.start({ kind: "poll", rounds: 1 }, "studio", []).ok).toBe(true);
    await step(400);
    expect(log.arcade.at(-1)).toBeNull();
    games.stop();
    await step(400);
    expect(log.arcade.at(-1)).toMatchObject({ run, kind: "lava" });
  });

  it("starts by itself when the persona says so, until the creator stops it, and again on the next stream", async () => {
    const { director, step, send, settings } = show({ arcade: true });
    await step(600);
    expect(director.arcadeStatus()?.rotating).toBe(true);
    director.stopArcade();
    await step(5_000);
    expect(director.arcadeStatus()).toBeNull();
    send({ kind: "stream_end", at: 0, reason: "ended" } as LiveEvent);
    send(chat("ana", "oi"));
    await step(3_000);
    expect(director.arcadeStatus()).not.toBeNull();
    director.reconfigure({ ...settings, arcade: false });
    expect(director.arcadeStatus()).toBeNull();
  });

  it("gives a stage that connects the game as it is now", () => {
    const audio = new AudioStore();
    const hub = new StageHub({ channelId: "c1", stageKey: "k", name: persona.name, look: persona.look, audio });
    const clock = fakeClock();
    const arcade = new ArcadeSession({ stage: hub, now: clock.now, random: () => 0.1, sounds: () => false });
    arcade.start("garcom");
    for (let i = 0; i < 15; i++) {
      clock.advance(200);
      arcade.tick(false);
    }
    const got: Array<{ t: string; state?: ArcadeState; sounds?: boolean }> = [];
    hub.attach({ id: "late", send: (data) => got.push(JSON.parse(data as string)), close: () => {}, bufferedAmount: () => 0 }, "program");
    const message = got.find((m) => m.t === "arcade");
    expect(message).toMatchObject({ sounds: false, state: { tick: 180, kind: "garcom" } });
    expect(stageServerMessageSchema.safeParse(message).success).toBe(true);
    audio.close();
  });
});

describe("what it costs", () => {
  it("costs about what the normal show does, and answers more of the chat", async () => {
    const options = { scene: "medium", seed: 2, minutes: 12 } as const;
    const [normal, playing] = await Promise.all([simulate(options), simulate({ ...options, arcade: true })]);
    expect(playing.perHour.costUsd).toBeLessThan(normal.perHour.costUsd * 1.3);
    expect(playing.answeredPct).toBeGreaterThanOrEqual(normal.answeredPct * 0.9);
    expect(playing.thankedPct).toBeGreaterThan(90);
  }, 30_000);
});
