import { FIELD_W, seconds, type ArcadeGame, type BotMode, type Run } from "./types";
import { clamp, spread } from "./math";

/** Ledge to ledge, up, with the lava rising underneath. The jumps are real ballistics: a bad aim is a fall. */
export interface Ledge {
  id: number;
  x: number;
  y: number;
  w: number;
  /** Sideways speed; most don't move. The ones that do sway around `home`. */
  v: number;
  home: number;
  /** When it breaks (0: it holds). */
  breakAt: number;
}

export interface Lava {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The ledge it stands on, or -1 in the air; the one it's going for. */
  on: number;
  to: number;
  jumpAt: number;
  ledges: Ledge[];
  nextId: number;
  /** The highest ledge so far, for the metres. */
  top: number;
  paid: number;
  lava: number;
  /** Lava still to come up in a surge. */
  surge: number;
  rain: number;
  /** A jetpack or a rocket carries it until then. */
  fly: number;
  /** And then it glides down to a ledge, until then. */
  glide: number;
  rocket: boolean;
  meteors: Array<{ x: number; y: number; vx: number; by: string; id: number }>;
  eruption: number;
}

const DT = 1 / 60;
const G = 2_100;
const VX = 640;
export const METRE = 60;

const SKILL: Record<BotMode, { wait: number; aim: number; reach: number }> = {
  // Seconds before each jump, how wrong the aim is, and how high it dares to go in one jump.
  safe: { wait: 0.75, aim: 0.05, reach: 150 },
  normal: { wait: 0.46, aim: 0.1, reach: 215 },
  wild: { wait: 0.22, aim: 0.17, reach: 290 },
};

function flight(dy: number): { vy: number; time: number } {
  const vy = Math.sqrt(2 * G * (Math.max(0, dy) + 70));
  return { vy, time: (vy + Math.sqrt(Math.max(0, vy * vy - 2 * G * dy))) / G };
}

function grow(run: Run, g: Lava): void {
  while ((g.ledges[g.ledges.length - 1] as Ledge).y < g.y + 900) {
    const last = g.ledges[g.ledges.length - 1] as Ledge;
    const high = Math.min(1, last.y / 9_000);
    const y = last.y + 92 + run.random() * (30 + 22 * high);
    const w = 210 - 80 * high - run.random() * 40;
    let x = last.home + (run.random() < 0.5 ? -1 : 1) * (120 + run.random() * 190);
    if (x < 130 || x > FIELD_W - 130) x = clamp(2 * last.home - x, 130, FIELD_W - 130);
    const moving = run.random() < 0.12 + 0.3 * high + (run.s.scene === 1 ? 0.2 : 0);
    g.ledges.push({ id: g.nextId++, x, y, home: x, w: run.s.scene === 2 ? w * 0.86 : w, v: moving ? (run.random() < 0.5 ? -1 : 1) * (45 + 70 * high) : 0, breakAt: 0 });
  }
  while (g.ledges.length && (g.ledges[0] as Ledge).y < g.lava - 80) g.ledges.shift();
}

function pick(run: Run, g: Lava): Ledge | undefined {
  const { s } = run;
  const reach = SKILL[s.mode].reach;
  const here = g.ledges.find((ledge) => ledge.id === g.on);
  let best: Ledge | undefined;
  let bestScore = -1e9;
  for (const ledge of g.ledges) {
    const dy = ledge.y - g.y;
    if (ledge.id === g.on || dy < 20 || dy > reach || ledge.breakAt) continue;
    const { time } = flight(dy);
    const dx = Math.abs(ledge.x + ledge.v * time - g.x);
    if (dx / time > VX) continue;
    // The scared one likes near and wide; the crazy one likes high.
    const score = s.mode === "safe" ? -dy - dx * 0.4 + ledge.w * 0.5 - Math.abs(ledge.v) : s.mode === "normal" ? dy * 0.7 - dx * 0.25 + ledge.w * 0.3 : dy;
    if (score > bestScore) {
      bestScore = score;
      best = ledge;
    }
  }
  // Nothing in its comfort zone (a ledge broke): the lowest one it could possibly make.
  if (!best) best = g.ledges.find((ledge) => ledge.y > (here?.y ?? g.y) + 20 && !ledge.breakAt && ledge.y - g.y < 330);
  return best;
}

