import { createEngine, startDemo, type StageEngine } from "@tik-live/engine";
import { ROOM_EVENT_INFO, ROOM_EVENTS, type RoomEvent, type RoomView, ARCADE_HZ, ARCADE_KINDS, GIFT_LADDER, giftHit, hitArcade, newArcade, stepArcade, type ArcadeKind, type ArcadeState, EFFECTS, EMOTIONS, type GiftPowers, MOODS, OUTFITS, PAINTS, SOUNDS, VOICES, type Challenge, type Effect, type Emotion, type GameScene, type Look, type PerksCard, type Sound, type StageServerPayload, type Ticker } from "@tik-live/shared";
import "../stage/stage.css";
import { HUD, SCENES, tick, room } from "./samples";

/**
 * Dev and test harness for the engine (not part of the production build).
 * `?clock=manual` renders deterministic frames for screenshot tests through
 * `window.__lab`; `?demo` plays the scripted show. Also:
 * `?scene=trivia|trivia-reveal|poll|...` (see samples.ts), `?fx=confetti`,
 * `?gift=galaxy`, `?emotion=shy`, `?music=/some.mp3` (a file to play as the DJ), `?caption=0` (no
 * sample caption with scenes), `?hud` (up next and the kings), `?support`
 * (the "apoie a live" card), `?goals` (the stream's goals), `?hook` (the call
 * to people scrolling past), `?perks` (the gift showcase), `?ticker` (the
 * always-on support ticker), `?boss` (the "dono
 * da live"), `?natal` (dressed up for Christmas), `?pick` (one viewer's choice), `?challenge=likes|chat|raffle|
 * likes-won|likes-lost|raffle-won` (a challenge or the raffle), `?bare` (no
 * control panel). `?robot=lava` (or `?robot` for all of them in turn): the
 * robot plays (ADR-0053), with gifts thrown at it now and then.
 */
const params = new URLSearchParams(location.search);
const manual = params.get("clock") === "manual";
const canvas = document.getElementById("stage") as HTMLCanvasElement;
const engine: StageEngine = createEngine(canvas, {
  mode: params.has("demo") ? "demo" : "program",
  manualClock: manual,
  seed: 7,
  quality: "high",
  muted: !params.has("sound"),
});

/** Gift presets by tier (diamonds as TikTok counts them), some with a flavor. */
const GIFTS: Record<string, { giftName: string; diamonds: number }> = {
  rose: { giftName: "Rose", diamonds: 1 },
  doughnut: { giftName: "Doughnut", diamonds: 30 },
  "heart-me": { giftName: "Heart Me", diamonds: 50 },
  perfume: { giftName: "Perfume", diamonds: 200 },
  rocket: { giftName: "Rocket", diamonds: 500 },
  galaxy: { giftName: "Galaxy", diamonds: 1000 },
  lion: { giftName: "Lion", diamonds: 29_999 },
};

/** The gift ladder's menu (ADR-0054), as the server sends its three pages. */
const PERKS: readonly PerksCard[] = [
  { title: "SEU PRESENTE MUDA A LIVE", every: "Primeiro presente já fura a fila", rows: [{ diamonds: 1, text: "vira figurinha" }, { diamonds: 5, text: "fura a fila" }, { diamonds: 10, text: "pinta o paredão" }, { diamonds: 20, text: "veste a IA" }, { diamonds: 30, text: "escolhe o jogo" }] },
  { title: "SUBINDO A ESCADA", every: "Teus presentes somam por 5 min", rows: [{ diamonds: 50, text: "muda a voz" }, { diamonds: 99, text: "ganha um hino" }, { diamonds: 149, text: "vira ídolo da IA" }, { diamonds: 199, text: "batiza a IA" }, { diamonds: 299, text: "manda no humor" }] },
  { title: "NÍVEL LENDÁRIO", every: "Seu nome manda na live", rows: [{ diamonds: 399, text: "abre o baile" }, { diamonds: 500, text: "a live é sua" }, { diamonds: 700, text: "vira lenda" }, { diamonds: 850, text: "manda em tudo" }, { diamonds: 1_000, text: "zera a live" }] },
];

