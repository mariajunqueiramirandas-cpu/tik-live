import { capivara } from "./capivara";
import { garcom } from "./garcom";
import { goleiro } from "./goleiro";
import { lava } from "./lava";
import { draw } from "./math";
import { pinguim } from "./pinguim";
import { ARCADE_KINDS, seconds, type ArcadeEvent, type ArcadeGame, type ArcadeKind, type ArcadeState, type BotMode, type Hit, type Run } from "./types";

const GAMES = { garcom, pinguim, lava, capivara, goleiro } as unknown as Record<ArcadeKind, ArcadeGame<Record<string, unknown>>>;

/** The title card before a run, and the wreck after it. */
export const READY_TICKS = seconds(2.6);
export const OVER_TICKS = seconds(5);
/** A game stays up for a few runs and at least this long, then the next one comes; past the limit it goes after any run. */
const TURN_RUNS = 3;
const TURN_MIN = seconds(4 * 60);
const TURN_MAX = seconds(9 * 60);
/** Whoever hurt the run this recently is who ended it. */
export const BLAME_TICKS = seconds(7);
const TIRES = seconds(4 * 60);
const CLOSE_GAP = seconds(3);

/** `from`: where an earlier visit left off (ADR-0060), so its records stand and the next game is another one. */
export function newArcade(seed: number, only: ArcadeKind | null = null, from?: Pick<ArcadeState, "best" | "deck" | "kind">): ArcadeState {
  const s: ArcadeState = {
    tick: 0,
    r: seed >>> 0,
    kind: only ?? from?.kind ?? "garcom",
    phase: "ready",
    phaseAt: 0,
    mode: "normal",
    run: 1,
    turn: 1,
    turnAt: 0,
    startedAt: 0,
    score: 0,
    best: { ...from?.best },
    deck: [...(from?.deck ?? [])],
    only,
    scene: 0,
    panic: 0,
    blame: null,
    log: [],
    end: null,
    fight: { hurt: 0, help: 0 },
    g: {},
  };
  if (!only) nextGame(s);
  startRun(s);
  return s;
}

function random(s: ArcadeState): number {
  const [state, value] = draw(s.r);
  s.r = state;
  return value;
}

let events: ArcadeEvent[] = [];
let closeAt = new WeakMap<ArcadeState, number>();

/** One reused view of the state per step: the games run every frame on the stage. */
const run: Run = {
  s: undefined as unknown as ArcadeState,
  random: () => random(run.s),
  t: 0,
  addScore(points) {
    const { s } = run;
    const before = s.score;
    s.score = Math.max(0, s.score + points);
    if (s.score === before) return;
    events.push({ type: "score", score: s.score });
    const best = s.best[s.kind] ?? 0;
    if (best > 0 && before <= best && s.score > best) events.push({ type: "record", score: s.score });
  },
  close() {
    const at = closeAt.get(run.s) ?? -Infinity;
    if (run.s.tick - at < CLOSE_GAP && run.s.tick >= at) return;
    closeAt.set(run.s, run.s.tick);
    events.push({ type: "close" });
  },
  bump(x, y, big = false) {
    events.push({ type: "bump", x, y, big });
  },
};

function view(s: ArcadeState): Run {
  run.s = s;
  run.t = s.tick - s.startedAt;
  return run;
}

/** The next game off the deck; a new deck never starts with the one that just played. */
function nextGame(s: ArcadeState): void {
  if (s.only) s.kind = s.only;
  else {
    if (!s.deck.length) {
      const all = [...ARCADE_KINDS] as ArcadeKind[];
      for (let i = all.length - 1; i > 0; i--) {
        const j = Math.floor(random(s) * (i + 1));
        [all[i], all[j]] = [all[j] as ArcadeKind, all[i] as ArcadeKind];
      }
      if (all[0] === s.kind) all.push(all.shift() as ArcadeKind);
      s.deck = all;
    }
    s.kind = s.deck.shift() as ArcadeKind;
  }
  s.turn = 1;
  s.turnAt = s.tick;
}

