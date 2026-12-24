import { describe, expect, it } from "bun:test";
import type { LiveEvent, Persona } from "@tik-live/shared";
import type { Chronicler } from "../../src/runtime/brain/chronicle";
import { Director, type DirectorOptions } from "../../src/runtime/brain/director";
import { fade, type Moment, restWorth, smallGiftWorth, takeFloor, WORTH_SAYING } from "../../src/runtime/brain/floor";
import type { HostActions, HostBrain } from "../../src/runtime/brain/host";
import { ViewerMemory } from "../../src/runtime/brain/memory";
import type { TurnPlan, TurnRequest } from "../../src/runtime/brain/prompt";
import { asksForMore, type Utterance } from "../../src/runtime/brain/sentences";
import { Triage } from "../../src/runtime/brain/triage";
import { StreamPulse } from "../../src/runtime/pulse";
import { SafetyGate } from "../../src/runtime/safety/gate";
import { SpeechPipeline, type SpeechOutput } from "../../src/runtime/voice/pipeline";
import { NoTts } from "../../src/runtime/voice/tts";
import { simulate } from "../sim/live-sim";
import { chat, fakeClock, gift, persona } from "./helpers";

/** Says the lines queued up for its next turn; `more` leaves the thought open. */
class ScriptHost implements HostBrain {
  readonly name = "script";
  turns: TurnRequest[] = [];
  next: string[] = [];
  more = false;
  private count = 0;
  async *generate(turn: TurnRequest, _signal: AbortSignal, actions: HostActions = {}): AsyncGenerator<Utterance> {
    this.turns.push(turn);
    const lines = this.next.length ? this.next : [`line ${++this.count} for ${turn.kind}`];
    this.next = [];
    for (const text of lines) yield { text, emotion: "neutral" };
    if (this.more) actions.keepThread?.();
    this.more = false;
  }
  reconfigure(): void {}
}

/** Holds each line on stage until the test lets it finish. */
class HeldOutput implements SpeechOutput {
  played: string[] = [];
  private release: (() => void) | undefined;
  play(cue: { text: string }): Promise<void> {
    this.played.push(cue.text);
    return new Promise((resolve) => (this.release = resolve));
  }
  interrupt(): void {}
  finish(): void {
    this.release?.();
  }
}

function setup(options: Partial<DirectorOptions> = {}, output: SpeechOutput = { play: async () => {}, interrupt: () => {} }) {
  const clock = fakeClock();
  const memory = new ViewerMemory({ now: clock.now });
  const triage = new Triage({ blocklist: [], hostName: persona.name, memory, now: clock.now });
  const speech = new SpeechPipeline(new NoTts(), new SafetyGate({ blocklist: [] }), output, {}, clock.now);
  const host = new ScriptHost();
  const quiet: Persona = { ...persona, segments: [{ id: "a", title: "Resenha", minutes: 60, prompt: "Converse." }], support: false };
  const director = new Director({
    persona: quiet,
    host,
    triage,
    memory,
    speech,
    stage: { alert: () => {}, segment: () => {}, stats: () => {} },
    deadAirMs: 7_000,
    giftPerks: () => false,
    showSeed: 0,
    random: () => 0,
    now: clock.now,
    ...options,
  });
  director.handleEvent({ kind: "viewers", at: clock.now(), count: 20 });
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const step = async (ms = 0) => {
    clock.advance(ms);
    await director.tick();
    await settle();
  };
  /** An event stamped with the clock, as the runtime gets them. */
  const see = (event: LiveEvent) => director.handleEvent({ ...event, at: clock.now() });
  return { clock, director, host, triage, speech, step, settle, see };
}

const who = (turn: TurnRequest | undefined) => turn?.items.map((item) => ("viewer" in item.event ? item.event.viewer.handle : ""));

describe("the floor", () => {
  const moment = (name: string, worth: number, empty = false): Moment => ({ name, worth, take: () => (empty ? undefined : ({ note: name } as TurnPlan)) });

  it("gives the next beat to whatever is worth most now, and to nobody when nothing is worth saying", () => {
    expect(takeFloor([moment("filler", 10), moment("chat", 60), moment("thread", 34)])?.note).toBe("chat");
    expect(takeFloor([moment("first", 60), moment("second", 60)])?.note).toBe("first");
    // Nothing in it after all: the next best goes.
    expect(takeFloor([moment("chat", 60, true), moment("thread", 34)])?.note).toBe("thread");
    expect(takeFloor([moment("old joke", WORTH_SAYING - 1)])).toBeUndefined();
    expect(takeFloor([])).toBeUndefined();
  });

  it("lets worth fade with time", () => {
    expect(fade(80, 0, 10_000)).toBe(80);
    expect(fade(80, 10_000, 10_000)).toBe(40);
    expect(restWorth(0)).toBeGreaterThan(restWorth(4_000));
    // A small gift grows instead, so nobody waits forever, and steps back right after a thank-you.
    expect(smallGiftWorth(20_000, false)).toBeGreaterThan(smallGiftWorth(1_000, false));
    expect(smallGiftWorth(1_000, true)).toBeLessThan(smallGiftWorth(1_000, false));
  });
});

