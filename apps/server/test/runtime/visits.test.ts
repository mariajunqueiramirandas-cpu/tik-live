import { describe, expect, it } from "bun:test";
import { type ArcadeState, type Persona, personaSchema, showMode } from "@tik-live/shared";
import { BOTH_MS, COMING_MS, VISIT_MS } from "../../src/runtime/arcade/visits";
import { controlTag } from "../../src/runtime/brain/control-tags";
import { Director } from "../../src/runtime/brain/director";
import type { HostBrain } from "../../src/runtime/brain/host";
import { ViewerMemory } from "../../src/runtime/brain/memory";
import type { TurnRequest } from "../../src/runtime/brain/prompt";
import { toUtterance, type Utterance } from "../../src/runtime/brain/sentences";
import { Triage } from "../../src/runtime/brain/triage";
import { GameMaster } from "../../src/runtime/games/master";
import { GiftPerks, SUM_MS } from "../../src/runtime/perks";
import { SafetyGate } from "../../src/runtime/safety/gate";
import { SpeechPipeline } from "../../src/runtime/voice/pipeline";
import { NoTts } from "../../src/runtime/voice/tts";
import { simulate } from "../sim/live-sim";
import { chat, fakeClock, gift, persona } from "./helpers";

const MIN = 60_000;

class Host implements HostBrain {
  readonly name = "fake";
  turns: TurnRequest[] = [];
  next = "";
  async *generate(turn: TurnRequest): AsyncGenerator<Utterance> {
    this.turns.push(turn);
    const raw = this.next || `Fala ${this.turns.length} sobre ${turn.kind}.`;
    this.next = "";
    const line = toUtterance(raw);
    if (line) yield line;
  }
  reconfigure(): void {}
}

async function show(changes: Partial<Persona> = {}, minutes = 60) {
  const clock = fakeClock();
  const memory = new ViewerMemory({ now: clock.now });
  const triage = new Triage({ blocklist: [], hostName: persona.name, memory, now: clock.now });
  const got = { arcade: [] as Array<ArcadeState | null>, segments: [] as string[], perks: [] as string[], hooks: [] as Array<string | null>, cards: 0, picks: [] as string[], aired: [] as string[] };
  const speech = new SpeechPipeline(new NoTts(), new SafetyGate({ blocklist: [], moderator: { model: "test", review: async () => ({ safe: true }) } }), { play: async (cue) => void got.aired.push(cue.text), interrupt: () => {} }, {}, clock.now);
  const host = new Host();
  const quiet = new Proxy({}, { get: () => () => undefined }) as ConstructorParameters<typeof GameMaster>[0]["stage"];
  const games = new GameMaster({ writer: null, gate: new SafetyGate({ blocklist: [] }), stage: quiet, blocklist: () => [], language: () => "pt-BR", sounds: () => false, now: clock.now });
  const settings: Persona = {
    ...persona,
    segments: [{ id: "a", title: "Resenha", minutes, prompt: "Converse." }, { id: "b", title: "Fim", minutes: 60, prompt: "Feche." }],
    support: false,
    challenges: false,
    finalVote: false,
    arcadeMixed: true,
    ...changes,
  };
  const director = new Director({
    persona: settings,
    host,
    triage,
    memory,
    speech,
    games,
    stage: {
      alert: () => {},
      segment: (segment) => void got.segments.push(segment.title),
      stats: () => {},
      arcade: (state) => void got.arcade.push(state && structuredClone(state)),
      perk: (name, label) => void got.perks.push(`${name}: ${label}`),
      hook: (text) => void got.hooks.push(text),
      perks: (card) => void (got.cards += card ? 1 : 0),
      vote: (vote) => void (vote?.by && got.picks.push(vote.by)),
    },
    deadAirMs: 7_000,
    showSeed: 0,
    random: () => 0.3,
    now: clock.now,
  });
  const step = async (ms = 200) => {
    for (let left = ms; left > 0; left -= 200) {
      clock.advance(Math.min(200, left));
      await director.tick();
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    }
  };
  /** Steps until something is so, for at most this long. */
  const until = async (done: () => boolean, most = 15 * MIN) => {
    for (let ms = 0; ms < most && !done(); ms += 200) await step();
    expect(done()).toBe(true);
  };
  const gives = (who: string, diamonds: number) => director.handleEvent({ ...gift(who, "Presente", diamonds), at: clock.now() });
  const here = () => director.arcadeStatus() !== null;
  const comes = async () => {
    expect(director.startArcade()).toBe(true);
    await until(here, 20_000);
  };
  const leaves = () => until(() => !here());
  director.handleEvent({ kind: "viewers", at: 0, count: 10 });
  await step(3_000);
  return { clock, director, host, got, games, settings, step, until, gives, here, comes, leaves };
}

