import { z } from "zod";

/**
 * The arcade (ADR-0053): games the show's little robot plays by itself while
 * viewers help it or wreck it. Everything here is plain arithmetic on plain
 * data, so the server and the stage run the very same game from the same
 * state: no sines, no `Math.random`, no clocks.
 */
export const ARCADE_KINDS = ["garcom", "pinguim", "lava", "capivara", "goleiro"] as const;
export type ArcadeKind = (typeof ARCADE_KINDS)[number];

/** How the robot plays: scared (slow, hardly ever loses), clever, crazy (fast, greedy, dies a lot). */
export const BOT_MODES = ["safe", "normal", "wild"] as const;
export type BotMode = (typeof BOT_MODES)[number];
export const BOT_MODE_LABELS: Record<BotMode, string> = { safe: "Medroso", normal: "Esperto", wild: "Doido" };

/** Steps a second. */
export const ARCADE_HZ = 60;
export const seconds = (s: number): number => Math.round(s * ARCADE_HZ);

/** The world every game plays in: 1080 wide, y up from the ground, about this tall. */
export const FIELD_W = 1080;
export const FIELD_H = 580;

export type Side = "hurt" | "help";
/** A gift's tier, by its diamonds: the dearer, the more it changes. */
export const TIER_DIAMONDS = [1, 5, 30, 99, 199] as const;
export type Tier = 0 | 1 | 2 | 3 | 4;

/** Something a viewer (or the room) did to the run. */
export interface Hit {
  side: Side;
  tier: Tier;
  /** 1 at the bottom of a tier, growing with the gift: up to 1.5, and 2.5 past the last tier. */
  power: number;
  by: string;
  /** How many likes it took, when it wasn't a gift. */
  likes?: number;
}

export type ArcadePhase = "ready" | "play" | "over";

/** What happened in a step, for the sounds, the sparks and the host. */
export type ArcadeEvent =
  | { type: "run"; run: number; mode: BotMode; kind: ArcadeKind }
  | { type: "score"; score: number }
  | { type: "record"; score: number }
  | { type: "close" }
  | { type: "over"; score: number; by: string | null; record: boolean }
  | { type: "hit"; hit: Hit }
  | { type: "bump"; x: number; y: number; big: boolean };

export interface ArcadeState {
  tick: number;
  /** The random generator's state. */
  r: number;
  kind: ArcadeKind;
  phase: ArcadePhase;
  phaseAt: number;
  mode: BotMode;
  /** Runs so far, over every game; this one is number `run`. */
  run: number;
  /** Runs of the game being played, and when it came up. */
  turn: number;
  turnAt: number;
  startedAt: number;
  score: number;
  best: Partial<Record<ArcadeKind, number>>;
  /** Games still to come before the deck is shuffled again. */
  deck: ArcadeKind[];
  /** Only this game, when the owner picked one. */
  only: ArcadeKind | null;
  /** The run's look and quirk (0 to 2): the same game twice in a row never looks the same. */
  scene: number;
  /** 0 to 1: how rattled the robot is. It reacts later and aims worse; it wears off. */
  panic: number;
  /** The last viewer who hurt the run, and when: whose fault it is if it ends now. */
  blame: { by: string; at: number } | null;
  /** What the stage calls out: the last few hits. */
  log: Array<{ at: number; side: Side; tier: Tier; by: string; likes?: number }>;
  /** Who ended the last run, and whether it was a record. */
  end: { by: string | null; record: boolean; score: number } | null;
  /** Weight each side threw at this run. */
  fight: Record<Side, number>;
  /** The game's own state. */
  g: Record<string, unknown>;
}

/** What a game gets to work with each step. */
export interface Run {
  s: ArcadeState;
  /** 0 to 1, advancing the state's generator. */
  random(): number;
  /** Ticks since the run started. */
  t: number;
  addScore(points: number): void;
  /** A near miss: the host may gasp. */
  close(): void;
  bump(x: number, y: number, big?: boolean): void;
}

export interface ArcadeGame<G> {
  setup(run: Run): G;
  /** One step. True when the robot lost. */
  step(run: Run, g: G): boolean;
  /** A viewer's gift, or the room's push. */
  hit(run: Run, g: G, hit: Hit): void;
}

