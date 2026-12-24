import { FIELD_W, seconds, type ArcadeGame, type BotMode, type Run } from "./types";
import { clamp, spread } from "./math";

/** A keeper against the room: a machine keeps shooting, and so does everyone who sends a gift. */
export interface Ball {
  id: number;
  /** Where it was kicked from, where it's going in the goal, and when. */
  x0: number;
  x: number;
  y: number;
  /** Sideways swerve at mid-flight, px. */
  curl: number;
  at: number;
  lands: number;
  by: string;
  tier: number;
  /** 0 coming, 1 saved, 2 goal, 3 off target or blocked. */
  end: number;
}

export interface Goleiro {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Diving since, and until when it's getting up. */
  dive: number;
  down: number;
  balls: Ball[];
  nextId: number;
  nextAt: number;
  goals: number;
  gloves: number;
  small: number;
  wall: number;
  /** Shots the defender will still head away. */
  back: number;
  /** The robot's guess at the ball it's watching. */
  watch: number;
  gx: number;
  gy: number;
  lookAt: number;
}

export const GOAL = { left: 150, right: 930, top: 400, ground: 60 } as const;
export const MAX_GOALS = 3;
const DT = 1 / 60;

const SKILL: Record<BotMode, { blur: number; look: number; speed: number; every: number; dive: number }> = {
  // How wrong its first guess is (it gets better as the ball comes), how often it looks, how fast it moves, seconds between shots, how early it dives.
  safe: { blur: 90, look: 7, speed: 620, every: 2.1, dive: 12 },
  normal: { blur: 125, look: 8, speed: 640, every: 1.7, dive: 14 },
  wild: { blur: 145, look: 7, speed: 840, every: 1.4, dive: 16 },
};

/** How wide the goal is right now, half of it. */
export function goalHalf(g: Goleiro, t: number): number {
  return ((GOAL.right - GOAL.left) / 2) * (t < g.small ? 0.55 : 1);
}

/** And how high. */
export function goalTop(g: Goleiro, t: number): number {
  return t < g.small ? GOAL.ground + (GOAL.top - GOAL.ground) * 0.6 : GOAL.top;
}

function shoot(run: Run, g: Goleiro, tier: number, by: string, flight: number, corner: number, delay = 0): void {
  const { t } = run;
  const half = goalHalf(g, t) - 40;
  const way = run.random() < 0.5 ? -1 : 1;
  const wide = corner + (1 - corner) * run.random();
  g.balls.push({
    id: g.nextId++,
    x0: FIELD_W / 2 + spread(run, 330),
    x: FIELD_W / 2 + way * wide * half,
    y: GOAL.ground + 30 + run.random() * (goalTop(g, t) - GOAL.ground - 80),
    curl: run.s.scene === 2 ? spread(run, 150) : spread(run, 60),
    at: t + delay,
    lands: t + delay + Math.round(flight),
    by,
    tier,
    end: 0,
  });
}