export const lava: ArcadeGame<Lava> = {
  setup(run) {
    const g: Lava = {
      x: FIELD_W / 2,
      y: 120,
      vx: 0,
      vy: 0,
      on: 0,
      to: -1,
      jumpAt: seconds(0.8),
      ledges: [{ id: 0, x: FIELD_W / 2, y: 120, w: 300, v: 0, home: FIELD_W / 2, breakAt: 0 }],
      nextId: 1,
      top: 120,
      paid: 0,
      lava: -160,
      surge: 0,
      rain: 0,
      fly: 0,
      glide: 0,
      rocket: false,
      meteors: [],
      eruption: 0,
    };
    grow(run, g);
    return g;
  },

  step(run, g) {
    const { s, t } = run;
    const skill = SKILL[s.mode];
    grow(run, g);

    // The lava speeds up with height, and never falls out of sight.
    const speed = (t < g.rain ? 0.25 : 1) * (34 + Math.min(72, g.top / 120));
    const surge = Math.min(g.surge, 340 * DT);
    g.surge -= surge;
    g.lava = Math.max(g.lava + speed * DT + surge, t < g.rain ? -1e9 : g.y - 620);

    for (const ledge of g.ledges) {
      if (!ledge.v) continue;
      ledge.x += ledge.v * DT;
      if ((ledge.x - ledge.home) * ledge.v > 0 && Math.abs(ledge.x - ledge.home) > 75) ledge.v = -ledge.v;
    }
    if (g.ledges.some((ledge) => ledge.breakAt && t >= ledge.breakAt)) {
      g.ledges = g.ledges.filter((ledge) => !ledge.breakAt || t < ledge.breakAt || ledge.y < g.lava);
      if (g.on >= 0 && !g.ledges.some((ledge) => ledge.id === g.on)) g.on = -1;
    }

    for (const m of g.meteors) {
      m.x += m.vx * DT;
      m.y -= 900 * DT;
      const ledge = g.ledges.find((l) => l.id === m.id);
      const dx = m.x - g.x;
      const dy = m.y - (g.y + 40);
      if (dx * dx + dy * dy < 105 * 105) {
        // Knocked off its feet.
        g.on = -1;
        g.vx = (dx > 0 ? -1 : 1) * 330;
        g.vy = Math.min(g.vy, 120);
        run.bump(g.x, g.y - g.lava, true);
        m.y = -1e9;
      } else if (ledge && m.y < ledge.y) {
        ledge.breakAt = t;
        run.bump(ledge.x, ledge.y, true);
        m.y = -1e9;
      }
    }
    if (g.meteors.length) g.meteors = g.meteors.filter((m) => m.y > g.lava);

    if (t < g.fly) {
      g.on = -1;
      const push = g.rocket ? 900 : 480;
      g.vy = push;
      const goal = g.ledges.find((ledge) => ledge.y > g.y + 60);
      g.to = goal?.id ?? -1;
      g.vx = clamp(((goal?.x ?? g.x) - g.x) * 3, -400, 400);
    } else if (g.on >= 0) {
      const ledge = g.ledges.find((l) => l.id === g.on) as Ledge;
      g.x += ledge.v * DT;
      g.y = ledge.y;
      g.vx = 0;
      g.vy = 0;
      const scared = g.y - g.lava < 170 ? 0.45 : 1;
      if (t >= g.jumpAt || (scared < 1 && t >= g.jumpAt - seconds(skill.wait * 0.55)) || (ledge.breakAt && ledge.breakAt - t < 14)) {
        const goal = pick(run, g);
        if (goal) {
          const { vy, time } = flight(goal.y - g.y);
          const dx = goal.x + goal.v * time - g.x;
          const wrong = spread(run, skill.aim * (1 + 2.2 * s.panic)) * 330 + spread(run, 14);
          g.vy = vy;
          g.vx = clamp((dx + wrong) / time, -VX, VX);
          g.to = goal.id;
          g.on = -1;
        }
      }
    } else if (t < g.glide) {
      // Off the jetpack: down to the closest ledge under it, slowly.
      let goal: Ledge | undefined;
      for (const ledge of g.ledges) if (ledge.y < g.y && ledge.y > g.lava && !ledge.breakAt && (!goal || ledge.y > goal.y)) goal = ledge;
      g.to = goal?.id ?? -1;
      g.vx = clamp(((goal?.x ?? g.x) - g.x) * 7, -VX, VX);
      g.vy = Math.max(Math.min(g.vy, 160), goal && Math.abs(goal.x - g.x) > goal.w / 2 ? -90 : -320);
    } else {
      // In the air it can steer a little toward where it's going.
      const goal = g.ledges.find((l) => l.id === g.to) ?? g.ledges.find((l) => l.y < g.y && l.y > g.lava);
      if (goal && g.vy < 200) g.vx = clamp(g.vx + clamp((goal.x - g.x) * 4 - g.vx, -1, 1) * (s.mode === "safe" ? 900 : 620) * DT, -VX, VX);
    }

    if (g.on < 0) {
      const before = g.y;
      if (t >= g.fly) g.vy -= G * DT;
      g.x += g.vx * DT;
      g.y += g.vy * DT;
      if (g.x < 40 || g.x > FIELD_W - 40) {
        g.x = clamp(g.x, 40, FIELD_W - 40);
        g.vx = -g.vx * 0.5;
      }
      if (g.vy < 0 && t >= g.fly) {
        for (const ledge of g.ledges) {
          if (before < ledge.y || g.y > ledge.y || Math.abs(g.x - ledge.x) > ledge.w / 2 + 14) continue;
          // Landing on the very edge: heart in mouth.
          if (Math.abs(g.x - ledge.x) > ledge.w / 2 - 12) run.close();
          g.y = ledge.y;
          g.on = ledge.id;
          g.glide = 0;
          g.vx = 0;
          g.vy = 0;
          g.jumpAt = t + seconds(skill.wait * (0.75 + run.random() * 0.5) * (1 - 0.4 * s.panic));
          break;
        }
      }
    }
    if (g.y > g.top) {
      g.top = g.y;
      const metres = Math.floor((g.top - 120) / METRE);
      if (metres > g.paid) {
        run.addScore(metres - g.paid);
        g.paid = metres;
      }
    }
    if (g.y - g.lava < 90) run.close();
    return g.y < g.lava;
  },

  hit(run, g, hit) {
    const { t } = run;
    const p = hit.power;
    const way = run.random() < 0.5 ? -1 : 1;
    if (hit.side === "hurt") {
      switch (hit.tier) {
        case 0:
          // A pebble: off balance, and the next jump goes a bit wide.
          g.x = clamp(g.x + way * 22 * p, 50, FIELD_W - 50);
          g.vx += way * 90 * p;
          run.bump(g.x, 0);
          break;
        case 1: {
          const under = g.ledges.find((l) => l.id === g.on) ?? g.ledges.find((l) => l.id === g.to);
          if (under) {
            under.breakAt = t + seconds(0.5 / p);
            // And the one right above it, so there's nowhere easy to go.
            const above = g.ledges.find((l) => l.y > under.y);
            if (above) above.breakAt = t + seconds(0.9 / p);
          }
          break;
        }
        case 2: {
          const goal = g.ledges.find((l) => l.y > g.y + 20);
          for (let i = 0; i < Math.round(1.6 * p); i++) g.meteors.push({ x: g.x + way * (260 + i * 90), y: g.y + 560 + i * 130, vx: -way * 430, by: hit.by, id: goal?.id ?? -1 });
          break;
        }
        case 3:
          g.surge += (g.y - g.lava) * 1.05 * p + 150;
          break;
        case 4: {
          g.surge += (g.y - g.lava) * Math.min(1.7, 1.15 * p) + 170;
          g.eruption = t + seconds(3);
          let i = 0;
          for (const ledge of g.ledges) if (ledge.y > g.y + 20 && i++ % 2 === 1) ledge.breakAt = t + seconds(0.5 + i * 0.12);
          for (let k = 0; k < 2; k++) g.meteors.push({ x: g.x + (k ? 340 : -340), y: g.y + 600 + k * 260, vx: k ? -420 : 420, by: hit.by, id: -1 });
          break;
        }
      }
      return;
    }
    switch (hit.tier) {
      case 0:
        run.addScore(2);
        break;
      case 1:
        // A spring: up and over the next ledge or two.
        g.fly = Math.max(g.fly, t + seconds(0.5 * p));
        g.glide = g.fly + seconds(2.5);
        g.rocket = false;
        break;
      case 2:
        g.rain = Math.min(Math.max(t, g.rain) + seconds(8 * p), t + seconds(24));
        g.surge = 0;
        g.lava -= 170 * p;
        run.addScore(3);
        break;
      case 3:
        g.fly = Math.min(Math.max(t, g.fly) + seconds(3.4 * p), t + seconds(8));
        g.glide = g.fly + seconds(2.5);
        g.rocket = false;
        g.surge = 0;
        break;
      case 4:
        g.fly = Math.min(Math.max(t, g.fly) + seconds(3 * Math.min(1.7, p)), t + seconds(8));
        g.glide = g.fly + seconds(2.5);
        g.rocket = true;
        g.rain = t + seconds(10);
        g.surge = 0;
        g.meteors = [];
        break;
    }
  },
};