/** What each step of the ladder puts on stage (ADR-0054), by its price: the gift, then what it changes. */
const by = "duda";
const minutes = (n: number) => n * 60_000;
const paint = { kind: "azul", by, leftMs: minutes(1.5) } as const;
const outfit = { kind: "cartola", by, leftMs: minutes(2) } as const;
const voice = { kind: "robô", by, leftMs: minutes(2) } as const;
const mood = { kind: "novela", by, leftMs: minutes(3) } as const;
const nick = { text: "Zé da Manga", by, leftMs: minutes(6) } as const;
const party = { by, leftMs: minutes(2) } as const;
const title = { by, leftMs: minutes(5) } as const;
const fan = { by, leftMs: minutes(3) } as const;
const LADDER: Record<string, { gift: string; diamonds: number; powers?: GiftPowers; king?: boolean }> = {
  "1": { gift: "Rose", diamonds: 1 },
  "5": { gift: "Finger Heart", diamonds: 5 },
  "10": { gift: "Rosa", diamonds: 10, powers: { paint, legends: [], hint: { by, words: [...PAINTS], leftMs: 25_000 } } },
  "20": { gift: "Perfume", diamonds: 20, powers: { outfit, legends: [], hint: { by, words: [...OUTFITS], leftMs: 25_000 } } },
  "30": { gift: "Doughnut", diamonds: 30 },
  "50": { gift: "Heart", diamonds: 50, powers: { voice, legends: [], hint: { by, words: [...VOICES], leftMs: 25_000 } } },
  "99": { gift: "Cap", diamonds: 99 },
  "149": { gift: "Perfume", diamonds: 149, king: true, powers: { fan, legends: [] } },
  "199": { gift: "Sunglasses", diamonds: 199, king: true, powers: { nick, legends: [] } },
  "299": { gift: "Corgi", diamonds: 299, king: true, powers: { mood, legends: [], hint: { by, words: [...MOODS], leftMs: 25_000 } } },
  "399": { gift: "Hearts", diamonds: 399, king: true, powers: { party, legends: [] } },
  "500": { gift: "Money Gun", diamonds: 500, king: true, powers: { title, legends: [] } },
  "700": { gift: "Swan", diamonds: 700, king: true, powers: { title, legends: [by] } },
  "850": { gift: "Train", diamonds: 850, king: true, powers: { paint, outfit, voice, mood, nick, party, title, legends: [by] } },
  "1000": { gift: "Galaxy", diamonds: 1_000, king: true, powers: { paint: { ...paint, kind: "roxo" }, outfit: { ...outfit, kind: "pirata" }, voice, mood, nick, fan, party, title, legends: [by, "caio"] } },
};

/** The always-on support ticker (ADR-0041), as a channel with gift powers sends it. */
const TICKER: Ticker = {
  title: "APOIE A LIVE",
  lines: [
    { way: "gift", text: "Presentes pagam as contas da IA" },
    { way: "like", text: "Toque na tela pra curtir" },
    { way: "gift", text: "Todo presente: seu nome na live" },
    { way: "follow", text: "Siga pra não perder a próxima" },
    { way: "gift", text: "fura-fila no chat", diamonds: 5 },
    { way: "share", text: "Compartilhe com um amigo" },
    { way: "gift", text: "escolhe o próximo jogo", diamonds: 30 },
    { way: "gift", text: "ganha um hino da IA", diamonds: 99 },
    { way: "gift", text: "batiza a IA", diamonds: 199 },
  ],
};

