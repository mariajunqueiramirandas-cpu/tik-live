import type { GameScene, GameSceneKind } from "@tik-live/shared";
import { layoutCaption, type Measure } from "../text/layout";

/**
 * Pure game-scene logic (ADR-0023), unit-tested without a GPU: palettes,
 * transitions, the countdown, vote shares, text fitting and tile grids.
 */

export interface Palette {
  /** The LED rings and the lights. */
  primary: string;
  secondary: string;
  /** The paint on the wall. */
  background: string;
  /** The tape of the clock. */
  accent: string;
}

/** Every game repaints the paredão, so a glance at the wall says which one is on (ADR-0052). */
export const PALETTES: Record<GameSceneKind, Palette> = {
  trivia: { primary: "#FFDD00", secondary: "#6FD6FF", background: "#1C46E0", accent: "#FFDD00" },
  poll: { primary: "#6FD6FF", secondary: "#FFDD00", background: "#7A1FD6", accent: "#FF7DB2" },
  scramble: { primary: "#FFE98A", secondary: "#FF7A1A", background: "#0B8A4B", accent: "#FFDD00" },
  number: { primary: "#FFFFFF", secondary: "#FFDD00", background: "#F2780C", accent: "#FFFFFF" },
  truefalse: { primary: "#FFFFFF", secondary: "#FFDD00", background: "#CFC4A8", accent: "#FFFFFF" },
  math: { primary: "#FFC873", secondary: "#FF7A1A", background: "#A8281C", accent: "#FFC873" },
  riddle: { primary: "#FF9CC4", secondary: "#FFDD00", background: "#0E8F93", accent: "#FF9CC4" },
  fastest: { primary: "#FFB000", secondary: "#FF3B2F", background: "#20304A", accent: "#FFB000" },
  tug: { primary: "#FFFFFF", secondary: "#FFDD00", background: "#8F5A2A", accent: "#FFDD00" },
  potato: { primary: "#FF7A1A", secondary: "#FF3B2F", background: "#8C1610", accent: "#FF7A1A" },
  scoreboard: { primary: "#FFDD00", secondary: "#FF3D8A", background: "#1534B8", accent: "#FFDD00" },
  podium: { primary: "#FFDD00", secondary: "#FF3D8A", background: "#1D1A17", accent: "#FFDD00" },
};

export type RoundScene = Exclude<GameScene, { kind: "scoreboard" | "podium" }>;

export function isRound(scene: GameScene): scene is RoundScene {
  return scene.kind !== "scoreboard" && scene.kind !== "podium";
}

/** What a scene is "about": a new identity is a new round, not an update. */
export function sceneIdentity(scene: GameScene): string {
  switch (scene.kind) {
    case "trivia":
    case "poll":
      return `${scene.kind}|${scene.round}|${scene.question}`;
    case "scramble":
      return `scramble|${scene.round}|${scene.letters}`;
    case "number":
      return `number|${scene.round}|${scene.min}|${scene.max}`;
    case "truefalse":
      return `truefalse|${scene.round}|${scene.statement}`;
    case "math":
      return `math|${scene.round}|${scene.expression}`;
    case "riddle":
      return `riddle|${scene.round}|${scene.riddle}`;
    case "fastest":
      return `fastest|${scene.round}|${scene.word}`;
    case "tug":
      return `tug|${scene.round}|${scene.teams.map((team) => team.name).join("|")}`;
    case "potato":
      return `potato|${scene.round}`;
    case "scoreboard":
      return `scoreboard|${scene.title}`;
    case "podium":
      // One podium updates in place as each place is revealed.
      return `podium|${scene.title}`;
  }
}

export type SceneChange = "none" | "enter" | "update" | "swap" | "exit";

/**
 * How to get from one scene to the next: the server re-sends the whole
 * scene on every change, so the same round updates in place (bars move,
 * counts tick) and only a new round or game transitions.
 */