describe("how a live runs", () => {
  it("is the normal show unless told otherwise, and the older switch still means only the robot", () => {
    expect(showMode({})).toBe("normal");
    expect(showMode({ arcadeMixed: true })).toBe("mixed");
    expect(showMode({ arcade: true, arcadeMixed: true })).toBe("robot");
    expect(personaSchema.parse({ ...persona, arcadeMixed: true }).arcadeMixed).toBe(true);
  });

  it("changes from the studio for this live only", async () => {
    const { director, step, here } = await show({ arcadeMixed: false });
    expect(director.showMode()).toBe("normal");
    director.setShowMode("robot");
    await step(400);
    expect(here()).toBe(true);
    director.setShowMode("mixed");
    expect(here()).toBe(false);
    await step(MIN);
    expect(here()).toBe(false);
    director.handleEvent({ kind: "stream_end", at: 0, reason: "ended" } as never);
    expect(director.showMode()).toBe("normal");
  });

  it("goes on with only the robot when a visit is turned into that, and back", async () => {
    const { director, step, comes, here } = await show();
    await comes();
    director.setShowMode("robot");
    await step(VISIT_MS + 6 * MIN);
    expect(here()).toBe(true);
    director.setShowMode("normal");
    expect(here()).toBe(false);
  }, 20_000);
});

describe("the host calls the robot", () => {
  it("reads the tags, even with an accent, and never speaks a broken one", () => {
    expect(controlTag("[robot]")).toEqual({ name: "robot" });
    for (const raw of ["[robô]", "[Robo]", "[robot: vem jogar]"]) expect(controlTag(raw)).toEqual({ name: "robot" });
    expect(controlTag("[back]")).toEqual({ name: "back" });
    expect(toUtterance("Vem jogar, meu filho! [robô entra")?.text).toBe("Vem jogar, meu filho!");
  });

  it("comes in when the host says so, and goes after the run it calls the last", async () => {
    const { clock, director, host, got, step, until, here, leaves } = await show();
    const ask = async (raw: string) => {
      host.next = raw;
      director.handleEvent(chat("ana", `oi ${clock.now()}`, clock.now()));
      await step(1_800);
    };
    await ask("Vem, robô! [robot]");
    expect(got.hooks.some((text) => text?.includes("ROBÔ"))).toBe(false); // too early
    expect(got.aired).not.toContain("Vem, robô!");
    await step(5 * MIN);
    await ask("Vem, robô, que o papo esfriou! [robot]");
    expect(host.turns.at(-1)?.context.brief).toContain("[robot]");
    expect(got.aired).toContain("Vem, robô, que o papo esfriou!");
    expect(got.hooks.at(-1)).toContain("ROBÔ VAI JOGAR");
    expect(here()).toBe(false);
    await until(here, COMING_MS + 1_000);
    expect(got.hooks.at(-1)).toBeNull();
    const from = clock.now();
    await step(2 * MIN + 400);
    await ask("Essa é a última, hein! [back]");
    expect(got.aired).toContain("Essa é a última, hein!");
    await leaves();
    expect(clock.now() - from).toBeLessThan(12 * MIN);
    expect(got.segments.at(-1)).toBe("Resenha");
  }, 30_000);

  it("comes by itself between two segments when the host never calls, and the next segment follows", async () => {
    const { got, until, here, leaves, step } = await show({ hostControls: false }, 13);
    await step(12.5 * MIN);
    expect(here()).toBe(false);
    await until(here, 2 * MIN);
    expect(got.segments).not.toContain("Fim");
    await leaves();
    await step(20_000);
    expect(got.segments.at(-1)).toBe("Fim");
  }, 30_000);

  it("never comes over a minigame, and says so to the owner", async () => {
    const { director, games, step, here } = await show();
    expect(games.start({ kind: "poll", rounds: 1 }, "studio", []).ok).toBe(true);
    expect(director.startArcade()).toBe(false);
    await step(20_000);
    expect(here()).toBe(false);
  });

  it("gives the segment back the time it had left", async () => {
    const { director, comes, leaves } = await show();
    const left = director.state().segmentEndsInSec;
    await comes();
    await leaves();
    expect(Math.abs(director.state().segmentEndsInSec - left)).toBeLessThan(15);
  }, 20_000);
});