/** Sample challenges by name (ADR-0040): running, won and lost. */
const CHALLENGES: Record<string, Challenge> = {
  likes: { kind: "likes", title: "DESAFIO DAS CURTIDAS", detail: "toque na tela", value: 640, target: 1_000, remainingMs: 32_000, durationMs: 45_000, result: null, winner: null },
  "likes-won": { kind: "likes", title: "DESAFIO DAS CURTIDAS", detail: "toque na tela", value: 1_084, target: 1_000, remainingMs: 0, durationMs: 45_000, result: "won", winner: null },
  "likes-lost": { kind: "likes", title: "DESAFIO DAS CURTIDAS", detail: "toque na tela", value: 812, target: 1_000, remainingMs: 0, durationMs: 45_000, result: "lost", winner: null },
  chat: { kind: "chat", title: "CHUVA DE COMENTÁRIOS", detail: "digite BORA", value: 37, target: 80, remainingMs: 21_000, durationMs: 30_000, result: null, winner: null },
  raffle: { kind: "raffle", title: "SORTEIO RELÂMPAGO", detail: "digite EU", value: 23, target: 0, remainingMs: 18_000, durationMs: 25_000, result: null, winner: null },
  "raffle-won": { kind: "raffle", title: "SORTEIO RELÂMPAGO", detail: "digite EU", value: 41, target: 0, remainingMs: 0, durationMs: 25_000, result: "won", winner: "lu.desenha" },
};

const ready = () => ("ready" in engine ? (engine as unknown as { ready(): Promise<void> }).ready() : Promise.resolve());
let live: ReturnType<typeof setInterval> | null = null;
let likes = 1000;

/**
 * The robot's game with the lab as its server: it steps its own copy and
 * sends the state over when a gift lands, as the real one does.
 */
let robot: ArcadeState | null = null;
let robotFrom = 0;
function sendRobot(): void {
  engine.apply({ t: "arcade", state: robot ? structuredClone(robot) : null });
}
function stepRobot(t: number): void {
  if (!robot) return;
  if (robotFrom < 0) robotFrom = t - robot.tick / ARCADE_HZ;
  while (robot.tick < (t - robotFrom) * ARCADE_HZ) {
    stepArcade(robot);
    if (robot.tick % (5 * ARCADE_HZ) === 0) sendRobot();
  }
}

