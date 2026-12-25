/**
 * A LIVE on a virtual clock (ADR-0051): the real director, triage, turn
 * engine, speech pipeline and games, with a stand-in for the model, the
 * voice, the moderator and the audience. It answers the questions unit tests
 * can't: how old is what the host answers, how many people get an answer, how
 * many lines air after their moment, and what an hour costs.
 *
 *   bun apps/server/test/sim/live-sim.ts [--minutes 120] [--seeds 1,2] [--scene tiny,calm,medium,full] [--gifts first,balanced] [--mix plain|ladder|roses] [--arcade off,on,mixed] [--controls scripted|quiet|off] [--briefs] [--json]
 *
 * The audience is the same for the same scene and seed whatever the host does,
 * so two versions of the code can be compared: copy this file into a checkout
 * of the other one. It measures behavior, not wit: the stand-in model obeys
 * the brief's length and says nothing in particular. With `--controls
 * scripted` it also uses what the brief says is open, at random and sometimes
 * when it isn't (ADR-0059): that shows what the code lets through and what it
 * does to the show, not when a real model would ask. Latencies and tokens
 * per character are assumptions (see ASSUMED), so read its costs as estimates.
 */
import { estimateCostUsd, estimateTtsCostUsd, type LiveEvent, PRESETS, seededRandom, type Viewer } from "@tik-live/shared";
import type { Chronicler } from "../../src/runtime/brain/chronicle";
import { Director, type StageNotifier } from "../../src/runtime/brain/director";
import type { HostActions, HostBrain } from "../../src/runtime/brain/host";
import { ViewerMemory } from "../../src/runtime/brain/memory";
import { PLAY_MUSIC_TOOL } from "../../src/runtime/brain/music-tool";
import { buildSystemPrompt, type TurnRequest } from "../../src/runtime/brain/prompt";
import { ANNOUNCED } from "../../src/runtime/brain/control-tags";
import { toUtterance, type Utterance } from "../../src/runtime/brain/sentences";
import { Triage } from "../../src/runtime/brain/triage";
import { PERKS, type PerkGives } from "../../src/runtime/perks";
import { GameMaster } from "../../src/runtime/games/master";
import { LoopRanking } from "../../src/runtime/games/ranking";
import { moderationPolicy, SafetyGate } from "../../src/runtime/safety/gate";
import { SpeechPipeline } from "../../src/runtime/voice/pipeline";

/** Events a minute, and how many people are watching. */
export const SCENES = {
  /** A small live: a few people, most of them just watching. */
  tiny: { chat: 1, gift: 0.05, like: 2, follow: 0.05, join: 0.5, viewers: 3 },
  calm: { chat: 4, gift: 0.3, like: 6, follow: 0.3, join: 2, viewers: 8 },
  medium: { chat: 15, gift: 2, like: 20, follow: 1, join: 5, viewers: 40 },
  full: { chat: 40, gift: 8, like: 60, follow: 3, join: 15, viewers: 200 },
} as const;
export type Scene = keyof typeof SCENES;

const ASSUMED = {
  /** The model: to its first word, then a sentence at a time. */
  firstWordMs: 1_300,
  sentenceMs: 350,
  /** The voice's first audio (ADR-0030), and how fast it talks. */
  voiceMs: 1_170,
  charsPerSecond: 15,
  moderationMs: 600,
  chroniclerMs: 3_000,
  /** Between two sentences on stage. */
  breathMs: 250,
  charsPerToken: 3.3,
  /** How often the host leaves a thought open when the brief lets it. */
  keepsThread: 0.35,
  /** How often the scripted host uses a control that's open, and asks for one whatever the brief says. */
  usesControl: 0.25,
  /** The same, when the brief tells it to start something (ADR-0070). */
  takesLead: 0.8,
  misusesControl: 0.05,
  model: "mistral-5-nano",
  voice: "voxtral-mini-tts-3-1",
} as const;

/** An answer to a message this old isn't a conversation anymore. */
const OLD_ANSWER_MS = 20_000;
/** A silence this long feels like nobody's home. */
const DEAD_AIR_MS = 10_000;
const SAFETY = { blocklist: [], strictness: "standard" as const, avoidTopics: [] };