describe("a host that lives in the moment (ADR-0051)", () => {
  it("answers what was just asked before an equal question from a while ago", async () => {
    const { host, step, see } = setup();
    await step();
    for (const name of ["ana", "bia"]) see(chat(name, `qual seu time, ${name}?`));
    // The host is held up meanwhile (a gift's thank-you, a game round).
    await step(500);
    expect(host.turns).toHaveLength(1);
    see(chat("caio", "você sonha?"));
    await step(1_000);
    expect(who(host.turns.at(-1))).toContain("caio");
    for (const name of ["duda", "edu"]) see(chat(name, `gato ou cachorro, ${name}?`));
    await step(12_000);
    // The one left from before is worth less by now than the two that just came in.
    expect(who(host.turns.at(-1))).toEqual(["duda", "edu"]);
  });

  it("picks its own unfinished thought back up, a few beats at most, and answers people in between", async () => {
    const { host, step, see } = setup();
    await step();
    host.more = true;
    await step(8_000);
    expect(host.turns.at(-1)?.kind).toBe("filler");
    see(chat("ana", "conta mais!"));
    await step(2_000);
    expect(host.turns.at(-1)?.kind).toBe("react");
    host.more = true;
    await step(2_000);
    expect(host.turns.at(-1)?.kind).toBe("thread");
    expect(host.turns.at(-1)?.note).toContain("you were interrupted");
    // The host sees that it left the thought open.
    expect(host.turns.at(-1)?.context.history.some((turn) => turn.reply.endsWith("[more]"))).toBe(true);
    host.more = true; // one more than it gets
    await step(2_000);
    expect(host.turns.at(-1)?.note).toContain("this is its last beat");
    await step(2_000);
    expect(host.turns.at(-1)?.note).toContain("this is its last beat"); // no fourth beat: quiet instead
  });

  it("lets an unfinished thought go once it's cold", async () => {
    const { host, step, director } = setup();
    await step();
    host.more = true;
    await step(8_000);
    director.pause();
    await step(40_000);
    director.resume();
    await step(2_000);
    expect(host.turns.at(-1)?.kind).toBe("filler"); // something new, not the old story
  });

  it("drops the end of a beat when someone's waiting, and tells the host it was never said", async () => {
    const output = new HeldOutput();
    const { host, step, see, settle, speech } = setup({}, output);
    await step();
    output.finish();
    await settle();
    host.next = ["Gente, que calor.", "Sabe o que eu faria agora?", "Um mergulho, claro."];
    see(chat("ana", "que calor hoje"));
    await step(2_000);
    expect(output.played.at(-1)).toBe("Gente, que calor.");
    expect(speech.pending()).toBe(2);
    await step(3_000);
    expect(speech.pending()).toBe(2); // nobody is waiting: the thought goes on
    see(chat("bia", "Blip, você sonha?"));
    await step(6_000);
    output.finish();
    await settle();
    await step(200);
    const answer = host.turns.at(-1);
    expect(who(answer)).toEqual(["bia"]);
    expect(answer?.context.room).toContain("Um mergulho, claro.");
    expect(output.played).not.toContain("Um mergulho, claro.");
  });

  it("never airs a loose line whose moment passed while it waited", async () => {
    const output = new HeldOutput();
    const { host, step, settle, clock } = setup({}, output);
    await step();
    output.finish();
    await settle();
    host.next = ["Olha essa.", "Isso foi agora mesmo."];
    await step(8_000);
    expect(output.played.at(-1)).toBe("Olha essa.");
    clock.advance(20_000); // the stage was stuck on the first line
    output.finish();
    await settle();
    expect(output.played).not.toContain("Isso foi agora mesmo.");
    await step(8_000);
    expect(host.turns.at(-1)?.context.room).toContain("Isso foi agora mesmo.");
  });

  /** A like challenge (45 s) starts while the host is stuck on a line, and the host is free again after `heldMs`. */
  async function challengeWhileBusy(heldMs: number) {
    const output = new HeldOutput();
    const segments = [{ id: "a", title: "Resenha", minutes: 60, prompt: "Converse." }];
    const run = setup({ persona: { ...persona, segments, support: false, challenges: true }, deadAirMs: 600_000 }, output);
    run.host.next = ["Um.", "Dois."];
    await run.step();
    await run.step(4 * 60_000);
    expect(run.host.turns).toHaveLength(1);
    await run.step(heldMs);
    output.finish();
    await run.settle();
    output.finish();
    await run.settle();
    await run.step(200);
    const notes = () => run.host.turns.map((turn) => turn.note ?? "");
    return { ...run, notes };
  }

  it("announces a challenge with the time that's really left", async () => {
    const { notes } = await challengeWhileBusy(10_000);
    expect(notes().at(-1)).toContain("Like challenge, on screen now");
    expect(notes().at(-1)).toContain("about 35 seconds left");
  });

  it("doesn't announce a challenge that's nearly over, or comment on one nobody heard about", async () => {
    const { notes, step } = await challengeWhileBusy(38_000);
    expect(notes()).toHaveLength(1);
    await step(8_000);
    await step(2_000);
    expect(notes().some((note) => note.includes("like challenge") || note.includes("Like challenge"))).toBe(false);
  });

  it("comes back to something from earlier in the show before it reaches for a stock idea", async () => {
    const chronicler: Chronicler = { update: async () => ({ summary: "Ana promised to sing.", notes: [], ideas: ["ana said she'd sing before the end"] }) };
    const { host, step, see } = setup({ chronicler });
    await step();
    for (let i = 0; i < 8; i++) {
      see(chat(`v${i}`, `mensagem número ${i}`));
      await step(35_000);
    }
    await step(8_000);
    await step(8_000);
    const quiet = host.turns.find((turn) => turn.kind === "filler" && turn.note?.includes("<idea>"));
    // It's data in the room, never part of the director's own words.
    expect(quiet?.context.room).toContain("ana said she'd sing before the end");
    expect(quiet?.context.brief).not.toContain("ana said she'd sing");
  });

  it("keeps a memo of past briefs, not the whole of them", async () => {
    const { host, step, see } = setup();
    await step();
    see(chat("ana", "você sonha?"));
    await step(2_000);
    await step(8_000);
    const past = host.turns.at(-1)?.context.history.at(-1);
    expect(past?.brief).toContain("(react)");
    expect(past?.brief).not.toContain("Stream:");
  });

  it("reads [more] as leaving the thought open", () => {
    expect(asksForMore("E aí ele abriu a porta... [more]")).toBe(true);
    expect(asksForMore("I want more pizza")).toBe(false);
  });
});