const lab = {
  engine,
  /** The robot plays this game (null: all of them in turn; false: it stops). */
  robot(kind: ArcadeKind | null | false, seed = 7, mode?: ArcadeState["mode"]) {
    robot = kind === false ? null : newArcade(seed, kind);
    for (let i = 1; robot && mode && robot.mode !== mode; i++) robot = newArcade(seed + i, kind || null);
    robotFrom = manual ? 0 : -1;
    sendRobot();
    if (robot && !manual) {
      const start = performance.now();
      const timer = setInterval(() => (robot ? stepRobot((performance.now() - start) / 1000) : clearInterval(timer)), 200);
    }
  },
  /** Throws a gift at the robot. */
  throwGift(diamonds = 1, by = "duda", count = 1) {
    if (robot && hitArcade(robot, giftHit(diamonds, count, by))) sendRobot();
  },
  /** Likes racing toward the robot's game: the room's, and whoever is closest to their own. */
  likes(value = 1_240, target = 1_500, tier = 3, each = { goal: 250, name: "mari.souza", value: 180, target: 250 }) {
    engine.apply({ t: "arcade_likes", race: { room: { value, target, level: 1, tier }, each } });
  },
  /** The room got to its goal. */
  hitLikes(likes = 1_500, tier: 0 | 1 | 2 | 3 | 4 = 3, by = "a sala") {
    if (robot && hitArcade(robot, { side: "hurt", tier, power: 1, by, likes })) sendRobot();
  },
  robotState: () => robot,
  emotions: EMOTIONS,
  effects: EFFECTS,
  scenes: Object.keys(SCENES),
  gifts: Object.keys(GIFTS),
  apply: (message: StageServerPayload) => engine.apply(message),
  look: (name: string, look: Look) => engine.setLook(name, look),
  emotion: (emotion: Emotion, hold = 30) => engine.setEmotion(emotion, hold),
  frame(t: number) {
    if (manual) stepRobot(t);
    engine.renderAt(t);
  },
  telemetry: () => engine.telemetry(),
  fontsReady: () => Promise.all(['400 64px "Anton"', '400 64px "Gasoek One"'].map((font) => document.fonts.load(font))).then(() => document.fonts.ready),
  /** Resolves when effects, game scenes and music have loaded. */
  ready,
  /** Shows a sample scene (null: back to the show). In live mode, it keeps changing. */
  scene(name: string | null) {
    if (live) clearInterval(live);
    live = null;
    const scene: GameScene | null = name ? (SCENES[name] ?? null) : null;
    engine.apply({ t: "game", scene });
    if (!scene || manual) return;
    let current = scene;
    let step = 0;
    live = setInterval(() => {
      const next = tick(current, ++step, Math.random);
      if (next) engine.apply({ t: "game", scene: (current = next) });
    }, 250);
  },
  fx: (fx: Effect, intensity = 1) => engine.apply({ t: "fx", fx, intensity }),
  gift(name: string, from = "duda") {
    const gift = GIFTS[name] ?? GIFTS.rose!;
    engine.apply({ t: "alert", kind: "gift", name: from, giftName: gift.giftName, count: 1, diamonds: gift.diamonds });
  },
  /** Plays a file as the DJ would (null: fades it out). */
  music: (url: string | null) =>
    engine.apply({ t: "dj", track: url ? { id: "lab", title: "Faixa de teste", artist: "Laboratório", credit: "Laboratório (local) · CC0 1.0", url, seconds: 180 } : null }),
  sfx: (sound: Sound) => engine.apply({ t: "sfx", sound }),
  /** Shows (or with false, hides) the up-next pill and the ranking card; "gifts" shows only the gift ranking. */
  hud(on: boolean | "gifts" = true) {
    engine.apply(on ? HUD.schedule : { t: "schedule", items: [] });
    engine.apply(on === true ? HUD.likes : { t: "leaders", board: "likes", windowMin: 15, rows: [] });
    engine.apply(on ? HUD.gifts : { t: "leaders", board: "gifts", windowMin: 60, rows: [] });
  },
  /** Shows (or with false, hides) the "how to support the show" card. */
  support: (on = true) => engine.apply(on ? HUD.support : { t: "support", card: null }),
  /** Shows (or with false, hides) what the room is unlocking. */
  goals(on = true) {
    engine.apply(on ? HUD.goals : { t: "goals", goals: [] });
    engine.apply({ t: "room", room: on ? room("fill") : null });
  },
  events: ROOM_EVENTS,
  /** The room's event at one of its phases; `more` changes what the sample says. */
  room: (phase: RoomView["phase"] | null = "fill", event: RoomEvent = "tomatada", more: Partial<RoomView> = {}) => engine.apply({ t: "room", room: phase && room(phase, event, more) }),
  /** Chat types the event's word. */
  toss: (event: RoomEvent = "tomatada", word = 0, n = 5, by = "duda") => engine.apply({ t: "throw", event, word, n, by }),
  /** Shows (or with false, takes down) the call to people scrolling past. */
  hook: (on = true) => engine.apply({ t: "hook", text: on ? "Comenta seu nome e ganha um apelido" : null }),
  /** A viewer's message, and a vote, both put up by the host (ADR-0059). */
  message: (text = "pizza doce é crime e eu posso provar", by = "leo.martins") => engine.apply({ t: "hook", text, by }),
  hostVote: (options = ["Pizza", "Hambúrguer", "Nenhum presta"]) => engine.apply({ t: "vote", vote: { title: "Pizza ou hambúrguer?", options, tally: options.map((_, i) => 14 - i * 5) } }),
  /** Shows (or with false, hides) a page of the gift ladder's menu. */
  perks: (on = true, page = 0) => engine.apply({ t: "perks", card: on ? (PERKS[page] ?? null) : null }),
  steps: Object.keys(LADDER),
  /** A gift of this step of the ladder and what it changes; `sticker` off skips straight to the change. */
  ladder(step: string, sticker = true) {
    const { gift, diamonds, powers, king } = LADDER[step] ?? LADDER["1"]!;
    if (sticker) engine.apply({ t: "alert", kind: "gift", name: by, giftName: gift, count: 1, diamonds, ...(diamonds === 1 ? { debut: true } : {}) });
    if (king) lab.boss(by, 600_000, diamonds + 1);
    engine.apply({ t: "powers", powers: powers ?? null });
  },
  /** What gifts are changing, or null for nothing. */
  powers: (powers: GiftPowers | null) => engine.apply({ t: "powers", powers }),
  /** The Christmas dress-up (ADR-0056), or the everyday look. */
  natal: (on = true) => engine.apply({ t: "festive", festive: on ? "natal" : null }),
  /** Someone who gifted before comes back. */
  back: (name = "caio", big = false) => engine.apply({ t: "alert", kind: "back", name, big }),
  /** Shows (or with false, hides) the always-on support ticker; `line` starts it on that line. */
  ticker(on = true, line = 0) {
    engine.apply({ t: "ticker", ticker: on ? { ...TICKER, lines: [...TICKER.lines.slice(line), ...TICKER.lines.slice(0, line)] } : null });
  },
  /** Crowns the king of the live (or with null, takes the crown off); `next` is who already passed them. */
  boss: (name: string | null = "mari.souza", leftMs = 600_000, beat = 121, next?: { name: string; inMs: number }) =>
    engine.apply({ t: "boss", boss: name ? { name, leftMs, beat, ...(next ? { next } : {}) } : null }),
  /** What the last gifter's gifts add up to, or null. */
  sum: (diamonds: number | null = 99, target = 149, prize = "vira ídolo da IA") => engine.apply({ t: "sum", sum: diamonds === null ? null : { name: by, diamonds, target, prize, leftMs: 200_000 } }),
  /** One viewer picks the next game (or with false, the card goes back to the rankings). */
  pick: (on = true) =>
    engine.apply({ t: "vote", vote: on ? { title: "Próximo jogo", options: ["Cabo de guerra", "Quiz", "Batata quente"], tally: [0, 0, 0], by: "mari.souza" } : null }),
  /** Shows a sample challenge by name (see CHALLENGES), or takes it down with null. */
  challenge: (name: string | null = "likes") => engine.apply({ t: "challenge", challenge: name ? (CHALLENGES[name] ?? null) : null }),
  /** The alerts for a new top gifter, a gift power and a raffle winner. */
  crown: (name = "caio") => engine.apply({ t: "alert", kind: "crown", name }),
  perkAlert: (name = "duda", perk = "Dono da live") => engine.apply({ t: "alert", kind: "perk", name, perk }),
  raffleWinner: (name = "lu.desenha") => engine.apply({ t: "alert", kind: "raffle", name }),
  /** A viewer reaching a new fan level. */
  levelUp: (name = "duda", level = 7) => engine.apply({ t: "alert", kind: "level", name, level }),
  /** The room gets there: the poster lands. */
  reachGoal() {
    engine.apply({
      t: "goals",
      goals: [
        { kind: "likes", value: 3_240, target: 5_000, level: 2 },
        { kind: "gifts", value: 12, target: 600, level: 2 },
      ],
    });
    lab.room("land");
  },
  caption(text: string) {
    engine.apply({ t: "speak", id: `lab-${Date.now()}`, text, emotion: "happy", audioUrl: null, durationMs: 2600 });
  },
  loseContext() {
    const gl = canvas.getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_lose_context");
    ext?.loseContext();
    return ext;
  },
};
(window as unknown as { __lab: typeof lab }).__lab = lab;