export function sceneChange(previous: GameScene | null, next: GameScene | null): SceneChange {
  if (!previous) return next ? "enter" : "none";
  if (!next) return "exit";
  return sceneIdentity(previous) === sceneIdentity(next) ? "update" : "swap";
}

/**
 * Everything on the board that isn't live: when this changes, the board
 * repaints its text; live values (counts, tallies, the range) change labels
 * and springs only.
 */
export function staticKey(scene: GameScene): string {
  // Power-ups change the header (×2) and a quiz's options (50/50).
  const boosts = isRound(scene) && scene.boosts?.length ? `|${scene.boosts.join(",")}|${scene.kind === "trivia" ? (scene.removed ?? []).join(",") : ""}` : "";
  return contentKey(scene) + boosts;
}

function contentKey(scene: GameScene): string {
  switch (scene.kind) {
    case "trivia":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.question, scene.options, scene.correct, scene.tally]);
    case "poll":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.question, scene.options]);
    case "scramble":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.letters, scene.hint, scene.word, scene.winner]);
    case "number":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.min, scene.max, scene.answer]);
    case "truefalse":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.statement, scene.correct, scene.tally]);
    case "math":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.expression, scene.answer, scene.winner]);
    case "riddle":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.riddle, scene.hint, scene.answer, scene.winner]);
    case "fastest":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.word, scene.winner, scene.winnerMs]);
    // The rope, the holder and the heat are live: labels and springs.
    case "tug":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.teams.map((t) => t.name), scene.winner]);
    case "potato":
      return JSON.stringify([scene.kind, scene.round, scene.rounds, scene.phase, scene.exploded]);
    case "scoreboard":
      return JSON.stringify([scene.kind, scene.title, scene.rows]);
    case "podium":
      return JSON.stringify([scene.kind, scene.title, scene.places, scene.suspense]);
  }
}

/**
 * The round's deadline on the local clock. `remainingMs` is relative to
 * receipt (no clock sync); re-sends within a third of a second of the
 * current deadline keep it, so network jitter doesn't twitch the timer.
 */
export function deadlineFor(previous: number | null, now: number, remainingMs: number): number {
  const next = now + remainingMs / 1000;
  return previous !== null && Math.abs(previous - next) < 0.35 ? previous : next;
}

/** 1 when the round just opened, 0 when time is up. */
export function timerFraction(now: number, deadline: number, durationMs: number): number {
  if (durationMs <= 0) return 0;
  return Math.max(0, Math.min(1, (deadline - now) / (durationMs / 1000)));
}

/** Whole seconds left, rounded up (shows 1 until it's really over). */
export function secondsLeft(now: number, deadline: number): number {
  return Math.max(0, Math.ceil(deadline - now - 1e-6));
}

