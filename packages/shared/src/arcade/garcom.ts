import { FIELD_W, seconds, type ArcadeGame, type BotMode } from "./types";
import { clamp, spread } from "./math";

/**
 * A waiter with a stack of dishes on its head: an inverted pendulum that
 * also bends, on a cart with limited grip. The robot sees the lean late and
 * a little wrong, and pushes the cart under it.
 */
export interface Garcom {
  x: number;
  vx: number;
  /** The stack's lean and bend, in radians, and how fast they change. */
  lean: number;
  lv: number;
  bend: number;
  bv: number;
  /** Dishes from the bottom up: what each one is, and how far off center it landed. */
  items: number[];
  off: number[];
  /** Dishes that came from a friend are stacked right: they don't make it any shakier. */
  firm: number;
  /** How well this set of dishes stacks: some days they just don't. */
  set: number;
  nextAt: number;
  /** The lean and its speed as they were, for the robot's late eyes. */
  seen: number[];
  eye: number;
  /** Until when (run ticks) each thing lasts. */
  flies: number;
  flyN: number;
  slip: number;
  cat: number;
  catSide: number;
  quake: number;
  quakeA: number;
  glue: number;
  hand: number;
  tray: number;
  ninja: number;
}

/** Plate, cup, bowl, cake, teapot, watermelon, piano. */
export const DISH_H = [16, 34, 26, 40, 44, 58, 92] as const;
export const PIANO = 6;

const SKILL: Record<BotMode, { late: number; ahead: number; blur: number; every: number; grip: number }> = {
  // Ticks behind it sees, how well it makes up for that, how blurred, seconds between dishes, and how hard it can push.
  safe: { late: 7, ahead: 0.95, blur: 0.004, every: 5.4, grip: 2_600 },
  normal: { late: 11, ahead: 0.85, blur: 0.012, every: 3.6, grip: 2_500 },
  wild: { late: 12, ahead: 0.86, blur: 0.014, every: 2.3, grip: 2_800 },
};
const DT = 1 / 60;
const G = 1_000;
const EDGE = 130;

export function stackHeight(g: Pick<Garcom, "items">): number {
  let h = 0;
  for (const k of g.items) h += DISH_H[k] as number;
  return h;
}

/** How far the stack may lean before it goes: less the taller it is, more on the big tray or with glue. */
export function leanLimit(g: Garcom, t: number): number {
  const base = Math.max(0.035, 0.38 - 0.0085 * g.set * (g.items.length - g.firm));
  return base * (t < g.tray ? 1.5 : 1) * (t < g.glue ? 1.3 : 1) * (t < g.ninja ? 1.6 : 1);
}