if (params.has("demo")) startDemo(engine);

const scene = params.get("scene");
if (scene) {
  engine.apply({ t: "segment", title: "Hora do jogo" });
  lab.scene(scene);
  if (params.get("caption") !== "0") void ready().then(() => lab.caption("Valendo! Quem acertar primeiro ganha pontos em dobro nesta rodada."));
}
const fx = params.get("fx");
if (fx && (EFFECTS as readonly string[]).includes(fx)) void ready().then(() => lab.fx(fx as Effect, Number(params.get("intensity")) || 1));
const gift = params.get("gift");
if (gift) lab.gift(gift);
const emotion = params.get("emotion");
if (emotion && (EMOTIONS as readonly string[]).includes(emotion)) lab.emotion(emotion as Emotion);
const music = params.get("music");
if (music) lab.music(music);
if (params.has("natal")) lab.natal();
if (params.has("hud")) lab.hud();
if (params.has("support")) lab.support();
if (params.has("goals")) lab.goals();
if (params.has("hook")) lab.hook();
if (params.has("perks")) lab.perks();
if (params.has("ticker")) lab.ticker(true, Number(params.get("ticker")) || 0);
if (params.has("boss")) lab.boss();
if (params.has("pick")) lab.pick();
const challenge = params.get("challenge");
if (challenge !== null) lab.challenge(challenge || "likes");

