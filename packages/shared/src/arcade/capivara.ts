import { FIELD_W, seconds, type ArcadeGame, type BotMode, type Run } from "./types";
import { clamp, spread } from "./math";

/** A capybara across an endless avenue, lane by lane. It guesses where each car will be, and guesses wrong sometimes. */
export interface Car {
  x: number;
  /** Half its length. */
  h: number;
  /** Motorbike, car, taxi, bus, truck. */
  k: number;
  by: string;
}

export interface Lane {
  i: number;
  /** Speed in px/s, signed; 0 on the grass. */
  v: number;
  cars: Car[];
}

export interface Capivara {
  x: number;
  lane: number;
  /** The lane it's hopping from, and when the hop lands. */
  from: number;
  landAt: number;
  thinkAt: number;
  lanes: Lane[];
  best: number;
  waited: number;
  helmet: number;
  /** Helmets fall off. */
  helmetTill: number;
  /** After a bump the helmet took: nothing hits it for a moment. */
  safe: number;
  stop: number;
  bridge: number;
  holiday: number;
}

export const LANE_H = 84;
const DT = 1 / 60;
const HOP = 11;
const BODY = 34;
/** Half lengths by kind. */
export const CAR_HALF = [44, 74, 74, 165, 150] as const;
const TURN = FIELD_W + 700;

const SKILL: Record<BotMode, { margin: number; stay: number; think: number; wrong: number; patience: number }> = {
  // How much room it wants around a car, how often it looks, how wrong it judges speed, and how long it can stand still.
  safe: { margin: 50, stay: 62, think: 9, wrong: 0.012, patience: 14 },
  normal: { margin: 26, stay: 26, think: 8, wrong: 0.1, patience: 3.5 },
  wild: { margin: -14, stay: 15, think: 5, wrong: 0.3, patience: 0.6 },
};

function grow(run: Run, g: Capivara): void {
  let top = g.lanes.length ? (g.lanes[g.lanes.length - 1] as Lane).i : -4;
  while (top < g.lane + 9) {
    top += 1;
    // Grass every few lanes; the stretches of road get longer.
    const stretch = Math.min(5, 2 + Math.floor(top / 14));
    const road = top > 0 && top % (stretch + 1) !== 0;
    const lane: Lane = { i: top, v: 0, cars: [] };
    if (road) {
      const hard = Math.min(1, top / 90);
      const rush = run.s.scene === 1 ? 1.15 : 1;
      lane.v = (run.random() < 0.5 ? -1 : 1) * (150 + run.random() * (130 + 170 * hard)) * rush;
      let x = -run.random() * 300;
      while (run.t >= g.holiday && x < TURN - 520) {
        const k = run.random() < 0.18 ? 3 : run.random() < 0.3 ? 0 : 1 + Math.floor(run.random() * 2);
        const h = CAR_HALF[k] as number;
        lane.cars.push({ x: x + h, h, k, by: "" });
        x += h * 2 + 250 - 60 * hard + run.random() * 330;
      }
    }
    g.lanes.push(lane);
  }
  while ((g.lanes[0] as Lane).i < g.lane - 4) g.lanes.shift();
}

function laneAt(g: Capivara, i: number): Lane | undefined {
  return g.lanes[i - (g.lanes[0] as Lane).i];
}

/** Would standing at x in this lane from `from` to `to` (ticks from now) be safe, by its own judgment? */
function clear(g: Capivara, lane: Lane | undefined, x: number, from: number, to: number, margin: number, wrong: number, still = false): boolean {
  if (!lane || !lane.v) return true;
  const v = lane.v * (1 + wrong) * DT * (still ? 0 : 1);
  for (const car of lane.cars) {
    const reach = car.h + BODY + margin;
    const a = car.x + v * from - x;
    const b = car.x + v * to - x;
    if (Math.min(a, b) < reach && Math.max(a, b) > -reach) return false;
  }
  return true;
}