/** What each tier does, in the game's own terms: on the stage's menu and for the host. */
export interface ArcadeInfo {
  title: string;
  /** What the robot is trying to do, in a few words. */
  goal: string;
  /** What the score counts, one and many. */
  unit: [string, string];
  hurt: [string, string, string, string, string];
  help: [string, string, string, string, string];
  /** For the host, in English: how the game works and how it's lost. */
  about: string;
}

export const ARCADE_INFO: Record<ArcadeKind, ArcadeInfo> = {
  garcom: {
    title: "Não derruba a louça",
    goal: "Empilhar o máximo de louça na cabeça",
    unit: ["peça", "peças"],
    hurt: ["mosca na cara", "casca de banana", "gato no topo", "terremoto", "piano"],
    help: ["+1 peça", "cola na louça", "mão amiga", "bandejão", "garçom ninja"],
    about: "a robot waiter balances an ever-growing stack of dishes on its head; a new dish lands every few seconds, and it loses when the stack falls",
  },
  pinguim: {
    title: "Pinguins no gelo fino",
    goal: "Pegar peixe sem cair na água",
    unit: ["peixe", "peixes"],
    hurt: ["bola de neve", "foca no caminho", "orca", "nevasca", "iceberg"],
    help: ["+1 peixe", "conserta o gelo", "cardume", "congela tudo", "quebra-gelo"],
    about: "a line of penguins follows the robot over thin ice; every fish makes the line longer, the ice cracks and opens behind it, and it loses when it runs into water, a seal or its own line",
  },
  lava: {
    title: "O chão é lava",
    goal: "Subir antes que a lava pegue",
    unit: ["metro", "metros"],
    hurt: ["pedrada", "quebra o chão", "meteoro", "maré de lava", "vulcão"],
    help: ["+2 metros", "mola", "chuva", "mochila a jato", "foguete"],
    about: "the robot jumps from ledge to ledge while the lava rises; it loses when it falls in",
  },
  capivara: {
    title: "Capivara na Marginal",
    goal: "Atravessar sem ser atropelada",
    unit: ["faixa", "faixas"],
    hurt: ["motoboy", "carro", "ônibus", "comboio", "carreta sem freio"],
    help: ["+1 faixa", "sinal fechado", "capacete", "passarela", "feriado"],
    about: "the robot drives a capybara across an endless avenue; it loses when a vehicle hits it",
  },
  goleiro: {
    title: "Goleiro contra o chat",
    goal: "Defender tudo. Três gols e acabou",
    unit: ["defesa", "defesas"],
    hurt: ["chutinho", "no cantinho", "bomba", "bombardeio", "chuva de bola"],
    help: ["+1 defesa", "luvona", "zagueiro", "gol pequeno", "muralha"],
    about: "the robot is a goalkeeper; the gifts that hurt are shots with the sender's name on the ball, and three goals end the run",
  },
};

const side = z.enum(["hurt", "help"]);
/**
 * What goes to the stage. The game's own part (`g`) is only ever read back by
 * the same code that wrote it, from our own server, so it isn't spelled out.
 */
export const arcadeStateSchema: z.ZodType<ArcadeState> = z.object({
  tick: z.number().int().min(0),
  r: z.number().int().min(0),
  kind: z.enum(ARCADE_KINDS),
  phase: z.enum(["ready", "play", "over"]),
  phaseAt: z.number().int(),
  mode: z.enum(BOT_MODES),
  run: z.number().int().min(1),
  turn: z.number().int().min(1),
  turnAt: z.number().int(),
  startedAt: z.number().int(),
  score: z.number().int().min(0),
  best: z.partialRecord(z.enum(ARCADE_KINDS), z.number()),
  deck: z.array(z.enum(ARCADE_KINDS)),
  only: z.enum(ARCADE_KINDS).nullable(),
  scene: z.number().int().min(0),
  panic: z.number(),
  blame: z.object({ by: z.string().max(40), at: z.number() }).nullable(),
  log: z.array(z.object({ at: z.number(), side, tier: z.number().int().min(0).max(4), by: z.string().max(40), likes: z.number().int().optional() })).max(8),
  end: z.object({ by: z.string().max(40).nullable(), record: z.boolean(), score: z.number() }).nullable(),
  fight: z.object({ hurt: z.number(), help: z.number() }),
  g: z.record(z.string(), z.unknown()),
}) as unknown as z.ZodType<ArcadeState>;