const QUESTIONS = ["qual seu time", "você sonha?", "o que acha de pizza doce", "quantos anos você tem", "conta uma piada"];
const REMARKS = ["cheguei agora", "essa live é boa", "to comendo miojo", "bora galera animar", "que calor hoje", "A", "B", "42", "kkkk"];
/** Name, diamonds, and the share of gifts up to this one: mostly roses, now and then something big. */
type GiftMix = ReadonlyArray<[string, number, number]>;
const GIFTS: Record<"plain" | "ladder" | "roses", GiftMix> = {
  /** Only small ones: nobody buys a game pick, so the show has room for its own ideas. */
  roses: [["Rosa", 1, 0.8], ["Coração", 5, 1]],
  plain: [["Rosa", 1, 0.55], ["Coração", 5, 0.75], ["Rosquinha", 30, 0.9], ["Chapéu", 99, 0.985], ["Galáxia", 1_000, 1]],
  /** One of every step of the ladder (ADR-0054), the dear ones far more often than any real live sees: the worst case for piling up. */
  ladder: [
    ["Rosa", 1, 0.45], ["Coração", 5, 0.6], ["Rosa especial", 10, 0.7], ["Perfume", 20, 0.79], ["Rosquinha", 30, 0.85], ["Confete", 50, 0.9], ["Chapéu", 99, 0.94],
    ["Óculos", 199, 0.965], ["Corgi", 299, 0.98], ["Dinheiro", 500, 0.992], ["Galáxia", 1_000, 1],
  ],
};
/** The changes with a clock, and how the sim reads them off the stage. */
const TIMED = ["paint", "outfit", "voice", "mood", "nick", "party", "title"] as const satisfies ReadonlyArray<keyof PerkGives>;
const WORDS = "agora chat vamos brincar demais porque hoje a live promete muita risada com todo mundo junto aqui mandando mensagem boa sempre sorrindo pulando cantando olhando falando".split(" ");

export interface SimOptions {
  scene: Scene;
  seed?: number;
  minutes?: number;
  giftsFirst?: boolean;
  mix?: keyof typeof GIFTS;
  /** The robot plays its games the whole time (ADR-0053). */
  arcade?: boolean;
  /** The normal show with visits from the robot (ADR-0060). */
  mixed?: boolean;
  /**
   * The host's hand on its show (ADR-0059): "scripted" uses it at random,
   * "quiet" may and never does (the default), "off" is the creator turning it off.
   */
  controls?: "scripted" | "quiet" | "off";
  /** Sees every line as it airs, with the control it carried. */
  onLine?: (at: number, kind: string, text: string) => void;
  /** Sees every turn's brief as it's written. */
  onBrief?: (kind: string, brief: string) => void;
}

export interface SimResult {
  events: { fullPerHour: number; tastesPerHour: number; minutesBetween: number };
  /** Messages viewers sent, and the share the host answered out loud. */
  messages: number;
  answeredPct: number;
  /** The same, only for people who gave nothing in the ten minutes before, and only for those who did (ADR-0057). */
  answeredFreePct: number;
  answeredPatronPct: number;
  /** Age of a message when the line answering it starts, in seconds. */
  answerAge: { p50: number; p90: number };
  /** Share of answers to messages over 20 s old. */
  oldAnswersPct: number;
  gifts: number;
  thankedPct: number;
  thanksAge: { p50: number; p90: number };
  /** From the moment the host decided what to say to the moment a line of it airs: how stale its view of the room is. */
  lineAge: { p50: number; p90: number };
  /** Challenges, raffles and picks told to the room, and how many of those were already over. */
  announced: number;
  announcedLate: number;
  /** The silences between lines, in seconds, and how many an hour a viewer would notice (over DEAD_AIR_MS). */
  silence: { p50: number; p90: number; longPerHour: number };
  /** Minutes without a game, from the end of one (or the opening) to the start of the next. */
  gameWait: { p50: number; max: number };
  /** Share of the show the host is talking, and what it talks about. */
  talkingPct: number;
  talkPct: Record<string, number>;
  /**
   * The gift ladder (ADR-0054): steps unlocked an hour, the share of the time
   * bought of each change that was on stage by the end, the changes up at
   * once, and the share of the show with a giver's change on it.
   */
  rewards: { unlockedPerHour: number; deliveredPct: Record<string, number>; atOnce: { p50: number; p90: number }; onStagePct: number };
  /** What the host asked for and got, and what the code turned down (ADR-0059). */
  controls: Record<string, { used: number; refused: number }>;
  /** Lines that announced something and aired though it never happened. Must be 0. */
  brokenPromises: number;
  /** The robot's visits an hour, its share of the show, and the minigames' (ADR-0060). */
  robot: { visitsPerHour: number; sharePct: number; gamesPct: number };
  perHour: { turns: number; linesWritten: number; linesAired: number; tokensIn: number; tokensCached: number; tokensOut: number; costUsd: number; hostUsd: number; voiceUsd: number; moderationUsd: number; chroniclerUsd: number };
}

