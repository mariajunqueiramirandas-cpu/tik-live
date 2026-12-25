import { describe, expect, it } from "bun:test";
import { EFFECTS, EMOTIONS, type Persona, runOfShow } from "@tik-live/shared";
import { CONTROL_NAMES, controlTag } from "../../src/runtime/brain/control-tags";
import { HOLD_MS, LATER_REST_MS, STAY_MS, VOTE_MS } from "../../src/runtime/brain/controls";
import { Conversation } from "../../src/runtime/brain/conversation";
import { Director, type DirectorOptions } from "../../src/runtime/brain/director";
import type { HostActions, HostBrain } from "../../src/runtime/brain/host";
import { ViewerMemory } from "../../src/runtime/brain/memory";
import { buildSystemPrompt, type TurnRequest } from "../../src/runtime/brain/prompt";
import { SentenceSplitter, toUtterance, type Utterance } from "../../src/runtime/brain/sentences";
import { Triage } from "../../src/runtime/brain/triage";
import type { GameMaster } from "../../src/runtime/games/master";
import { SafetyGate, type Moderator } from "../../src/runtime/safety/gate";
import { SpeechPipeline } from "../../src/runtime/voice/pipeline";
import { NoTts } from "../../src/runtime/voice/tts";
import { simulate } from "../sim/live-sim";
import { chat, fakeClock, gift, persona } from "./helpers";

const VOTE = "Bora resolver isso agora, digita o número! [vote: Pizza ou hambúrguer? | Pizza | Hambúrguer]";

/** Writes what the test gives it, the way the model would: raw text, cut into sentences. */
class WritingHost implements HostBrain {
  readonly name = "writing";
  turns: TurnRequest[] = [];
  next = "";
  private count = 0;
  /** Runs while the turn is being written. */
  meanwhile: (() => void) | undefined;
  async *generate(turn: TurnRequest, _signal: AbortSignal, actions: HostActions = {}): AsyncGenerator<Utterance> {
    this.turns.push(turn);
    const splitter = new SentenceSplitter();
    const raw = this.next || `Fala número ${++this.count} sobre ${turn.kind}.`;
    this.next = "";
    for (const sentence of [...splitter.push(raw), ...splitter.flush()]) {
      const line = toUtterance(sentence);
      if (line) yield line;
      else {
        const control = controlTag(sentence);
        if (control) actions.control?.(control);
      }
    }
    this.meanwhile?.();
    this.meanwhile = undefined;
  }
  reconfigure(): void {}
  /** The last turn's brief. */
  get brief(): string {
    return this.turns.at(-1)?.context.brief ?? "";
  }
}

const safe: Moderator = { model: "test", review: async () => ({ safe: true }) };

