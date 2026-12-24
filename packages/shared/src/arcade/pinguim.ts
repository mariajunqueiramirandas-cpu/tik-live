import { seconds, type ArcadeGame, type BotMode, type Run } from "./types";

/**
 * A line of penguins over thin ice. Each cell the line leaves cracks, and a
 * cracked one opens: the robot's own path is what gets it. Water freezes
 * over again after a while.
 */
export interface Pinguim {
  /** Per cell: 2 solid, 1 cracked, 0 water; and when it gets one better (0: never). */
  ice: number[];
  heal: number[];
  /** Head first. */
  body: number[];
  /** The cell the head is coming from, for the slide between cells. */
  from: number;
  fish: number;
  grow: number;
  moveAt: number;
  every: number;
  seals: Array<{ c: number; until: number; by: string }>;
  /** Where the orca is coming up, and when. */
  orca: { c: number; at: number } | null;
  storm: number;
  solid: number;
}

export const ICE_W = 18;
export const ICE_H = 9;
const CELLS = ICE_W * ICE_H;
const HEAL_WATER = 8;
const HEAL_CRACK = 10;
const MAX_LINE = 34;

const SKILL: Record<BotMode, { every: number; careful: number; slip: number }> = {
  // Ticks a step, how much open ice it wants ahead (in line lengths), and how often it takes a bad turn.
  safe: { every: 12, careful: 1.6, slip: 0.0016 },
  normal: { every: 9, careful: 1.3, slip: 0.004 },
  wild: { every: 7, careful: 1.15, slip: 0.006 },
};

const dist = new Int16Array(CELLS);
const queue = new Int16Array(CELLS);

/** The cell next to `c` in direction `d` (right, up, left, down), or -1 at the edge. */
export function neighbor(c: number, d: number): number {
  const x = c % ICE_W;
  if (d === 0) return x === ICE_W - 1 ? -1 : c + 1;
  if (d === 2) return x === 0 ? -1 : c - 1;
  const n = d === 1 ? c + ICE_W : c - ICE_W;
  return n < 0 || n >= CELLS ? -1 : n;
}

function blocked(g: Pinguim, c: number, tail = true): boolean {
  if (c < 0 || g.ice[c] === 0) return true;
  for (const seal of g.seals) if (seal.c === c) return true;
  const last = tail ? g.body.length : g.body.length - 1;
  for (let i = 0; i < last; i++) if (g.body[i] === c) return true;
  return false;
}

/** Fills `dist` with steps from `start` over open ice; returns how many cells it reaches. */
function flood(g: Pinguim, start: number): number {
  dist.fill(-1);
  if (blocked(g, start, false)) return 0;
  let head = 0;
  let size = 0;
  queue[size++] = start;
  dist[start] = 0;
  while (head < size) {
    const c = queue[head++] as number;
    for (let d = 0; d < 4; d++) {
      const n = neighbor(c, d);
      if (n < 0 || dist[n] !== -1 || blocked(g, n, false)) continue;
      dist[n] = (dist[c] as number) + 1;
      queue[size++] = n;
    }
  }
  return size;
}

function newFish(run: Run, g: Pinguim): void {
  for (let i = 0; i < 60; i++) {
    const c = Math.floor(run.random() * CELLS);
    if (!blocked(g, c)) {
      g.fish = c;
      return;
    }
  }
}