interface Turn {
  id: string;
  at: number;
  request: TurnRequest;
  /** Which sentence covers each event. */
  covers: Map<number, LiveEvent[]>;
  announces: boolean;
}

export async function simulate(options: SimOptions): Promise<SimResult> {
  const scene = SCENES[options.scene];
  const seed = options.seed ?? 1;
  const totalMs = (options.minutes ?? 120) * 60_000;
  // Apart, so the audience never depends on what the host does.
  const audience = seededRandom(seed);
  const hostRandom = seededRandom(seed + 1_000);
  const showRandom = seededRandom(seed + 2_000);
  const controlRandom = seededRandom(seed + 3_000);
  const pick = <T>(items: readonly T[], random: () => number): T => items[Math.floor(random() * items.length)] as T;

  const start = 1_800_000_000_000;
  let t = start;
  const now = () => t;
  let timers: Array<{ at: number; done: () => void }> = [];
  const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve) => {
      timers.push({ at: t + ms, done: resolve });
      signal?.addEventListener("abort", () => resolve(), { once: true });
    });
  const settle = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  };

  const cost = { host: 0, voice: 0, moderation: 0, chronicler: 0 };
  const tokens = { in: 0, cached: 0, out: 0 };
  const inTokens = (chars: number) => Math.round(chars / ASSUMED.charsPerToken);
  const meter = (who: "host" | "moderation" | "chronicler", chars: { fresh: number; read: number; write: number; out: number }) => {
    const usage = { inputTokens: inTokens(chars.fresh), cacheReadTokens: inTokens(chars.read), cacheWriteTokens: inTokens(chars.write), outputTokens: inTokens(chars.out) };
    cost[who] += estimateCostUsd(ASSUMED.model, usage);
    tokens.in += usage.inputTokens + usage.cacheWriteTokens;
    tokens.cached += usage.cacheReadTokens;
    tokens.out += usage.outputTokens;
  };

  const persona = { ...(PRESETS[0] as (typeof PRESETS)[number]).persona, autoShow: true, ...(options.arcade ? { arcade: true } : {}), ...(options.mixed ? { arcadeMixed: true } : {}), ...(options.controls === "off" ? { hostControls: false } : {}) };
  const prefix = buildSystemPrompt(persona, SAFETY).length + JSON.stringify(PLAY_MUSIC_TOOL).length;
  const policy = moderationPolicy(SAFETY).length;

  // ---- the stand-ins --------------------------------------------------------------

  const turns = new Map<string, Turn>();
  let turnId = "";
  let linesWritten = 0;
  let line = 0;
  const sentence = (chars: number) => {
    let text = `Fala ${++line}`;
    while (text.length < chars) text += ` ${pick(WORDS, hostRandom)}${hostRandom() < 0.3 ? line : ""}`;
    return `${text}.`;
  };
  /** What a line promised viewers, by the line; and what the stage then did. */
  const promised = new Map<string, string>();
  let brokenPromises = 0;
  /** Uses what's open now and then; now and then, something that isn't. */
  const writeControl = (request: TurnRequest, brief: string): string => {
    const open = [...(/^Yours now.*$/m.exec(brief)?.[0] ?? "").matchAll(/\[([a-z]+)/g)].map((match) => match[1] as string);
    const starts = [...brief.matchAll(/\[start: \d\]/g)].map((match) => match[0]);
    if (starts.length) return controlRandom() < 0.5 ? pick(starts, controlRandom) : "";
    const roll = controlRandom();
    const uses = /^Yours now, use one/m.test(brief) ? ASSUMED.takesLead : ASSUMED.usesControl;
    if (roll >= uses + ASSUMED.misusesControl) return "";
    const name = roll < ASSUMED.misusesControl ? pick(["vote", "game", "challenge", "show", "stay", "next", "later", ...(options.mixed ? ["robot", "back"] : [])], controlRandom) : open.length ? pick(open, controlRandom) : "";
    const seen = /<(?:chat|question) id="(e\d+)"/.exec(request.context.room)?.[1] ?? "e1";
    const tags: Record<string, string> = {
      vote: "[vote: Pizza ou hambúrguer? | Pizza | Hambúrguer]",
      game: "[game]",
      challenge: controlRandom() < 0.5 ? "[challenge: likes]" : "[challenge: chat GOL]",
      show: `[show: ${seen}]`,
      stay: "[stay]",
      next: "[next]",
      later: "[later: cobrar a história do miojo]",
      robot: "[robot]",
      back: "[back]",
    };
    return tags[name] ?? "";
  };
  /** Conversations already in the prompt cache, newest last. */
  let cached: string[] = [];
  const host: HostBrain = {
    name: "sim",
    reconfigure: () => {},
    async *generate(request: TurnRequest, signal: AbortSignal, actions: HostActions = {}): AsyncGenerator<Utterance> {
      const { context } = request;
      options.onBrief?.(request.kind, context.brief);
      const chat = request.items.filter((item) => item.event.kind === "chat" || item.event.kind === "question");
      const support = request.items.filter((item) => !chat.includes(item));
      const count = sentences(context.brief);
      // A line for each of several people is a short one: about five and a half letters a word.
      const short = Number(/under (\d+) words each/.exec(context.brief)?.[1] ?? Infinity) * 5.5;
      // The thank-yous share the first sentence, then each message gets the next one (the last takes whoever is left).
      const covers = new Map<number, LiveEvent[]>();
      const cover = (index: number, events: LiveEvent[]) => covers.set(Math.min(index, count - 1), [...(covers.get(Math.min(index, count - 1)) ?? []), ...events]);
      for (const item of support) cover(0, item.events);
      chat.forEach((item, i) => cover(i + (support.length ? 1 : 0), item.events));
      turns.set(turnId, { id: turnId, at: t, request, covers, announces: /^(Like challenge|Comment rush|Free raffle), on screen now/.test(request.note ?? "") });

      const conversation = context.head + context.history.map((turn) => turn.room + turn.brief + turn.reply).join("") + context.room;
      const hit = cached.reduce((most, text) => (conversation.startsWith(text) ? Math.max(most, text.length) : most), 0);
      cached = [...cached.slice(-4), conversation];
      let written = 0;
      try {
        await sleep(ASSUMED.firstWordMs, signal);
        for (let i = 0; i < count; i++) {
          await sleep(ASSUMED.sentenceMs, signal);
          if (signal.aborted) return;
          const last = i === count - 1;
          const tag = last && options.controls === "scripted" ? writeControl(request, context.brief) : "";
          const text = sentence(Math.min(i ? 60 : 45, short));
          linesWritten += 1;
          written += text.length + 8 + tag.length;
          const line = toUtterance(`${text} ${tag}`) as Utterance;
          if (line.control && ANNOUNCED.has(line.control.name) && !support.some((item) => item.event.kind === "gift")) promised.set(line.text, line.control.name);
          yield line;
        }
        // On versions of the host without [more], nothing reads this.
        const more = (actions as { keepThread?: () => void }).keepThread;
        if (/\[more\]/.test(context.brief) && hostRandom() < ASSUMED.keepsThread) more?.();
      } finally {
        meter("host", { fresh: context.brief.length, read: prefix + hit, write: conversation.length - hit, out: written });
      }
    },
  };
  const chronicler: Chronicler = {
    async update(previous, exchanges) {
      const read = previous.length + exchanges.reduce((sum, turn) => sum + turn.room.length + turn.brief.length + turn.reply.length, 0);
      meter("chronicler", { fresh: read + 3_000, read: 0, write: 0, out: 1_300 });
      await sleep(ASSUMED.chroniclerMs);
      return { summary: `${"O que rolou na live até agora, em poucas linhas. ".repeat(20)}${exchanges.length}`, notes: [], ideas: [`uma piada que ficou no ar, número ${t % 9_973}`] };
    },
  };
  const gate = new SafetyGate({
    blocklist: [],
    moderator: {
      model: ASSUMED.model,
      async review(text: string, context?: string) {
        meter("moderation", { fresh: text.length + (context?.length ?? 0), read: policy, write: 0, out: 40 });
        await sleep(ASSUMED.moderationMs);
        return { safe: true };
      },
    } as unknown as NonNullable<ConstructorParameters<typeof SafetyGate>[0]["moderator"]>,
  });

  // ---- what airs ------------------------------------------------------------------

  const messageAt = new Map<LiveEvent, number>();
  const byPatron = new Set<LiveEvent>();
  const gaveAt = new Map<string, number>();
  const giftAt = new Map<LiveEvent, number>();
  const answered = new Map<LiveEvent, number>();
  const thanked = new Map<LiveEvent, number>();
  const lineAges: number[] = [];
  const airtime: Record<string, number> = {};
  const silences: number[] = [];
  let quietSince: number | null = null;
  const announced = new Set<string>();
  let announcedLate = 0;
  let challengeUp = false;
  const spoken = new Map<string, number>();
  /** Which sentence of its turn a line is: lines can be dropped, so counting what aired isn't enough. */
  const indexOf = new Map<string, number>();

  const events = { full: 0, taste: 0, waits: [] as number[] };
  let roomPhase = "";
  let fillSince = 0;
  let unlocked = 0;
  const bought: Record<string, number> = {};
  const shown: Record<string, number> = {};
  let up: Array<{ key: string; until: number }> = [];
  const atOnce: number[] = [];
  const stage: StageNotifier = {
    perk: (_name, label) => {
      unlocked += 1;
      const gives = PERKS.find((perk) => perk.label === label)?.gives ?? {};
      for (const key of TIMED) if (gives[key]) bought[key] = (bought[key] ?? 0) + gives[key];
    },
    powers: (powers) => {
      up = TIMED.flatMap((key) => {
        const held = powers?.[key];
        return held ? [{ key, until: t + held.leftMs }] : [];
      });
    },
    room: (room) => {
      const phase = room?.phase ?? "";
      if (phase === "land" && roomPhase !== "land") {
        events[room?.taste ? "taste" : "full"] += 1;
        events.waits.push(t - fillSince);
      }
      if (phase === "fill" && roomPhase !== "fill") fillSince = t;
      roomPhase = phase;
    },
    alert: () => {},
    segment: () => {},
    stats: () => {},
    challenge: (challenge) => (challengeUp = challenge !== null && challenge.result === null),
    vote: () => {},
    hook: () => {},
  };
  const speech = new SpeechPipeline(
    {
      name: "sim",
      async synthesize(text: string, _emotion: unknown, signal?: AbortSignal) {
        await sleep(ASSUMED.voiceMs, signal);
        cost.voice += estimateTtsCostUsd(ASSUMED.voice, Buffer.byteLength(text));
        return { mime: "audio/mpeg", data: Buffer.alloc(0), durationMs: Math.max(1_200, (text.length / ASSUMED.charsPerSecond) * 1_000) };
      },
    } as unknown as ConstructorParameters<typeof SpeechPipeline>[0],
    gate,
    {
      async play(cue, signal) {
        const turn = cue.meta && turns.get(cue.meta.turnId);
        if (turn && cue.meta) {
          const index = indexOf.get(cue.text) ?? 0;
          for (const event of turn.covers.get(index) ?? []) {
            const into = event.kind === "gift" ? thanked : answered;
            if ((messageAt.has(event) || giftAt.has(event)) && !into.has(event)) into.set(event, t - event.at);
          }
          lineAges.push(t - turn.at);
          airtime[cue.meta.turnKind] = (airtime[cue.meta.turnKind] ?? 0) + cue.durationMs;
          if (turn.announces && !announced.has(turn.id)) {
            announced.add(turn.id);
            if (!challengeUp) announcedLate += 1;
          }
        }
        if (quietSince !== null) silences.push(t - quietSince);
        options.onLine?.(t - start, cue.meta?.turnKind ?? "", cue.text);
        // Announced on air: the stage must have it already.
        const promise = promised.get(cue.text);
        if (promise === "vote" && !director.voteStatus()?.title) brokenPromises += 1;
        if (promise === "challenge" && !challengeUp && !director.challengeRunning()) brokenPromises += 1;
        if (promise === "robot" && director.robotInSec() === null && !director.arcadeStatus()) brokenPromises += 1;
        if (promise === "game" && games.source() !== "host") brokenPromises += 1;
        await sleep(cue.durationMs + ASSUMED.breathMs, signal);
        quietSince = t;
      },
      interrupt: () => {},
    },
    { onSpoken: (cue) => director.noteSpoken(cue.text, cue.meta) },
    now,
  );
  const enqueue = speech.enqueue.bind(speech);
  speech.enqueue = (utterance, extra) => {
    const id = extra?.meta?.turnId ?? "";
    indexOf.set(utterance.text, spoken.get(id) ?? 0);
    spoken.set(id, (spoken.get(id) ?? 0) + 1);
    return enqueue(utterance, extra);
  };

  // ---- the show -------------------------------------------------------------------

  const memory = new ViewerMemory({ now });
  const triage = new Triage({ blocklist: [], hostName: persona.name, memory, now });
  // What games put on stage doesn't matter here.
  const gameStage = new Proxy({}, { get: () => () => undefined }) as ConstructorParameters<typeof GameMaster>[0]["stage"];
  const ranking = new LoopRanking({ stage: gameStage, sounds: () => false, now });
  const games = new GameMaster({
    writer: null,
    gate,
    stage: gameStage,
    blocklist: () => [],
    language: () => "pt-BR",
    sounds: () => false,
    ranking,
    streamDelayMs: 5_000,
    now,
    random: showRandom,
  });
  const settings = {
    persona,
    host,
    triage,
    memory,
    speech,
    stage,
    chronicler,
    games,
    ranking,
    deadAirMs: 4_000,
    streamDelayMs: 5_000,
    showSeed: seed,
    random: showRandom,
    now,
    actions: { playMusic: () => {} },
    giftsFirst: () => options.giftsFirst ?? true,
    reviewMessage: (text: string) => gate.checkViewerMessage(text),
    hooks: { onTurn: (turn: { id: string }) => (turnId = turn.id) },
  };
  const director: Director = new Director(settings);
  director.handleEvent({ kind: "viewers", at: t, count: scene.viewers });
  director.resetSession();

  const viewer = (): Viewer => {
    const id = Math.floor(audience() * scene.viewers * 1.5);
    return { id: `v${id}`, handle: `user${id}`, nickname: `Pessoa${id}` };
  };
  const STEP_MS = 100;
  const happens = (perMinute: number) => audience() < (perMinute * STEP_MS) / 60_000;
  let likes = 0;
  let visits = 0;
  let robotMs = 0;
  let gamesMs = 0;
  let playing = false;
  const gameWaits: number[] = [];
  let noGameSince: number | null = start;
  while (t - start < totalMs) {
    t += STEP_MS;
    const due = timers.filter((timer) => timer.at <= t).sort((a, b) => a.at - b.at);
    if (due.length) {
      timers = timers.filter((timer) => timer.at > t);
      for (const timer of due) timer.done();
      await settle();
    }
    const robot = director.arcadeStatus() !== null;
    if (robot && !playing) visits += 1;
    playing = robot;
    if (robot) robotMs += STEP_MS;
    else if (games.isActive()) gamesMs += STEP_MS;
    if (games.isActive() || robot) {
      if (noGameSince !== null) gameWaits.push(t - noGameSince);
      noGameSince = null;
    } else noGameSince ??= t;
    const on = up.filter((change) => change.until > t);
    for (const { key } of on) shown[key] = (shown[key] ?? 0) + STEP_MS;
    atOnce.push(on.length);
    if (happens(scene.chat)) {
      const text = audience() < 0.4 ? `${pick(QUESTIONS, audience)} ${Math.floor(audience() * 10_000)}` : pick(REMARKS, audience);
      const event: LiveEvent = { kind: "chat", at: t, viewer: viewer(), text };
      messageAt.set(event, t);
      if (t - (gaveAt.get(event.viewer.id) ?? -Infinity) < 600_000) byPatron.add(event);
      director.handleEvent(event);
    }
    if (happens(scene.gift)) {
      const roll = audience();
      const [giftName, diamonds] = GIFTS[options.mix ?? "plain"].find(([, , upTo]) => roll < upTo) as GiftMix[number];
      const event: LiveEvent = { kind: "gift", at: t, viewer: viewer(), giftName, count: 1, diamonds };
      giftAt.set(event, t);
      gaveAt.set(event.viewer.id, t);
      director.handleEvent(event);
    }
    if (happens(scene.like)) director.handleEvent({ kind: "like", at: t, viewer: viewer(), count: 8, total: (likes += 8) });
    if (happens(scene.follow)) director.handleEvent({ kind: "follow", at: t, viewer: viewer() });
    if (happens(scene.join)) director.handleEvent({ kind: "join", at: t, viewer: viewer() });
    if ((t - start) % 200 === 0) {
      void director.tick();
      await settle();
    }
  }
  const controls = director.controlUsage();
  director.stop();

  const hours = totalMs / 3_600_000;
  const ages = [...answered.values()];
  const talked = Object.values(airtime).reduce((sum, ms) => sum + ms, 0);
  const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1_000) / 10 : 0);
  const seconds = (values: number[]) => ({ p50: quantile(values, 0.5), p90: quantile(values, 0.9) });
  const perHour = (value: number) => Math.round(value / hours);
  const usd = (value: number) => Math.round((value / hours) * 1_000) / 1_000;
  return {
    messages: messageAt.size,
    answeredPct: pct(answered.size, messageAt.size),
    answeredFreePct: pct([...answered.keys()].filter((event) => !byPatron.has(event)).length, messageAt.size - [...messageAt.keys()].filter((event) => byPatron.has(event)).length),
    answeredPatronPct: pct([...answered.keys()].filter((event) => byPatron.has(event)).length, [...messageAt.keys()].filter((event) => byPatron.has(event)).length),
    answerAge: seconds(ages),
    oldAnswersPct: pct(ages.filter((age) => age > OLD_ANSWER_MS).length, ages.length),
    gifts: giftAt.size,
    thankedPct: pct(thanked.size, giftAt.size),
    thanksAge: seconds([...thanked.values()]),
    lineAge: seconds(lineAges),
    announced: announced.size,
    announcedLate,
    silence: { ...seconds(silences), longPerHour: perHour(silences.filter((ms) => ms > DEAD_AIR_MS).length) },
    gameWait: { p50: quantile(gameWaits.map((ms) => ms / 60), 0.5), max: quantile(gameWaits.map((ms) => ms / 60), 1) },
    talkingPct: pct(talked, totalMs),
    talkPct: Object.fromEntries(Object.entries(airtime).sort(([, a], [, b]) => b - a).map(([kind, ms]) => [kind, pct(ms, talked)])),
    /** What the room unlocked (ADR-0058), and the minutes between an event and the next. */
    events: { fullPerHour: perHour(events.full), tastesPerHour: perHour(events.taste), minutesBetween: quantile(events.waits.map((ms) => ms / 60), 0.5) },
    rewards: {
      unlockedPerHour: perHour(unlocked),
      deliveredPct: Object.fromEntries(Object.entries(bought).map(([key, ms]) => [key, pct(shown[key] ?? 0, ms)])),
      atOnce: { p50: quantile(atOnce.map((n) => n * 1_000), 0.5), p90: quantile(atOnce.map((n) => n * 1_000), 0.9) },
      onStagePct: pct(atOnce.filter(Boolean).length, atOnce.length),
    },
    controls,
    brokenPromises,
    robot: { visitsPerHour: Math.round((visits / hours) * 10) / 10, sharePct: pct(robotMs, totalMs), gamesPct: pct(gamesMs, totalMs) },
    perHour: {
      turns: perHour(turns.size),
      linesWritten: perHour(linesWritten),
      linesAired: perHour(lineAges.length),
      tokensIn: perHour(tokens.in),
      tokensCached: perHour(tokens.cached),
      tokensOut: perHour(tokens.out),
      costUsd: usd(cost.host + cost.voice + cost.moderation + cost.chronicler),
      hostUsd: usd(cost.host),
      voiceUsd: usd(cost.voice),
      moderationUsd: usd(cost.moderation),
      chroniclerUsd: usd(cost.chronicler),
    },
  };
}