/** Vote shares that add up to exactly 100 (largest remainder). All zero without votes. */
export function percentages(tally: readonly number[]): number[] {
  const total = tally.reduce((sum, n) => sum + n, 0);
  if (total <= 0) return tally.map(() => 0);
  const raw = tally.map((n) => (n / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((sum, n) => sum + n, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] = (out[i] as number) + 1;
    left -= 1;
  }
  return out;
}

/** Fractions 0..1 of the total (bar lengths). */
export function shares(tally: readonly number[]): number[] {
  const total = tally.reduce((sum, n) => sum + n, 0);
  return tally.map((n) => (total > 0 ? n / total : 0));
}

/** Index of the option with the most votes, or -1 with none (ties go to the first). */
export function leader(tally: readonly number[]): number {
  let best = -1;
  let most = 0;
  tally.forEach((n, i) => {
    if (n > most) {
      most = n;
      best = i;
    }
  });
  return best;
}

/** Where `value` sits on a min..max track, 0..1. */
export function trackPosition(value: number, min: number, max: number): number {
  if (max <= min) return 0.5;
  return Math.max(0, Math.min(1, (value - min) / (max - min)));
}

export interface TileGrid {
  perRow: number;
  rows: number;
  size: number;
  gap: number;
}

/** Letter tiles: one row up to 9, then balanced rows, as big as fits (up to `maxSize`). */
export function tileGrid(count: number, maxWidth: number, maxSize = 128, gap = 14): TileGrid {
  const n = Math.max(1, count);
  const rows = Math.ceil(n / 9);
  const perRow = Math.ceil(n / rows);
  const size = Math.min(maxSize, Math.floor((maxWidth - (perRow - 1) * gap) / perRow));
  return { perRow, rows, size, gap };
}

export interface FittedText {
  lines: string[];
  size: number;
  widths: number[];
}

/**
 * Wraps text into at most `maxLines` balanced lines, shrinking through
 * `sizes`; past the smallest size, ellipsizes the last line (and any single
 * word wider than the box). Never returns a line wider than `maxWidth`.
 */
export function fitText(text: string, maxWidth: number, maxLines: number, sizes: readonly number[], measure: (size: number) => Measure): FittedText {
  // The first size whose lines all fit (a long word alone on a line may not).
  let layout = layoutCaption(text, { maxWidth, maxLines, fontSizes: [sizes[0] ?? 16], measure });
  for (const size of sizes) {
    layout = layoutCaption(text, { maxWidth, maxLines, fontSizes: [size], measure });
    if (layout.lines <= maxLines && layout.lineWidths.every((w) => w <= maxWidth + 0.5)) break;
  }
  const m = measure(layout.fontSize);
  const lines: string[] = [];
  for (const word of layout.words) lines[word.line] = lines[word.line] === undefined ? word.text : `${lines[word.line]} ${word.text}`;
  const cut = lines.length > maxLines;
  lines.length = Math.min(lines.length, maxLines);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const last = i === lines.length - 1;
    if (m(line) > maxWidth || (cut && last)) lines[i] = ellipsize(line, maxWidth, m, cut && last);
  }
  return { lines, size: layout.fontSize, widths: lines.map((line) => m(line)) };
}

/** Trims `text` until it (plus "…") fits; `force` always adds the ellipsis. */
export function ellipsize(text: string, maxWidth: number, measure: Measure, force = false): string {
  if (!force && measure(text) <= maxWidth) return text;
  let s = text;
  while (s.length > 0 && measure(`${s.trimEnd()}…`) > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/** Overshooting ease-out for entrances (0..1, peaks a little over 1). */
export function easeOutBack(p: number): number {
  const x = Math.max(0, Math.min(1, p));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

/** "1,4 s" from milliseconds (pt-BR decimal comma), one decimal under a minute. */
export function formatSeconds(ms: number): string {
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1).replace(".", ",")} s` : `${Math.round(s)} s`;
}

/**
 * A count the pt-BR way: "1.234" (dot between thousands). By hand rather
 * than Intl so it's the same in every browser source and test runner.
 */
export function formatCount(n: number): string {
  const digits = String(Math.abs(Math.trunc(n)));
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ".";
    out += digits[i];
  }
  return n < 0 ? `-${out}` : out;
}

/** "1 resposta", "12 respostas", "1.234 votos". */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

/** Letters to type, the Portuguese way: "A ou B", "A, B, C ou D". */
export function letterList(letters: readonly string[]): string {
  if (letters.length <= 1) return letters.join("");
  return `${letters.slice(0, -1).join(", ")} ou ${letters[letters.length - 1]}`;
}

/** Seconds since `since` on the local clock, whole and never negative ("segurando há 7 s"). */
export function heldSeconds(now: number, since: number): number {
  return Math.max(0, Math.floor(now - since + 1e-6));
}

/** Where a value from -1 to 1 (the tug-of-war rope) sits on a 0..1 track. */
export function ropePosition(rope: number): number {
  return Math.max(0, Math.min(1, (rope + 1) / 2));
}