export const garcom: ArcadeGame<Garcom> = {
  setup: (run) => ({
    x: FIELD_W / 2,
    vx: 0,
    lean: spread(run, 0.03),
    lv: 0,
    bend: 0,
    bv: 0,
    items: [0, 0, 0],
    off: [0, 3, -2],
    firm: 0,
    set: 0.6 + run.random() * 0.75,
    nextAt: seconds(2),
    seen: [],
    eye: 0,
    flies: 0,
    flyN: 0,
    slip: 0,
    cat: 0,
    catSide: 1,
    quake: 0,
    quakeA: 0,
    glue: 0,
    hand: 0,
    tray: 0,
    ninja: 0,
  }),

  step(run, g) {
    const { t, s } = run;
    const skill = SKILL[s.mode];
    const n = g.items.length;
    const h = stackHeight(g);
    const length = 95 + Math.min(260, h) * 0.3;
    const steady = t < g.hand || t < g.ninja;

    // What the robot sees: late, blurred, worse with a fly in its face or in a panic.
    g.seen.push(g.lean, g.lv);
    const late = Math.round(steady ? 3 : skill.late + s.panic * 5);
    while (g.seen.length > (late + 1) * 2) g.seen.splice(0, 2);
    if (t % 24 === 0) g.eye = steady ? 0 : spread(run, skill.blur * (1 + s.panic * 2 + (t < g.flies ? 1.5 * g.flyN : 0)));
    // Now and then its mind wanders for half a second.
    if (!steady && run.random() < 0.0011 * (1 + n / 12)) g.eye = spread(run, 0.075);
    const lv = g.seen[1] ?? g.lv;
    const lean = (g.seen[0] ?? g.lean) + lv * late * DT * skill.ahead + g.eye;

    // Push the cart under the lean, and drift back to the middle when there's time.
    const away = (g.x - FIELD_W / 2) / 420;
    let a = 2.1 * G * lean + 3.6 * length * lv + 230 * away + 0.55 * g.vx;
    a = clamp(a, -skill.grip, skill.grip);
    if (t < g.slip) a *= 0.12;
    if (t < g.quake) {
      if (t % 14 === 0) g.quakeA = spread(run, 470);
      a += g.quakeA;
    }
    g.vx = clamp(g.vx + a * DT, -900, 900) * 0.998;
    g.x += g.vx * DT;
    if (g.x < EDGE || g.x > FIELD_W - EDGE) {
      g.x = clamp(g.x, EDGE, FIELD_W - EDGE);
      // Bumping into the wall jolts the stack.
      g.lv += (g.vx / length) * 0.5;
      g.vx = 0;
    }

    // The stack: gravity tips it, the cart's push swings it, tall stacks bend.
    const cat = t < g.cat ? g.catSide * 0.74 : 0;
    g.lv += ((G / length) * g.lean - a / length + cat - (steady ? 4 : 0.5) * g.lv) * DT;
    g.lean += g.lv * DT;
    const soft = 210 / (1 + h / 330) * (t < g.glue ? 2.5 : 1);
    g.bv += (-soft * g.bend - (a / 900) * (0.5 + h / 900) - 3.2 * g.bv) * DT;
    g.bend += g.bv * DT;
    if (steady) g.lean *= 0.985;

    // Another dish.
    if (t >= g.nextAt) {
      const calm = Math.abs(g.lean) < 0.08 && Math.abs(g.lv) < 0.35;
      // The scared one waits for the stack to settle; the crazy one doesn't care.
      if (s.mode === "wild" || calm || t - g.nextAt > seconds(s.mode === "safe" ? 5 : 2)) {
        add(run, g, 1, s.mode === "safe" ? 0.05 : s.mode === "normal" ? 0.09 : 0.14);
        g.nextAt = t + seconds(skill.every * (0.8 + run.random() * 0.4));
      }
    }

    const limit = leanLimit(g, t);
    const tip = Math.abs(g.lean + g.bend * 0.5);
    if (tip > limit * 0.72) run.close();
    return tip > limit && n > 0;
  },

  hit(run, g, hit) {
    const { t } = run;
    const p = hit.power;
    const way = run.random() < 0.5 ? -1 : 1;
    if (hit.side === "hurt") {
      switch (hit.tier) {
        case 0:
          g.flyN = Math.min(4, (t < g.flies ? g.flyN : 0) + 1);
          g.flies = t + seconds(4 * p);
          g.lv += way * 0.16 * p;
          break;
        case 1:
          g.slip = t + seconds(0.3 * p);
          {
            // Some peels slip more than others.
            const slip = p * (0.85 + run.random() * 0.75);
            g.vx += way * 230 * slip;
            g.lv -= way * 0.42 * slip;
          }
          break;
        case 2:
          g.cat = t + seconds(4.5 * p);
          g.catSide = way;
          g.lv += way * (0.25 + run.random() * 0.4) * p;
          break;
        case 3:
          g.quake = t + seconds(2.6 * p);
          break;
        case 4:
          g.items.push(PIANO);
          g.off.push(way * 12);
          g.lv += way * 0.55 * p;
          g.bv += way * 1.2;
          g.cat = t + seconds(3);
          g.catSide = way;
          run.addScore(-Math.round(3 * p));
          break;
      }
      return;
    }
    switch (hit.tier) {
      case 0:
        gift(run, g, 1, 0.02);
        break;
      case 1:
        g.glue = until(t, g.glue, 8 * p);
        break;
      case 2:
        g.hand = until(t, g.hand, 4 * p);
        gift(run, g, Math.round(2 * p), 0.02);
        break;
      case 3:
        g.tray = until(t, g.tray, 16 * p);
        gift(run, g, Math.round(4 * p), 0.02);
        break;
      case 4:
        g.ninja = until(t, g.ninja, 14 * Math.min(1.6, p));
        g.cat = g.quake = g.flies = 0;
        gift(run, g, Math.round(8 * p), 0.01);
        break;
    }
  },
};

/** Lasts from now, on top of what's left, up to 30 s: nobody buys a run that can't be lost. */
function until(t: number, was: number, s: number): number {
  return Math.min(Math.max(t, was) + seconds(s), t + seconds(30));
}

function gift(run: Parameters<ArcadeGame<Garcom>["step"]>[0], g: Garcom, count: number, jolt: number): void {
  add(run, g, count, jolt);
  g.firm += count;
}

function add(run: Parameters<ArcadeGame<Garcom>["step"]>[0], g: Garcom, count: number, jolt: number): void {
  for (let i = 0; i < count; i++) {
    const tall = g.items.length - g.firm;
    const k = tall % 9 === 8 ? 5 : tall % 4 === 3 ? 3 + Math.floor(run.random() * 2) : Math.floor(run.random() * 3);
    g.items.push(k);
    g.off.push(Math.round(spread(run, 9)));
    g.lv += spread(run, jolt * (1 + tall / 14));
  }
  run.addScore(count);
}