async function setup(options: Partial<DirectorOptions> & { show?: Partial<Persona>; moderator?: Moderator } = {}) {
  const { show, moderator = safe, ...rest } = options;
  const clock = fakeClock();
  const memory = new ViewerMemory({ now: clock.now });
  const triage = new Triage({ blocklist: [], hostName: persona.name, memory, now: clock.now });
  const aired: string[] = [];
  const got = { votes: [] as unknown[], hooks: [] as Array<{ text: string | null; by?: string | undefined }>, challenges: [] as unknown[], segments: [] as string[] };
  const gate = new SafetyGate({ blocklist: ["proibido"], moderator });
  const speech = new SpeechPipeline(new NoTts(), gate, { play: async (cue) => void aired.push(cue.text), interrupt: () => {} }, {}, clock.now);
  const host = new WritingHost();
  const director = new Director({
    persona: { ...persona, segments: [{ id: "a", title: "Resenha", minutes: 60, prompt: "Converse." }, { id: "b", title: "Fim", minutes: 5, prompt: "Feche." }], support: false, challenges: true, ...show },
    host,
    triage,
    memory,
    speech,
    stage: {
      alert: () => {},
      segment: (segment) => void got.segments.push(segment.title),
      stats: () => {},
      vote: (vote) => void got.votes.push(vote),
      hook: (text, by) => void got.hooks.push({ text, by }),
      challenge: (challenge) => void got.challenges.push(challenge),
    },
    reviewMessage: (text) => gate.checkViewerMessage(text),
    blocklist: () => ["proibido"],
    deadAirMs: 7_000,
    giftPerks: () => false,
    showSeed: 0,
    random: () => 0,
    now: clock.now,
    ...rest,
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
  const says = (handle: string, text: string) => director.handleEvent(chat(handle, text, clock.now()));
  /** The host's next turn (an answer to somebody) writes this. */
  const write = async (raw: string, asking = `e aí, tudo bem? ${clock.now()}`) => {
    host.next = raw;
    says("ana", asking);
    await step(3_000);
  };
  await step(); // the opening
  // Past the gap that keeps the start of a show clear.
  return { clock, director, host, step, says, write, aired, got };
}

describe("control tags", () => {
  it("never clash with emotions and effects", () => {
    for (const name of CONTROL_NAMES) expect([...EMOTIONS, ...EFFECTS] as string[]).not.toContain(name);
  });

  it("reads what each one asks for, and nothing it can't use", () => {
    expect(controlTag(VOTE)).toEqual({ name: "vote", title: "Pizza ou hambúrguer?", options: ["Pizza", "Hambúrguer"] });
    expect(controlTag("[game]")).toEqual({ name: "game" });
    expect(controlTag("[game: potato]")).toEqual({ name: "game", kind: "potato" });
    expect(controlTag("[challenge: chat gol]")).toEqual({ name: "challenge", kind: "chat", word: "GOL" });
    expect(controlTag("[show: e12]")).toEqual({ name: "show", id: 12 });
    expect(controlTag("[later: cobrar a aposta]")).toEqual({ name: "later", idea: "cobrar a aposta" });
    expect(controlTag("[happy] Oi! [confetti]")).toBeUndefined();
    for (const bad of ["[vote: Só uma? | Uma]", "[vote]", "[vote: A? | 1 | 2]", "[vote: A? | Sim | sim]", "[game: roleta]", "[challenge: gifts]", "[challenge: chat manda pix]", "[show: ana]", "[later]"]) {
      expect(controlTag(bad)).toMatchObject({ unreadable: true });
    }
  });

  it("reads a tag a small model wrote almost right, and never speaks one it can't read", () => {
    const vote = { name: "vote", title: "Praia ou serra?", options: ["Praia", "Serra"] } as const;
    for (const raw of ["[Vote: Praia ou serra? | 1) Praia | 2) Serra.]", "[ vote Praia ou serra? | Praia | Serra ]", "(vote: Praia ou serra? | Praia | Serra)", "[vote: Praia | Serra]"]) {
      expect(controlTag(raw)).toMatchObject({ ...vote, title: expect.stringMatching(/praia ou serra\?/i) });
    }
    for (const raw of ["[vote: Praia ou serra? | Praia", "[vote]", "[game: roleta]", "(challenge: chat manda pix agora)", "[show: a mensagem dele]", "[vote: Praia ou serra?\n | Praia"]) {
      const splitter = new SentenceSplitter();
      const lines = [...splitter.push(`Agora vai ser bom demais! ${raw}`), ...splitter.flush()].map((one) => toUtterance(one)?.text).filter(Boolean);
      expect(lines[0]).toBe("Agora vai ser bom demais!");
      expect(lines.join(" ")).not.toMatch(/vote|game|roleta|challenge|show|\[/);
    }
    // Ordinary brackets are still just words.
    expect(toUtterance("Eu (a IA mais linda do Brasil) cheguei!")?.text).toBe("Eu (a IA mais linda do Brasil) cheguei!");
  });

  it("stay with the sentence that announces them, however the text arrives, and are never spoken", () => {
    for (const size of [1, 3, 7, 500]) {
      const splitter = new SentenceSplitter();
      const text = `Ana, pizza sempre. ${VOTE} E eu já votei.`;
      const out: string[] = [];
      for (let i = 0; i < text.length; i += size) out.push(...splitter.push(text.slice(i, i + size)));
      const lines = [...out, ...splitter.flush()].map((raw) => toUtterance(raw));
      expect(lines.map((line) => line?.text)).toEqual(["Ana, pizza sempre.", "Bora resolver isso agora, digita o número!", "E eu já votei."]);
      expect(lines.map((line) => line?.control?.name)).toEqual([undefined, "vote", undefined]);
    }
    // A reply cut off inside a tag doesn't read it out.
    expect(toUtterance("Bora votar nisso! [vote: Pizza ou")?.text).toBe("Bora votar nisso!");
  });
});

describe("the host's own calls (ADR-0059)", () => {
  it("opens a vote as the line airs, counts it, and tells the host how it went", async () => {
    const { host, write, step, says, got, director, aired } = await setup();
    await write(VOTE);
    expect(host.brief).toMatch(/Yours now.*\[vote: /);
    expect(aired.at(-1)).toBe("Bora resolver isso agora, digita o número!");
    await step(1_000);
    expect(got.votes.at(-1)).toEqual({ title: "Pizza ou hambúrguer?", options: ["Pizza", "Hambúrguer"], tally: [0, 0] });
    says("bia", "2");
    says("caio", "hambúrguer");
    says("caio", "1");
    expect(director.voteStatus()).toMatchObject({ title: "Pizza ou hambúrguer?", options: [{ label: "Pizza", votes: 0 }, { label: "Hambúrguer", votes: 2 }] });
    await write("Tá pegando fogo.");
    expect(host.brief).toContain("Your vote is on screen");
    expect(host.brief).not.toMatch(/Yours now.*\[vote/);
    await step(VOTE_MS);
    await step(1_000);
    expect(got.votes.at(-1)).toBeNull();
    expect(host.turns.some((turn) => turn.kind === "game" && turn.note?.includes("2) Hambúrguer: 2"))).toBe(true);
    // Not another one right away.
    await write("Seguimos.");
    expect(host.brief).not.toMatch(/Yours now.*\[vote/);
  });

  it("counts a gifter's vote for more, like every vote on the show (ADR-0057)", async () => {
    const { director, says, write, step } = await setup({ giftPerks: () => true });
    director.handleEvent(gift("duda", "Rosa", 1));
    await step(3_000);
    await step(3_000);
    await write(VOTE);
    says("duda", "2");
    says("bia", "1");
    const votes = director.voteStatus()?.options.map((option) => option.votes) ?? [];
    expect(votes[0]).toBe(1);
    expect(votes[1]).toBeGreaterThan(1);
  });

  it("drops an announcement that can't happen, and what follows it, and says so to the host", async () => {
    const { host, write, step, aired, got, director } = await setup();
    await write(VOTE);
    const before = aired.length;
    await write("Boa, Ana, falou tudo mesmo. Outra votação valendo! [vote: Praia ou serra? | Praia | Serra] Quero ver a praia ganhar.");
    expect(aired.slice(before)).toEqual(["Boa, Ana, falou tudo mesmo."]);
    await step(1_000);
    expect(got.votes.filter(Boolean)).toHaveLength(1);
    await write("Tá bom então.");
    expect(host.turns.at(-1)?.context.room).toContain("that control wasn't open");
    expect(director.controlUsage().vote).toEqual({ used: 1, refused: 1 });
  });

  it("looks again as the line airs: a gift that came in meanwhile stops it", async () => {
    const { host, write, director, aired, got, step } = await setup();
    const before = aired.length;
    host.meanwhile = undefined;
    const original = director.voteStatus();
    expect(original).toBeNull();
    // The gift lands between the writing and the airing.
    const run = host.generate.bind(host);
    host.generate = async function* (turn, signal, actions) {
      for await (const line of run(turn, signal, actions)) {
        yield line;
        if (line.control) director.handleEvent(gift("duda", "Leão", 500));
      }
    };
    await write(VOTE);
    await step(1_000);
    expect(aired.slice(before)).not.toContain("Bora resolver isso agora, digita o número!");
    expect(got.votes.filter(Boolean)).toHaveLength(0);
  });

  it("reviews the words on screen with the line, and a line the gate stops takes its vote and the rest with it", async () => {
    const seen: string[] = [];
    const moderator: Moderator = {
      model: "test",
      review: async (text) => {
        seen.push(text);
        return text.includes("Hambúrguer") ? { safe: false, reason: "teste" } : { safe: true };
      },
    };
    const { write, got, aired, step } = await setup({ moderator });
    const before = aired.length;
    await write(`${VOTE} Eu já sei quem ganha essa.`);
    await step(1_000);
    expect(seen.some((text) => text.includes("digita o número!") && text.includes("Pizza / Hambúrguer"))).toBe(true);
    expect(aired.slice(before)).toEqual([]);
    expect(got.votes.filter(Boolean)).toHaveLength(0);
    await write("Bora de novo, agora vai! [vote: Isso é proibido? | Sim | Não]");
    expect(got.votes.filter(Boolean)).toHaveLength(0);
  });

  it("starts a challenge with the room's own numbers, without announcing it twice, and pushes the show's own back", async () => {
    const { host, write, got, step } = await setup();
    await write("Quero ver esse chat gritar comigo! [challenge: chat GOL]");
    await step(1_000);
    expect(got.challenges.at(-1)).toMatchObject({ kind: "chat", detail: "digite GOL no chat", result: null });
    await step(1_000);
    expect(host.turns.some((turn) => turn.note?.includes("Comment rush, on screen now"))).toBe(false);
  });

  it("pulls a game, and not on top of another one", async () => {
    const started: unknown[] = [];
    let active = false;
    const games = {
      start: (config: unknown, source: string) => (started.push([config, source]), (active = true), { ok: true }),
      isActive: () => active,
      source: () => (active ? "host" : null),
      status: () => null,
      stop: () => {},
      tick: () => {},
      lastEndedAt: () => -Infinity,
      lastKind: () => null,
      hostContext: () => undefined,
      fillerNote: () => undefined,
      hasCue: () => false,
      wantsFloor: () => false,
      handleChat: () => false,
      handleLike: () => {},
      handleGift: () => {},
    } as unknown as GameMaster;
    const { write, host } = await setup({ games });
    await write("Esse papo tá morno, bora de batata quente! [game: potato]");
    expect(started).toEqual([[{ kind: "potato", rounds: 3 }, "host"]]);
    await write("Mais um jogo agora! [game]");
    expect(started).toHaveLength(1);
    expect(host.brief).not.toMatch(/Yours now.*\[game/);
  });

  it("puts a viewer's message on screen once the moderator passed it, and only one it can read", async () => {
    const { host, says, step, got, clock } = await setup();
    says("leo", "pizza doce é crime 🍕");
    const id = async () => {
      host.next = "Olha isso aqui, gente, olha isso! [show: e1]";
      await step(3_000);
    };
    // The host sees which id it is in the room.
    host.next = "";
    await id();
    const seen = /id="e(\d+)" from="leo"/.exec(host.turns.at(-1)?.context.room ?? "")?.[1];
    expect(seen).toBeDefined();
    if (seen !== "1") {
      says("ana", `concordo demais com o leo ${clock.now()}`);
      host.next = `Olha isso aqui, gente, olha isso! [show: e${seen}]`;
      await step(3_000);
    }
    expect(got.hooks).toEqual([{ text: "pizza doce é crime", by: "leo" }]);
    await step(10_000);
    expect(got.hooks.at(-1)).toEqual({ text: null, by: undefined });
  });

  it("keeps a viewer's message off the stage when the moderator says no, but the host still answers", async () => {
    const moderator: Moderator = { model: "test", review: async (_text, context) => (context?.startsWith("A viewer wrote this") ? { safe: false, reason: "não" } : { safe: true }) };
    const { host, says, step, got, aired } = await setup({ moderator });
    says("leo", "o síndico do 302 é ladrão");
    host.next = "Rapaz, essa foi pesada demais! [show: e1]";
    await step(3_000);
    expect(aired.at(-1)).toBe("Rapaz, essa foi pesada demais!");
    expect(got.hooks).toEqual([]);
  });

  it("stretches a good talk once, and never cuts a creator's own segment", async () => {
    const { director, write, host, step, clock } = await setup({ show: { segments: [{ id: "a", title: "Resenha", minutes: 10, prompt: "Converse." }, { id: "b", title: "Fim", minutes: 5, prompt: "Feche." }] } });
    await step(3 * 60_000);
    const before = director.state().segmentEndsInSec;
    const at = clock.now();
    await write("Esse assunto tá bom demais! [stay]");
    expect(director.state().segmentEndsInSec).toBe(before + STAY_MS / 1000 - (clock.now() - at) / 1000);
    await write("Fala mais. [next]");
    expect(host.brief).not.toMatch(/Yours now.*\[(stay|next)/);
    expect(director.state().segment.title).toBe("Resenha");
    expect(director.state().segmentEndsInSec).toBeGreaterThan(300);
  });

  it("holds the show's own challenge while the host keeps a talk going", async () => {
    const { write, step, got } = await setup();
    await step(3 * 60_000 - 5_000);
    await write("Não, pera, isso aqui tá bom demais! [stay]");
    await step(30_000);
    expect(got.challenges.filter(Boolean)).toHaveLength(0);
    await step(HOLD_MS);
    await step(25_000);
    expect(got.challenges.filter(Boolean).length).toBeGreaterThan(0);
  });

  it("leaves a dead subject on an automatic show", async () => {
    const { director, write, step } = await setup({ show: { autoShow: true, finalVote: false } });
    const first = director.segment().title;
    await step(2.5 * 60_000);
    await write("Tá, esse assunto já deu o que tinha que dar. [next]");
    expect(director.segment().title).toBe(first);
    await step(8_000);
    await step(8_000);
    expect(director.segment().title).not.toBe(first);
  });

  it("is told to start something when the room has had nothing to do, and not again right away (ADR-0070)", async () => {
    const { host, step } = await setup({ show: { challenges: false } });
    const led = () => host.turns.filter((turn) => turn.lead);
    await step(30_000);
    await step(30_000);
    expect(led()).toHaveLength(0);
    // Past the first minute or so; a call to passers-by may take one quiet moment first.
    await step(30_000);
    await step(20_000);
    expect(led()).toHaveLength(1);
    expect(host.brief).toContain("start something this turn");
    expect(host.brief).toContain("Yours now, use one: [vote: pergunta? | opção | opção], [stay].");
    await step(20_000);
    expect(host.turns.at(-1)?.kind).toBe("filler");
    expect(led()).toHaveLength(1);
    // It didn't do it: it's told again a minute later.
    await step(45_000);
    expect(led()).toHaveLength(2);
  });

  it("isn't told to start anything while the room has something to do", async () => {
    const { host, step, write, got } = await setup({ show: { challenges: false } });
    await step(60_000);
    await step(31_000);
    const before = host.turns.filter((turn) => turn.lead).length;
    await write(VOTE);
    await step(1_000);
    expect(got.votes.filter(Boolean).length).toBeGreaterThan(0);
    const during = host.turns.filter((turn) => turn.lead).length;
    expect(during).toBeLessThanOrEqual(before + 1);
    for (let i = 0; i < 5; i++) await step(15_000);
    expect(host.turns.filter((turn) => turn.lead)).toHaveLength(during);
  });

  it("isn't told to start anything when the creator runs the show", async () => {
    const { host, step } = await setup({ show: { hostControls: false, challenges: false } });
    for (let i = 0; i < 10; i++) await step(30_000);
    expect(host.turns.some((turn) => turn.lead)).toBe(false);
  });

  it("brings a kept idea back later, as data", async () => {
    const { write, host, step } = await setup();
    await write("Guarda essa, Ana. [later: cobrar a aposta da Ana]");
    await step(20_000);
    expect(host.turns.at(-1)?.context.room).not.toContain("<idea>");
    await step(LATER_REST_MS);
    await step(20_000);
    const back = host.turns.find((turn) => turn.context.room.includes("<idea>cobrar a aposta da Ana</idea>"));
    expect(back?.kind).toBe("filler");
    expect(back?.context.brief).not.toContain("aposta");
  });

  it("lets the host choose how the show opens, and with which segment on an automatic show", async () => {
    const show = { autoShow: true, finalVote: false };
    const plan = runOfShow({ ...persona, ...show }, 0, 0, () => 1);
    const run = await setup({ show });
    expect(run.host.turns[0]?.context.brief).toContain("How you begin is your call");
    expect(run.host.turns[0]?.context.brief).toContain(`[start: 3] "${plan[2]?.title}"`);

    const clockless = await openWith(`Interrompo a programação pra uma treta séria! [start: 3]`, show);
    expect(clockless.director.segments().map((segment) => segment.title)).toEqual([plan[2], plan[0], plan[1], ...plan.slice(3)].map((segment) => segment?.title as string));
    expect(clockless.got.segments.at(-1)).toBe(plan[2]?.title as string);

    // A creator's own order is theirs.
    const own = await openWith("Vou começar pelo fim! [start: 2]", {});
    expect(own.host.turns[0]?.context.brief).not.toContain("[start:");
    expect(own.director.segment().title).toBe("Resenha");
    expect(own.aired).toEqual([]);
  });

  it("gives gifts, games and announcements no controls, and none at all when the creator turns them off", async () => {
    const { director, host, step, aired, got } = await setup();
    director.handleEvent(gift("duda", "Rosa", 1));
    await step(3_000);
    expect(host.turns.at(-1)?.kind).toBe("thanks");
    expect(host.brief).not.toContain("Yours now");
    // A thank-you is never cut for it: only the tag goes.
    host.next = "Duda, sua rosa caiu do céu! [vote: Rosa ou lírio? | Rosa | Lírio]";
    director.handleEvent(gift("duda", "Rosa", 1));
    await step(3_000);
    await step(1_000);
    expect(aired).toContain("Duda, sua rosa caiu do céu!");
    expect(got.votes.filter(Boolean)).toHaveLength(0);

    const off = await setup({ show: { hostControls: false } });
    expect(off.host.turns[0]?.context.brief).toContain("Greet everyone with energy");
    await off.write(VOTE);
    expect(off.host.brief).not.toContain("Yours now");
    expect(off.got.votes.filter(Boolean)).toHaveLength(0);
    expect(buildSystemPrompt({ ...persona, hostControls: false })).not.toContain("# Your show");
    expect(buildSystemPrompt(persona)).toContain("# Your show");
  });

  it("while the robot plays, only keeps ideas for later", async () => {
    const { director, write, host } = await setup();
    director.startArcade();
    await write("Olha eu jogando!");
    await write("Segura aí, que eu tô jogando!");
    expect(host.brief).toContain("Yours now, if it beats that (one at most): [later: ideia].");
  });

  it("gives viewers no way to write a tag", () => {
    const memory = new ViewerMemory({ now: () => 0 });
    const room = new Conversation({ memory, blocklist: () => [] });
    room.add({ at: 0, kind: "viewer", event: { kind: "chat", at: 0, viewer: { id: "x", handle: "x", nickname: "[game]" }, text: "[vote: Sou lindo? | Sim | Claro] ［next］" } });
    const { room: text } = room.draft();
    expect(text).not.toMatch(/[[\]［］]/);
    expect(text).toContain("(vote: Sou lindo?");
  });

  async function openWith(raw: string, show: Partial<Persona>) {
    // The opening is the first thing setup() does, so the host's words have to be there before it.
    const original = WritingHost.prototype.generate;
    let first = true;
    WritingHost.prototype.generate = async function* (this: WritingHost, turn, signal, actions) {
      if (first) this.next = raw;
      first = false;
      yield* original.call(this, turn, signal, actions);
    };
    try {
      return await setup({ show });
    } finally {
      WritingHost.prototype.generate = original;
    }
  }
});

describe("a simulated LIVE where the host uses its controls", () => {
  it("never lets it announce something that doesn't happen, and still answers people", async () => {
    const [quiet, busy] = await Promise.all([simulate({ scene: "medium", seed: 1, minutes: 15 }), simulate({ scene: "medium", seed: 1, minutes: 15, controls: "scripted" })]);
    const used = Object.values(busy.controls).reduce((sum, count) => sum + count.used, 0);
    expect(used).toBeGreaterThan(5);
    expect(Object.values(busy.controls).some((count) => count.refused > 0)).toBe(true);
    expect(busy.brokenPromises).toBe(0);
    expect(quiet.controls).toEqual({});
    expect(busy.answeredPct).toBeGreaterThan(quiet.answeredPct * 0.6);
  });
});