describe("whose turn it is when gifts and chat compete", () => {
  it("puts every gift first unless the channel says otherwise (ADR-0046)", async () => {
    const { host, step, see } = setup();
    await step();
    see(chat("ana", "Blip, você sonha?"));
    see(gift("bia", "Rosa", 1));
    await step(2_000);
    expect(host.turns.at(-1)?.kind).toBe("thanks");
  });

  it("balanced: answers chat first and thanks the small gifts in the same breath; a big gift still goes first", async () => {
    const { host, step, see } = setup({ giftsFirst: () => false });
    await step();
    see(chat("ana", "Blip, você sonha?"));
    see(gift("bia", "Rosa", 1));
    await step(2_000);
    expect(host.turns.at(-1)?.kind).toBe("react");
    expect(who(host.turns.at(-1))).toEqual(["bia", "ana"]);
    see(chat("caio", "Blip, qual seu time?"));
    see(gift("duda", "Rosquinha", 30));
    await step(2_000);
    expect(host.turns.at(-1)?.kind).toBe("thanks");
    expect(who(host.turns.at(-1))).toEqual(["duda"]);
  });

  it("balanced: nobody's gift goes without a thank-you", async () => {
    const { host, step, see } = setup({ giftsFirst: () => false });
    await step();
    see(gift("bia", "Rosa", 1));
    await step(2_000);
    expect(host.turns.at(-1)?.kind).toBe("thanks");
  });
});

describe("StreamPulse", () => {
  it("sums up how present the host was and what each part cost, once per stream", () => {
    const pulse = new StreamPulse();
    expect(pulse.drain()).toBeNull();
    pulse.aired({ turnId: "t1", turnKind: "react", originAt: 1_000, startedAt: 3_000, first: true }, 6_000);
    pulse.aired({ turnId: "t1", turnKind: "react", originAt: 1_000, startedAt: 3_000, first: false }, 9_000);
    pulse.aired(undefined, 9_000); // a line the owner typed
    pulse.spent({ kind: "tts", characters: 40, costUsd: 0.01 });
    pulse.spent({ kind: "turn", source: "chronicle", model: "claude-haiku-5-5", inputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 });
    const summary = pulse.drain();
    expect(summary).toMatchObject({ answers: 1, answerAgeP50: 5, lineAgeP90: 6, linesPct: { react: 100 } });
    expect(summary?.centsBySource.voice).toBe(1);
    expect(Object.keys(summary?.centsBySource ?? {})).toEqual(["voice", "chronicle"]);
    expect(pulse.drain()).toBeNull();
  });
});

describe("a simulated LIVE", () => {
  // Bounds with room to spare: they catch a host that goes back to working through a line, not a point more or less.
  it("answers people while it still matters on a busy stretch, and never announces what's over", async () => {
    const live = await simulate({ scene: "medium", minutes: 30, seed: 1 });
    expect(live.answerAge.p50).toBeLessThan(18);
    expect(live.oldAnswersPct).toBeLessThan(45);
    expect(live.announcedLate).toBe(0);
    expect(live.thankedPct).toBeGreaterThan(95);
    expect(live.talkPct.thanks ?? 0).toBeLessThan(25);
  });
});