if (params.has("robot")) {
  const kind = params.get("robot") as ArcadeKind;
  engine.apply({ t: "segment", title: "O robô joga" });
  lab.robot(ARCADE_KINDS.includes(kind) ? kind : null, Number(params.get("seed")) || 7);
  const gifts: Array<[number, string]> = [[1, "duda"], [2, "bia"], [5, "lu.desenha"], [10, "caio"], [30, "mari.souza"], [99, "bia"], [199, "caio"], [1000, "rafa"]];
  if (!manual) setInterval(() => lab.throwGift(...(gifts[Math.floor(Math.random() * gifts.length)] as (typeof gifts)[number])), 6_000);
}

if (!manual && !params.has("bare")) panel();

/** Buttons for a human: every emotion, effect, gift tier, scene and sound. */
function panel(): void {
  const root = document.createElement("div");
  root.style.cssText =
    "position:fixed;left:8px;top:8px;bottom:8px;width:min(300px,40vw);overflow:auto;padding:8px;background:rgb(12 6 34/0.85);border:1px solid #3a2d6b;border-radius:10px;font:600 12px/1.2 system-ui;color:#f4f0ff;z-index:2";
  const group = (title: string, items: readonly string[], run: (item: string) => void) => {
    const heading = document.createElement("div");
    heading.textContent = title;
    heading.style.cssText = "margin:8px 0 4px;color:#a397d6";
    root.append(heading);
    for (const item of items) {
      const button = document.createElement("button");
      button.textContent = item;
      button.style.cssText = "margin:2px;padding:4px 6px;border-radius:6px;border:1px solid #4b3d85;background:#1e1247;color:inherit;font:inherit;cursor:pointer";
      button.addEventListener("click", () => run(item));
      root.append(button);
    }
  };
  group("Emoções", EMOTIONS, (e) => lab.emotion(e as Emotion, 4));
  group("Efeitos", EFFECTS, (e) => lab.fx(e as Effect));
  group("Presentes", Object.keys(GIFTS), (g) => lab.gift(g));
  group("Seguir, compartilhar, curtidas", ["follow", "share", "nível de fã", "likes +25"], (k) => {
    if (k === "follow" || k === "share") engine.apply({ t: "alert", kind: k, name: "lu.desenha" });
    else if (k === "nível de fã") lab.levelUp();
    else {
      likes += 25;
      engine.apply({ t: "stats", viewers: 120, likes });
    }
  });
  group("Jogos", ["(none)", ...Object.keys(SCENES)], (s) => lab.scene(s === "(none)" ? null : s));
  group("O robô joga", ["(parar)", "todos", ...ARCADE_KINDS], (k) => lab.robot(k === "(parar)" ? false : k === "todos" ? null : (k as ArcadeKind)));
  group("Presente no robô", GIFT_LADDER.map((step) => `${step.gift} ${step.price}`), (k) => lab.throwGift(Number(k.split(" ").pop())));
  group("Painéis", ["a seguir e curtidas", "apoie a live", "faixa de apoio", "metas", "chamada", "mensagem na tela", "votação do host", "esconder"], (k) => {
    if (k === "apoie a live") lab.support();
    else if (k === "faixa de apoio") lab.ticker();
    else if (k === "chamada") lab.hook();
    else if (k === "mensagem na tela") lab.message();
    else if (k === "votação do host") lab.hostVote();
    else if (k === "metas") lab.goals();
    else {
      if (k === "esconder") {
        lab.goals(false);
        lab.hook(false);
        lab.ticker(false);
      }
      lab.support(false);
      lab.hud(k !== "esconder");
    }
  });
  group("Poderes do presente", ["cardápio", "rei da live", "fim do reinado", "escolha de um", "novo topo", "poder desbloqueado", "esconder cardápio"], (k) => {
    if (k === "cardápio") lab.perks();
    else if (k === "esconder cardápio") lab.perks(false);
    else if (k === "rei da live") lab.boss();
    else if (k === "fim do reinado") lab.boss(null);
    else if (k === "escolha de um") lab.pick();
    else if (k === "novo topo") lab.crown();
    else lab.perkAlert();
  });
  let current: RoomEvent = "tomatada";
  group("Acontecimentos da galera", ROOM_EVENTS, (e) => {
    current = e as RoomEvent;
    lab.goals();
    lab.room("fill", current);
  });
  group("E a fase dele", ["enchendo", "liberou", "no ar", "digitar", "votação"], (k) => {
    if (k === "digitar") lab.toss(current, Math.floor(Math.random() * Math.max(1, ROOM_EVENT_INFO[current].words.length)), 4);
    else lab.room(k === "enchendo" ? "fill" : k === "liberou" ? "land" : k === "no ar" ? "on" : "vote", current);
  });
  group("Escada de presentes", [...Object.keys(LADDER), "voltou", "lenda voltou", "tirar tudo"], (k) => {
    if (k === "voltou") lab.back();
    else if (k === "lenda voltou") lab.back("rafa", true);
    else if (k === "tirar tudo") {
      lab.powers(null);
      lab.boss(null);
    } else lab.ladder(k);
  });
  group("Desafios e sorteio", [...Object.keys(CHALLENGES), "ganhador do sorteio", "tirar"], (k) => {
    if (k === "tirar") lab.challenge(null);
    else if (k === "ganhador do sorteio") lab.raffleWinner();
    else lab.challenge(k);
  });
  group("Votação", ["abrir votação", "fechar votação"], (k) =>
    lab.apply({ t: "vote", vote: k === "abrir votação" ? { title: "Jogo do quadro final", options: ["Quiz", "Charadas", "Dedo mais rápido"], tally: [4, 1, 9] } : null }),
  );
  group("Poderes e combo", ["+10 segundos", "dica", "pontos em dobro", "combo de presentes"], (k) => {
    if (k === "combo de presentes") {
      let n = 0;
      const timer = setInterval(() => {
        lab.gift(n % 3 ? "rose" : "doughnut", ["duda", "caio", "bia"][n % 3]);
        if (++n >= 10) clearInterval(timer);
      }, 400);
    } else lab.apply({ t: "boost", boost: k === "dica" ? "hint" : k === "pontos em dobro" ? "double" : "time", by: "duda" });
  });
  group("Sons", SOUNDS, (s) => lab.sfx(s as Sound));
  group("Voz", ["speak a line", "unmute"], (k) => {
    if (k === "unmute") {
      engine.audio.setMuted(false);
      void engine.audio.unlock();
    } else lab.caption("Chat, vocês estão prontos para a próxima rodada? Valendo!");
  });
  document.body.append(root);
  engine.apply({ t: "stats", viewers: 120, likes });
}