/** How many sentences the brief asks for, at most. */
function sentences(brief: string): number {
  const most = /Length: (?:1 to (\d+)|1 or (\d+)|(\d+)) short sentence/.exec(brief);
  return Number(most?.[1] ?? most?.[2] ?? most?.[3] ?? 3);
}

function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round((sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] as number) / 100) / 10;
}

if (import.meta.main) {
  const arg = (name: string, fallback: string) => {
    const at = process.argv.indexOf(`--${name}`);
    return at > 0 ? (process.argv[at + 1] ?? fallback) : fallback;
  };
  const minutes = Number(arg("minutes", "120"));
  for (const scene of arg("scene", "calm,medium,full").split(",") as Scene[]) {
    for (const gifts of arg("gifts", "first").split(",")) {
      for (const [seed, arcade] of arg("seeds", "1,2").split(",").flatMap((n) => arg("arcade", "off").split(",").map((mode) => [Number(n), mode] as const))) {
        const result = await simulate({ scene, seed, minutes, arcade: arcade === "on", mixed: arcade === "mixed", giftsFirst: gifts === "first", mix: arg("mix", "plain") as keyof typeof GIFTS, controls: arg("controls", "quiet") as NonNullable<SimOptions["controls"]>, ...(process.argv.includes("--briefs") ? { onBrief: (kind, brief) => console.log(`--- ${kind}\n${brief}`) } : {}) });
        if (process.argv.includes("--json")) {
          console.log(JSON.stringify({ scene, floor: gifts, seed, arcade, minutes, ...result }));
          continue;
        }
        const { perHour } = result;
        console.log(`\n${scene}, gifts ${gifts}, seed ${seed}, ${minutes} min${arcade === "off" ? "" : arcade === "on" ? ", the robot playing" : ", with visits from the robot"}`);
        console.log(`  answered ${result.answeredPct}% of ${result.messages} messages (${result.answeredFreePct}% of those from people who gave nothing lately, ${result.answeredPatronPct}% from those who did), ${result.answerAge.p50} s old (p90 ${result.answerAge.p90} s), ${result.oldAnswersPct}% over 20 s`);
        console.log(`  thanked ${result.thankedPct}% of ${result.gifts} gifts after ${result.thanksAge.p50} s (p90 ${result.thanksAge.p90} s)`);
        console.log(`  lines air ${result.lineAge.p50} s after they were decided (p90 ${result.lineAge.p90} s); ${result.announcedLate} of ${result.announced} announcements were already over`);
        console.log(`  talking ${result.talkingPct}% of the time: ${Object.entries(result.talkPct).map(([kind, share]) => `${kind} ${share}%`).join(", ")}`);
        console.log(`  silent ${result.silence.p50} s between lines (p90 ${result.silence.p90} s), over ${DEAD_AIR_MS / 1_000} s ${result.silence.longPerHour} times an hour`);
        console.log(`  without a game for ${result.gameWait.p50} min at a time (longest ${result.gameWait.max} min)`);
        console.log(`  the room unlocked ${result.events.fullPerHour} events and ${result.events.tastesPerHour} tastes an hour, ${result.events.minutesBetween} min after the last (median)`);
        if (arcade !== "off") console.log(`  the robot: ${result.robot.visitsPerHour} visits an hour, ${result.robot.sharePct}% of the show; minigames ${result.robot.gamesPct}%`);
        const { rewards } = result;
        console.log(`  rewards: ${rewards.unlockedPerHour} an hour, a change on stage ${rewards.onStagePct}% of the time, ${rewards.atOnce.p50} at once (p90 ${rewards.atOnce.p90}); of the time bought, shown: ${Object.entries(rewards.deliveredPct).map(([key, share]) => `${key} ${share}%`).join(", ")}`);
        const used = Object.entries(result.controls);
        if (used.length) console.log(`  the host's own calls: ${used.map(([name, n]) => `${name} ${n.used} (${n.refused} refused)`).join(", ")}; ${result.brokenPromises} announced for nothing`);
        console.log(`  an hour: ${perHour.turns} turns, ${perHour.linesAired} of ${perHour.linesWritten} lines aired, US$ ${perHour.costUsd} (host ${perHour.hostUsd}, voice ${perHour.voiceUsd}, moderation ${perHour.moderationUsd}, chronicler ${perHour.chroniclerUsd}), tokens ${perHour.tokensIn} in, ${perHour.tokensCached} cached, ${perHour.tokensOut} out`);
      }
    }
  }
  process.exit(0);
}