export const capivara: ArcadeGame<Capivara> = {
  setup(run) {
    const g: Capivara = { x: FIELD_W / 2, lane: 0, from: 0, landAt: 0, thinkAt: seconds(0.6), lanes: [], best: 0, waited: 0, helmet: 0, helmetTill: 0, safe: 0, stop: 0, bridge: 0, holiday: 0 };
    grow(run, g);
    return g;
  },

  step(run, g) {
    const { s, t } = run;
    const skill = SKILL[s.mode];
    grow(run, g);
    const still = t < g.stop;
    if (g.helmet && t >= g.helmetTill) g.helmet = 0;
    for (const lane of g.lanes) {
      if (!lane.v) continue;
      for (const car of lane.cars) {
        // A red light stops the traffic, never a gift's own car.
        if (still && !car.by) continue;
        car.x += lane.v * DT * (car.by ? 1.5 : 1);
        if (!car.by) {
          if (lane.v > 0 && car.x - car.h > FIELD_W + 100) car.x -= TURN;
          else if (lane.v < 0 && car.x + car.h < -100) car.x += TURN;
        }
      }
      if (lane.cars.some((car) => car.by && (car.x > FIELD_W + 500 || car.x < -500) && car.x * lane.v > 0)) {
        lane.cars = lane.cars.filter((car) => !car.by || (lane.v > 0 ? car.x < FIELD_W + 500 : car.x > -500));
      }
    }

    const flying = t < g.bridge;
    if (flying) {
      if (t >= g.landAt) hop(g, 1, t, 9);
    } else if (t >= g.landAt && t >= g.thinkAt) {
      g.thinkAt = t + Math.round(skill.think * (1 + s.panic));
      const wrong = spread(run, skill.wrong * (1 + 2 * s.panic));
      const here = laneAt(g, g.lane);
      const ahead = laneAt(g, g.lane + 1);
      // Standing still too long makes it careless.
      const hurry = clamp((g.waited - seconds(skill.patience)) / seconds(4), 0, 1);
      const margin = skill.margin * (1 - 0.7 * hurry);
      const stay = clear(g, here, g.x, 0, 22 + skill.think, still ? 0 : margin * 0.6, wrong, still);
      const go = clear(g, ahead, g.x, HOP * 0.4, HOP + skill.stay * (1 - 0.6 * hurry), still ? 0 : margin, wrong, still);
      if (go) hop(g, 1, t, HOP);
      else if (!stay) {
        const back = clear(g, laneAt(g, g.lane - 1), g.x, HOP * 0.4, HOP + 14, margin * 0.5, wrong);
        // Cornered: sidestep, or run for it.
        if (back && g.lane > 0) hop(g, -1, t, HOP);
        else if (clear(g, ahead, g.x, HOP * 0.4, HOP + 4, 0, wrong)) hop(g, 1, t, HOP);
        else g.x = clamp(g.x + (here && here.v > 0 ? 30 : -30), 60, FIELD_W - 60);
      } else {
        g.waited += Math.round(skill.think);
        // Stopped traffic in the way: walk around it.
        if (still) g.x += g.x > FIELD_W / 2 ? -26 : 26;
        // Shuffles toward the middle while it waits.
        g.x += clamp(FIELD_W / 2 - g.x, -6, 6);
      }
    }
    if (g.lane > g.best) {
      run.addScore(g.lane - g.best);
      g.best = g.lane;
      g.waited = 0;
    }

    if (flying || t < g.safe) return false;
    // Mid-hop it's in the lane it left until halfway.
    const on = t < g.landAt - HOP / 2 ? g.from : g.lane;
    const lane = laneAt(g, on);
    if (!lane?.v) return false;
    for (const car of lane.cars) {
      const gap = Math.abs(car.x - g.x) - car.h - BODY + 8;
      if (gap < 0) {
        run.bump(g.x, 0, true);
        if (g.helmet > 0) {
          g.helmet -= 1;
          g.safe = t + seconds(1.5);
          return false;
        }
        return true;
      }
      if (gap < 14) run.close();
    }
    return false;
  },

  hit(run, g, hit) {
    const { t } = run;
    const p = hit.power;
    if (hit.side === "hurt") {
      const send = (i: number, k: number, lead: number, speed: number) => {
        const lane = laneAt(g, i);
        if (!lane) return;
        // Grass is no refuge from someone's gift: the lane turns into road for it.
        const way = lane.v ? (lane.v > 0 ? 1 : -1) : run.random() < 0.5 ? -1 : 1;
        if (!lane.v) lane.v = way * 210;
        lane.v = way * Math.min(560, Math.max(Math.abs(lane.v), speed));
        const h = CAR_HALF[k] as number;
        // It comes in from the edge of the screen, and shoves what's in its way off the road.
        const x = way > 0 ? -h - lead : FIELD_W + h + lead;
        lane.cars = lane.cars.filter((car) => car.by || Math.abs(car.x - x) > car.h + h + 40);
        lane.cars.push({ x, h, k, by: hit.by });
      };
      const at = g.lane + (laneAt(g, g.lane)?.v ? 0 : 1);
      switch (hit.tier) {
        case 0:
          send(at + 1, 0, 0, 260 * p);
          break;
        case 1:
          send(at, 1, 0, 340 * p);
          send(at + 1, 2, 60, 300 * p);
          break;
        case 2:
          for (let i = 0; i < 3; i++) send(at + i, 3, i * 110, (400 - i * 30) * p);
          break;
        case 3:
          for (let i = -1; i <= 2; i++) send(at + i, 4, (i + 1) * 90, 310 * p);
          break;
        case 4:
          for (let i = -1; i <= 3; i++) for (let j = 0; j < 2; j++) send(at + i, 4, j * 430 + Math.abs(i) * 60, 360 * p);
          run.addScore(-Math.round(3 * p));
          break;
      }
      return;
    }
    switch (hit.tier) {
      case 0:
        run.addScore(1);
        break;
      case 1:
        g.stop = Math.min(Math.max(t, g.stop) + seconds(4 * p), t + seconds(15));
        // Nobody's run over by a car that's only just pulling away.
        g.safe = g.stop + seconds(1);
        // They brake short of the crossing it's standing at.
        for (const lane of g.lanes) {
          if (lane.i < g.lane - 1 || lane.i > g.lane + 8) continue;
          for (const car of lane.cars) {
            const room = car.h + BODY + 24;
            if (!car.by && Math.abs(car.x - g.x) < room) car.x = g.x + (lane.v > 0 ? -room : room);
          }
        }
        break;
      case 2:
        g.helmet = 1;
        g.helmetTill = t + seconds(12 * p);
        run.addScore(Math.round(2 * p));
        break;
      case 3:
        g.bridge = Math.min(Math.max(t, g.bridge) + seconds(2.4 * p), t + seconds(6));
        g.safe = g.bridge + seconds(1.2);
        break;
      case 4:
        g.holiday = t + seconds(7 * Math.min(1.7, p));
        g.stop = g.holiday;
        for (const lane of g.lanes) lane.cars = [];
        g.helmet = 1;
        g.helmetTill = g.holiday + seconds(4);
        run.addScore(Math.round(5 * p));
        break;
    }
  },
};

function hop(g: Capivara, by: number, t: number, ticks: number): void {
  g.from = g.lane;
  g.lane += by;
  g.landAt = t + ticks;
}