/** Where the head goes next, or -1 when every way is shut. */
function choose(run: Run, g: Pinguim): number {
  const { s, t } = run;
  const skill = SKILL[s.mode];
  const head = g.body[0] as number;
  let best = -1;
  let bestScore = -1e9;
  let open = 0;
  const slip = run.random() < skill.slip * (1 + 5 * s.panic) * (t < g.storm ? 4 : 1);
  for (let d = 0; d < 4; d++) {
    const c = neighbor(head, d);
    if (blocked(g, c, false)) continue;
    open += 1;
    const room = flood(g, c);
    const steps = dist[g.fish] as number;
    let score = steps >= 0 ? 100 - steps * 2 : -20;
    const want = g.body.length * skill.careful + 4;
    // Room to get out again beats any fish.
    if (skill.careful && room < want) score -= (want - room) * 6;
    else if (!skill.careful && room < 4) score -= 60;
    if (g.ice[c] === 1) score -= s.mode === "wild" ? 0.5 : 5;
    // One bad call: it goes for whichever.
    if (slip) score = run.random() * 100;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  if (open === 1 && run.random() < 0.5) run.close();
  return best;
}

export const pinguim: ArcadeGame<Pinguim> = {
  setup(run) {
    const g: Pinguim = {
      ice: new Array<number>(CELLS).fill(2),
      heal: new Array<number>(CELLS).fill(0),
      body: [],
      from: 0,
      fish: 0,
      grow: 0,
      moveAt: 1,
      every: SKILL[run.s.mode].every,
      seals: [],
      orca: null,
      storm: 0,
      solid: 0,
    };
    const y = 4;
    for (let i = 0; i < 4; i++) g.body.push(y * ICE_W + 5 - i);
    g.from = g.body[1] as number;
    // Each scene starts with other holes in the ice: none, a pond in the middle, two cracks.
    if (run.s.scene === 1) for (const c of [3 * ICE_W + 11, 4 * ICE_W + 11, 4 * ICE_W + 12, 5 * ICE_W + 12]) melt(g, c, 0);
    if (run.s.scene === 2) for (let i = 0; i < 6; i++) for (const c of [2 * ICE_W + 8 + i, 6 * ICE_W + 8 + i]) crack(g, c, 0);
    newFish(run, g);
    return g;
  },

  step(run, g) {
    const { s, t } = run;
    for (let c = 0; c < CELLS; c++) {
      const at = g.heal[c] as number;
      if (at !== 0 && t >= at) {
        g.ice[c] = Math.min(2, (g.ice[c] as number) + 1);
        g.heal[c] = g.ice[c] === 1 ? t + seconds(HEAL_CRACK) : 0;
      }
    }
    if (g.seals.length && g.seals.some((seal) => t >= seal.until)) g.seals = g.seals.filter((seal) => t < seal.until);
    if (g.orca && t >= g.orca.at) {
      const c = g.orca.c;
      g.orca = null;
      let ate = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = (c % ICE_W) + dx;
          const y = Math.floor(c / ICE_W) + dy;
          if (x < 0 || y < 0 || x >= ICE_W || y >= ICE_H) continue;
          const cell = y * ICE_W + x;
          melt(g, cell, t);
          const at = g.body.indexOf(cell);
          // It eats whoever is on it, and everyone behind: the head going under ends the run.
          if (at === 0) return true;
          if (at > 0) {
            ate += g.body.length - at;
            g.body.length = at;
          }
        }
      }
      if (ate) run.addScore(-ate);
      if (g.ice[g.fish] === 0) newFish(run, g);
    }
    if (t < g.moveAt) return false;
    const skill = SKILL[s.mode];
    // It speeds up a little as the line grows, and a lot in a storm.
    g.every = Math.max(4, Math.round((skill.every - Math.min(2, s.score / 25)) * (t < g.storm ? 0.62 : 1)));
    g.moveAt = t + g.every;
    const next = choose(run, g);
    if (next < 0) return true;
    g.from = g.body[0] as number;
    g.body.unshift(next);
    if (next === g.fish) {
      if (g.body.length < MAX_LINE) g.grow += 1;
      run.addScore(1);
      newFish(run, g);
    }
    if (g.grow > 0) g.grow -= 1;
    else {
      const left = g.body.pop() as number;
      if (t >= g.solid) crack(g, left, t);
      if (g.ice[g.fish] === 0) newFish(run, g);
    }
    return false;
  },

  hit(run, g, hit) {
    const { t } = run;
    const p = hit.power;
    const head = g.body[0] as number;
    if (hit.side === "hurt") {
      switch (hit.tier) {
        case 0:
          for (let i = 0; i < Math.round(3 * p); i++) crack(g, near(run, head, 3), t);
          break;
        case 1:
          for (let i = 0; i < Math.round(2.4 * p); i++) {
            const c = near(run, head, 3);
            if (!blocked(g, c) && c !== g.fish && !next(head, c)) g.seals.push({ c, until: t + seconds(9 * p), by: hit.by });
          }
          break;
        case 2: {
          // Right where the line is going, with half a second to see it coming.
          let c = head;
          const way = [0, 1, 2, 3].find((d) => neighbor(g.from, d) === head) ?? 0;
          for (let i = Math.round(seconds(0.45) / g.every); i > 0; i--) c = neighbor(c, way) < 0 ? c : neighbor(c, way);
          g.orca = { c: run.random() < 0.35 ? c : near(run, c, 1), at: t + seconds(0.45) };
          break;
        }
        case 3:
          g.storm = Math.min(Math.max(t, g.storm) + seconds(9 * p), t + seconds(20));
          for (let i = 0; i < Math.round(30 * p); i++) crack(g, Math.floor(run.random() * CELLS), t);
          break;
        case 4: {
          const share = Math.min(0.6, 0.36 * p);
          for (let c = 0; c < CELLS; c++) if (run.random() < share && !g.body.includes(c) && !next(head, c)) melt(g, c, t);
          run.addScore(-Math.round(4 * p));
          break;
        }
      }
      if (blocked(g, g.fish)) newFish(run, g);
      return;
    }
    switch (hit.tier) {
      case 0:
        run.addScore(1);
        break;
      case 1:
        for (let c = 0; c < CELLS; c++) if (far(head, c) <= 3 * p) freeze(g, c);
        break;
      case 2:
        run.addScore(Math.round(4 * p));
        shorten(g, 3);
        for (let c = 0; c < CELLS; c++) if (far(head, c) <= 4) freeze(g, c);
        break;
      case 3:
        run.addScore(Math.round(5 * p));
        g.solid = Math.min(Math.max(t, g.solid) + seconds(12 * p), t + seconds(30));
        for (let c = 0; c < CELLS; c++) freeze(g, c);
        break;
      case 4:
        run.addScore(Math.round(10 * p));
        g.solid = Math.min(Math.max(t, g.solid) + seconds(16 * Math.min(1.6, p)), t + seconds(30));
        g.seals = [];
        g.orca = null;
        g.storm = 0;
        for (let c = 0; c < CELLS; c++) freeze(g, c);
        shorten(g, Math.floor(g.body.length / 2));
        break;
    }
  },
};