describe("gifts around a switch", () => {
  it("are prizes until the robot is here, both for a moment, then the robot's", async () => {
    const { director, got, gives, step, until, here } = await show();
    director.startArcade();
    await step(2_000);
    gives("ana", 10);
    expect(got.perks).toEqual(["ana: Pinta o paredão"]);
    await until(here, 20_000);
    gives("bia", 10); // meant for the menu she still sees
    expect(got.perks).toContain("bia: Pinta o paredão");
    await step(3_400);
    expect(got.arcade.at(-1)?.log.map((hit) => hit.by)).toContain("bia");
    await step(BOTH_MS);
    const before = got.perks.length;
    gives("caio", 10);
    expect(got.perks).toHaveLength(before);
  });

  it("sent just after it left get the prize, and hit the robot on its next visit", async () => {
    const { got, gives, comes, leaves, step } = await show();
    await comes();
    await leaves();
    await step(400);
    expect(got.cards).toBe(1); // the prize menu is up at once
    gives("duda", 10);
    expect(got.perks).toContain("duda: Pinta o paredão");
    await comes();
    await step(3_400);
    expect(got.arcade.at(-1)?.log.map((hit) => hit.by)).toContain("duda");
  }, 30_000);

  it("between two runs keep the robot for one more, so they always land", async () => {
    const { got, gives, comes, until, step, here } = await show();
    await comes();
    await step(VISIT_MS);
    await until(() => got.arcade.at(-1) !== undefined && !here());
    // The run before it left had nobody waiting.
    await comes();
    await step(VISIT_MS);
    let over = false;
    for (let i = 0; i < 6_000 && !over; i++) {
      await step();
      const state = got.arcade.at(-1);
      // A gift that can't land now waits: that's the time between two runs.
      const hits = state?.log.length ?? 0;
      if (i % 5 === 0) {
        gives("rafa", 1);
        over = (got.arcade.at(-1)?.log.length ?? 0) === hits && here();
      }
    }
    await step(5_000);
    expect(here()).toBe(true);
  }, 60_000);

  it("a pick somebody paid for just before waits, and opens when the robot goes", async () => {
    const { director, got, gives, step, until, here, leaves } = await show();
    director.startArcade();
    await step(2_000);
    gives("ana", 30);
    await until(here, 20_000);
    await step(5_000);
    expect(got.picks).toEqual([]);
    await leaves();
    await step(1_000);
    expect(got.picks).toEqual(["ana"]);
  }, 30_000);

  it("stop a viewer's five minutes while the robot has the show, but not the crown's", () => {
    const perks = new GiftPerks();
    perks.gift("ana", "ana", 90, 0);
    perks.rest(MIN);
    // To the robot: for the crown, not for the prizes.
    expect(perks.gift("ana", "ana", 5, 2 * MIN, false, false)).toBeNull();
    expect(perks.total("ana", 2 * MIN)).toBe(95);
    perks.wake(6 * MIN);
    expect(perks.sum(6 * MIN)).toMatchObject({ diamonds: 90, until: SUM_MS + 5 * MIN });
    expect(perks.gift("ana", "ana", 9, 7 * MIN)?.perk.id).toBe("anthem");
    expect(perks.total("ana", 7 * MIN)).toBe(9);
    expect(perks.sum(SUM_MS + 5 * MIN)).toBeNull();
  });
});

describe("the room's event around a visit (ADR-0058)", () => {
  const goals = { show: true, gifts: 50 };

  it("keeps the bar for when the robot goes, and gives the robot's games one of their own", async () => {
    const { director, gives, comes, leaves } = await show({ goals });
    gives("ana", 10);
    const promised = director.roomView()?.event;
    await comes();
    expect(director.goalsView()).toMatchObject([{ kind: "gifts", value: 0 }]);
    expect(director.roomView()?.event).not.toBe(promised);
    await leaves();
    expect(director.roomView()?.event).toBe(promised);
    expect(director.goalsView()[1]).toMatchObject({ kind: "gifts", value: 10 });
  }, 20_000);

  it("is never cut by the robot coming: the owner is told, and it finishes", async () => {
    const { director, gives, step, until, here } = await show({ goals });
    gives("ana", 50);
    await until(() => director.roomView()?.phase === "on", 3 * MIN);
    expect(director.startArcade()).toBe(false);
    await until(() => director.roomView()?.phase === "fill", 5 * MIN);
    expect(here()).toBe(false);
    expect(director.startArcade()).toBe(true);
    await step(COMING_MS + 1_000);
    expect(here()).toBe(true);
  }, 20_000);

  it("waits for the robot when it was reached as it came in, and opens when it goes", async () => {
    const { director, gives, step, comes, leaves, until } = await show({ goals });
    expect(director.startArcade()).toBe(true);
    await step(1_000);
    for (const who of ["ana", "bia", "caio", "duda", "leo"]) gives(who, 10);
    await comes();
    await leaves();
    await until(() => director.roomView()?.phase === "on", 2 * MIN);
  }, 20_000);
});

describe("a simulated LIVE with visits", () => {
  it("has both, answers as many people and costs about the same", async () => {
    const options = { scene: "medium", seed: 1, minutes: 45, mix: "roses" } as const;
    const [normal, mixed] = await Promise.all([simulate(options), simulate({ ...options, mixed: true, controls: "scripted" })]);
    expect(mixed.robot.visitsPerHour).toBeGreaterThan(1);
    expect(mixed.robot.sharePct).toBeGreaterThan(8);
    expect(mixed.robot.sharePct).toBeLessThan(45);
    expect(mixed.brokenPromises).toBe(0);
    expect(mixed.thankedPct).toBeGreaterThan(90);
    expect(mixed.answeredPct).toBeGreaterThan(normal.answeredPct * 0.75);
    expect(mixed.perHour.costUsd).toBeLessThan(normal.perHour.costUsd * 1.15);
  }, 60_000);
});