/**
 * How it plays the next run. It's a mood, not a dice roll: a beating makes
 * it scared, a good run makes it cocky, and it never keeps one for long.
 */
function mood(s: ArcadeState): BotMode {
  const roll = random(s);
  const best = s.best[s.kind] ?? 0;
  const last = s.end;
  if (!last) return roll < 0.34 ? "safe" : roll < 0.67 ? "normal" : "wild";
  const well = best > 0 && last.score >= best * 0.7;
  const weights: Record<BotMode, number> = last.record ? { safe: 1, normal: 2, wild: 5 } : well ? { safe: 2, normal: 3, wild: 3 } : last.by ? { safe: 4, normal: 2, wild: 2 } : { safe: 3, normal: 3, wild: 2 };
  weights[s.mode] *= 0.25;
  let left = roll * (weights.safe + weights.normal + weights.wild);
  for (const mode of ["safe", "normal"] as const) {
    left -= weights[mode];
    if (left < 0) return mode;
  }
  return "wild";
}

function startRun(s: ArcadeState): void {
  s.mode = mood(s);
  s.scene = Math.floor(random(s) * 3);
  s.phase = "ready";
  s.phaseAt = s.tick;
  s.startedAt = s.tick + READY_TICKS;
  s.score = 0;
  s.panic = 0;
  s.blame = null;
  s.log = [];
  s.fight = { hurt: 0, help: 0 };
  s.g = GAMES[s.kind].setup(view(s));
}

/** One step of the arcade, 1/60 s. Changes `s` in place and returns what happened. */
export function stepArcade(s: ArcadeState): readonly ArcadeEvent[] {
  events = [];
  s.tick += 1;
  const game = GAMES[s.kind];
  if (s.phase === "ready") {
    if (s.tick >= s.startedAt) {
      s.phase = "play";
      s.phaseAt = s.tick;
      events.push({ type: "run", run: s.run, mode: s.mode, kind: s.kind });
    }
  } else if (s.phase === "play") {
    // Nobody plays forever: past a few minutes it tires, and a tired robot is a jumpy one.
    const tired = Math.min(0.9, Math.max(0, (s.tick - s.startedAt - TIRES) / seconds(8 * 60)));
    s.panic = Math.max(tired, s.panic - (s.mode === "safe" ? 1 / 200 : 1 / 260));
    if (game.step(view(s), s.g)) {
      const by = s.blame && s.tick - s.startedAt - s.blame.at <= BLAME_TICKS ? s.blame.by : null;
      const best = s.best[s.kind] ?? 0;
      const record = s.score > best;
      if (record) s.best[s.kind] = s.score;
      // The first run of a game sets the mark; it isn't a record beaten.
      s.end = { by, record: record && best > 0, score: s.score };
      s.phase = "over";
      s.phaseAt = s.tick;
      events.push({ type: "over", score: s.score, by, record: s.end.record });
    }
  } else if (s.tick - s.phaseAt >= OVER_TICKS) {
    const up = s.tick - s.turnAt;
    s.run += 1;
    s.turn += 1;
    if (!s.only && ((s.turn > TURN_RUNS && up >= TURN_MIN) || up >= TURN_MAX)) nextGame(s);
    startRun(s);
  }
  return events;
}

/** A viewer's gift, or the room's push. False between runs: there's nothing to hit. */
export function hitArcade(s: ArcadeState, hit: Hit): boolean {
  if (s.phase !== "play") return false;
  events = [];
  const view_ = view(s);
  if (hit.side === "hurt") {
    s.panic = Math.min(1, s.panic + 0.12 + 0.17 * hit.tier);
    s.blame = { by: hit.by, at: view_.t };
  }
  s.fight[hit.side] += (hit.tier + 1) * (hit.tier + 1) * hit.power;
  s.log = [...s.log, { at: s.tick, side: hit.side, tier: hit.tier, by: hit.by, ...(hit.likes ? { likes: hit.likes } : {}) }].slice(-6);
  GAMES[s.kind].hit(view_, s.g, hit);
  return true;
}