function crack(g: Pinguim, c: number, t: number): void {
  if (g.ice[c] === 2) {
    g.ice[c] = 1;
    g.heal[c] = t + seconds(HEAL_CRACK);
  } else melt(g, c, t);
}

function melt(g: Pinguim, c: number, t: number): void {
  if (g.body.includes(c) && t > 0) {
    // Ice with someone on it only opens for an orca, or once they step off.
    g.ice[c] = 1;
    g.heal[c] = t + seconds(HEAL_CRACK);
    return;
  }
  g.ice[c] = 0;
  g.heal[c] = t + seconds(HEAL_WATER);
}

function freeze(g: Pinguim, c: number): void {
  g.ice[c] = 2;
  g.heal[c] = 0;
}

function shorten(g: Pinguim, by: number): void {
  g.body.length = Math.max(4, g.body.length - by);
}

function far(a: number, b: number): number {
  return Math.max(Math.abs((a % ICE_W) - (b % ICE_W)), Math.abs(Math.floor(a / ICE_W) - Math.floor(b / ICE_W)));
}

function next(a: number, b: number): boolean {
  return Math.abs((a % ICE_W) - (b % ICE_W)) + Math.abs(Math.floor(a / ICE_W) - Math.floor(b / ICE_W)) <= 1;
}

/** A cell up to `reach` away from `c`, on the board, never `c` itself. */
function near(run: Run, c: number, reach: number): number {
  for (let i = 0; i < 20; i++) {
    const x = (c % ICE_W) + Math.floor(run.random() * (reach * 2 + 1)) - reach;
    const y = Math.floor(c / ICE_W) + Math.floor(run.random() * (reach * 2 + 1)) - reach;
    const cell = y * ICE_W + x;
    if (x >= 0 && y >= 0 && x < ICE_W && y < ICE_H && cell !== c) return cell;
  }
  return c === 0 ? 1 : 0;
}