export const goleiro: ArcadeGame<Goleiro> = {
  setup: () => ({ x: FIELD_W / 2, y: GOAL.ground, vx: 0, vy: 0, dive: 0, down: 0, balls: [], nextId: 1, nextAt: seconds(1), goals: 0, gloves: 0, small: 0, wall: 0, back: 0, watch: 0, gx: FIELD_W / 2, gy: GOAL.ground + 90, lookAt: 0 }),

  step(run, g) {
    const { s, t } = run;
    const skill = SKILL[s.mode];
    if (t >= g.nextAt) {
      // The machine shoots harder and sooner as time goes by.
      const hard = Math.min(1, t / seconds(95));
      shoot(run, g, -1, "", 74 - 26 * hard - run.random() * 10, 0.1 + 0.45 * hard);
      g.nextAt = t + seconds(skill.every * (1 - 0.35 * hard) * (0.75 + run.random() * 0.5));
    }

    // The next ball to arrive is the one to watch.
    let ball: Ball | undefined;
    for (const b of g.balls) if (!b.end && b.at <= t && (!ball || b.lands < ball.lands)) ball = b;
    if (ball && (t >= g.lookAt || g.watch !== ball.id)) {
      g.watch = ball.id;
      g.lookAt = t + skill.look;
      const left = clamp((ball.lands - t) / Math.max(1, ball.lands - ball.at), 0, 1);
      const blur = skill.blur * left * (1 + 1.6 * s.panic) + 8;
      g.gx = ball.x + spread(run, blur);
      g.gy = ball.y + spread(run, blur * 0.6);
    } else if (!ball) {
      g.gx = FIELD_W / 2;
      g.gy = GOAL.ground + 90;
    }

    const reach = reachOf(g, t);
    const dx = g.gx - g.x;
    const eta = ball ? ball.lands - t : 999;
    if (ball && !g.dive && t >= g.down && eta < skill.dive && Math.abs(dx) > reach.x * 0.8) {
      // Full stretch: twice as fast, then a moment on the ground.
      g.dive = t;
      g.vx = (dx > 0 ? 1 : -1) * 1_050;
      g.vy = clamp((g.gy - 90 - g.y) * 4, 0, 620);
    }
    if (g.dive) {
      if (t - g.dive > 22) {
        g.dive = 0;
        g.down = t + (s.mode === "safe" ? 12 : 18);
      }
    } else if (t >= g.down) {
      g.vx += clamp(clamp(dx * 9, -skill.speed, skill.speed) - g.vx, -90, 90);
      // A jump for the high ones.
      if (g.y <= GOAL.ground && ball && eta < 20 && g.gy - g.y > reach.y + 60) g.vy = Math.min(640, Math.sqrt(2 * 1_500 * (g.gy - g.y - 90)));
    } else g.vx *= 0.8;
    if (g.y > GOAL.ground || g.vy > 0) g.vy -= 1_500 * DT;
    const half = goalHalf(g, t);
    g.x = clamp(g.x + g.vx * DT, FIELD_W / 2 - half, FIELD_W / 2 + half);
    g.y = Math.max(GOAL.ground, g.y + g.vy * DT);
    if (g.y === GOAL.ground && g.vy < 0) g.vy = 0;

    let old = false;
    for (const b of g.balls) {
      if (b.end) {
        old ||= t - b.lands > 40;
        continue;
      }
      if (t < b.lands) continue;
      const near = Math.abs(b.x - g.x) < reach.x && Math.abs(b.y - (g.y + 90)) < reach.y;
      if (Math.abs(b.x - FIELD_W / 2) > goalHalf(g, t)) b.end = 3;
      else if (g.back > 0 && !near) {
        g.back -= 1;
        b.end = 3;
      } else if (near || t < g.wall) {
        b.end = 1;
        run.addScore(1);
        run.bump(b.x, b.y);
        if (Math.abs(b.x - g.x) > reach.x * 0.85) run.close();
      } else {
        b.end = 2;
        g.goals += 1;
        run.bump(b.x, b.y, true);
        // The goal is its shooter's, by name.
        if (b.by) s.blame = { by: b.by, at: t };
        if (g.goals < MAX_GOALS) run.close();
      }
    }
    if (old) g.balls = g.balls.filter((b) => !b.end || t - b.lands <= 40);
    return g.goals >= MAX_GOALS;
  },

  hit(run, g, hit) {
    const { t } = run;
    const p = hit.power;
    if (hit.side === "hurt") {
      switch (hit.tier) {
        case 0:
          shoot(run, g, 0, hit.by, 70 / p, 0.1);
          break;
        case 1:
          shoot(run, g, 1, hit.by, 46 / p, 0.82);
          break;
        case 2:
          for (let i = 0; i < Math.round(2 * p); i++) shoot(run, g, 2, hit.by, 36 / p, 0.75, i * 20);
          break;
        case 3:
          for (let i = 0; i < Math.round(3 * p); i++) shoot(run, g, 3, hit.by, 52, 0.4, i * 24);
          break;
        case 4:
          for (let i = 0; i < Math.round(5 * Math.min(2.2, p)); i++) shoot(run, g, 4, hit.by, 50, 0.3, i * 24);
          break;
      }
      return;
    }
    switch (hit.tier) {
      case 0:
        run.addScore(1);
        break;
      case 1:
        g.gloves = Math.min(Math.max(t, g.gloves) + seconds(8 * p), t + seconds(30));
        break;
      case 2:
        g.back = Math.min(4, g.back + Math.round(1.2 * p));
        run.addScore(Math.round(2 * p));
        break;
      case 3:
        g.small = Math.min(Math.max(t, g.small) + seconds(14 * p), t + seconds(30));
        run.addScore(Math.round(4 * p));
        break;
      case 4:
        g.wall = Math.min(Math.max(t, g.wall) + seconds(8 * Math.min(1.7, p)), t + seconds(20));
        g.goals = Math.max(0, g.goals - 1);
        run.addScore(Math.round(6 * p));
        break;
    }
  },
};

export function reachOf(g: Goleiro, t: number): { x: number; y: number } {
  const big = t < g.gloves ? 1.45 : 1;
  return g.dive ? { x: 118 * big, y: 92 * big } : { x: 84 * big, y: 118 * big };
}
