import {
  ARCADE_HZ,
  CAR_HALF,
  DISH_H,
  goalHalf,
  GOAL,
  ICE_H,
  ICE_W,
  LANE_H,
  stackHeight,
  type ArcadeState,
  type Capivara,
  type Garcom,
  type Goleiro,
  type Lava,
  type Pinguim,
} from "@tik-live/shared";
import type { Pen } from "./pen";

/** The window the game plays in, stage px, and where its ground is. */
export const WORLD = { top: 456, bottom: 1066, ground: 1056 } as const;
const CX = 540;
const DISH_SPRITE = ["dish-0", "dish-1", "dish-2", "dish-3", "dish-4", "dish-5", "dish-6"] as const;
const CAR_SPRITE = ["car-0", "car-1", "car-2", "car-3", "car-4"] as const;

/** What the drawing keeps between frames that the game doesn't know about: cameras and labels. */
export interface View {
  t: number;
  dt: number;
  cam: number;
  zoom: number;
  /** A new run: cameras jump instead of gliding. */
  fresh: boolean;
  /** Writes `name` over a sprite, at x, y. */
  tag(name: string, x: number, y: number, scale?: number): void;
}

function glide(v: View, from: number, to: number, speed: number): number {
  return v.fresh ? to : from + (to - from) * Math.min(1, v.dt * speed);
}

function headOf(s: ArcadeState, danger: boolean): string {
  return `head-${s.mode}-${s.phase === "over" ? "dead" : danger || s.panic > 0.45 ? "panic" : "ok"}`;
}

export function drawWorld(p: Pen, s: ArcadeState, v: View): void {
  const t = s.tick - s.startedAt;
  const g = s.g as unknown;
  if (s.kind === "garcom") drawGarcom(p, s, g as Garcom, v, t);
  else if (s.kind === "pinguim") drawPinguim(p, s, g as Pinguim, v, t);
  else if (s.kind === "lava") drawLava(p, s, g as Lava, v, t);
  else if (s.kind === "capivara") drawCapivara(p, s, g as Capivara, v, t);
  else drawGoleiro(p, s, g as Goleiro, v, t);
}

// ---- the waiter -------------------------------------------------------------------

/** Where dish `i` sits: calls back with stage x, y, turn and scale. Used to draw the stack and to smash it. */
export function eachDish(g: Garcom, zoom: number, put: (sprite: string, x: number, y: number, turn: number, scale: number) => void): void {
  const h = Math.max(1, stackHeight(g));
  let y = 0;
  const base = WORLD.ground - 216 * zoom;
  for (let i = 0; i < g.items.length; i++) {
    const k = g.items[i] as number;
    const tall = DISH_H[k] as number;
    const mid = y + tall / 2;
    const x = g.lean * mid + g.bend * mid * (mid / h);
    put(DISH_SPRITE[k] as string, CX + (g.x - CX) * 1 + (x + (g.off[i] ?? 0)) * zoom, base - mid * zoom, g.lean + (2 * g.bend * mid) / h, zoom);
    y += tall;
  }
}

function drawGarcom(p: Pen, s: ArcadeState, g: Garcom, v: View, t: number): void {
  const h = stackHeight(g);
  v.zoom = glide(v, v.zoom, Math.max(0.36, Math.min(1, 560 / (h + 330))), 1.6);
  const z = v.zoom;
  const x = g.x;
  const run = Math.min(1, Math.abs(g.vx) / 260);
  const bob = Math.abs(Math.sin(v.t * 13)) * run * 7 * z;
  p.put("shadow", x, WORLD.ground + 2, 1.4 * z, 0.6 * z);
  if (t < g.slip) p.put("banana", x + 50 * z, WORLD.ground - 10, 1);
  p.put("waiter", x, WORLD.ground - 72 * z - bob, z, z, t < g.slip ? 0.3 * Math.sign(g.vx || 1) : Math.max(-0.14, Math.min(0.14, g.vx / 3_000)));
  p.put(headOf(s, Math.abs(g.lean) > 0.13), x, WORLD.ground - 162 * z - bob, 0.86 * z);
  if (s.phase === "over") return;
  if (t < g.ninja || t < g.hand || t < g.glue) p.put("glow", x + g.lean * h * 0.5 * z, WORLD.ground - (216 + h / 2) * z, (t < g.ninja ? 1.4 : 1) * z, Math.max(0.8, h / 190) * z, 0, 0.5 + 0.2 * Math.sin(v.t * 9));
  if (t < g.tray) p.put("dish-0", x, WORLD.ground - 214 * z, 2.1 * z, 1.3 * z, g.lean * 0.4);
  eachDish(g, z, (sprite, dx, dy, turn, scale) => p.put(sprite, dx, dy - bob, scale, scale, turn));
  const topX = x + (g.lean * h + g.bend * h) * z;
  const topY = WORLD.ground - (216 + h) * z;
  if (t < g.cat) p.put("cat", topX, topY - 36 * Math.max(0.6, z), g.catSide * Math.max(0.62, z), Math.max(0.62, z), g.lean + Math.sin(v.t * 10) * 0.08);
  if (t < g.hand) p.put("hand", topX - 76 * z, topY + h * 0.35 * z, Math.max(0.7, z), Math.max(0.7, z), Math.sin(v.t * 4) * 0.05);
  if (t < g.flies) for (let i = 0; i < g.flyN; i++) p.put("fly", x + Math.sin(v.t * (3.1 + i) + i * 2) * 90 * z, WORLD.ground - 175 * z + Math.cos(v.t * (4.3 + i) + i) * 44 * z, 1, 1 + Math.sin(v.t * 60) * 0.18);
}

// ---- the penguins -----------------------------------------------------------------

export function cellX(c: number): number {
  return (c % ICE_W) * 60 + 30;
}
export function cellY(c: number): number {
  return WORLD.ground - 14 - Math.floor(c / ICE_W) * 60 - 30;
}

function drawPinguim(p: Pen, s: ArcadeState, g: Pinguim, v: View, t: number): void {
  for (let c = 0; c < ICE_W * ICE_H; c++) {
    const ice = g.ice[c] as number;
    p.put(ice === 2 ? "ice-2" : ice === 1 ? "ice-1" : "ice-0", cellX(c), cellY(c), 1.004, 1.004);
  }
  if (t < g.solid) p.put("glow", CX, WORLD.ground - 290, 5, 3, 0, 0.35 + 0.1 * Math.sin(v.t * 6));
  if (g.orca) p.put("shadow", cellX(g.orca.c), cellY(g.orca.c), 1.6, 3.2, 0, 0.9);
  p.put("fish", cellX(g.fish), cellY(g.fish) + Math.sin(v.t * 5) * 5, 0.86, 0.86, Math.sin(v.t * 3) * 0.14);
  for (const seal of g.seals) {
    p.put("seal", cellX(seal.c), cellY(seal.c) - 12, 0.82, 0.82 + Math.sin(v.t * 6) * 0.03);
    v.tag(seal.by, cellX(seal.c), cellY(seal.c) - 58, 0.8);
  }
  // Each penguin slides from its cell to the next one's; drawn back to front so the near ones overlap.
  const k = s.phase === "play" ? Math.max(0, Math.min(1, 1 - (g.moveAt - t) / g.every)) : 1;
  for (let i = g.body.length - 1; i >= 0; i--) {
    const c = g.body[i] as number;
    const from = i === g.body.length - 1 ? c : i === 0 ? g.from : (g.body[i + 1] as number);
    const x = cellX(from) + (cellX(c) - cellX(from)) * k;
    const y = cellY(from) + (cellY(c) - cellY(from)) * k;
    const waddle = Math.sin(v.t * 14 + i * 1.7);
    if (i === 0) {
      p.put("penguin", x, y - 14, 0.94, 0.94, waddle * 0.09);
      p.put(headOf(s, t < g.storm), x, y - 48, 0.6, 0.6, waddle * 0.07);
    } else p.put(i % 3 === 0 ? "penguin-red" : i % 3 === 1 ? "penguin" : "penguin-green", x, y - 14, 0.78, 0.78, waddle * 0.13);
  }
  if (t < g.storm) for (let i = 0; i < 46; i++) p.put("snow", ((i * 173 + v.t * (900 + (i % 5) * 160)) % 1_160) - 40, WORLD.top + ((i * 97 + v.t * 210) % 600), 1 + (i % 3) * 0.4, 0.6, 0, 0.9);
}

// ---- the lava ---------------------------------------------------------------------

function drawLava(p: Pen, s: ArcadeState, g: Lava, v: View, t: number): void {
  const goal = Math.max(g.y - 250, Math.min(g.y - 130, g.lava - 40));
  // A rocket outruns a gliding camera: it never gets up behind the score and the names.
  v.cam = Math.max(glide(v, v.cam, goal, 5), g.y - 300);
  const Y = (y: number) => WORLD.ground - (y - v.cam);
  for (const ledge of g.ledges) {
    const y = Y(ledge.y);
    if (y < WORLD.top - 60 || y > WORLD.ground + 80) continue;
    const shake = ledge.breakAt ? Math.sin(v.t * 70 + ledge.id) * 4 : 0;
    p.put(ledge.breakAt ? "ledge-broken" : ledge.v ? "ledge-moving" : "ledge", ledge.x + shake, y + 26, ledge.w / 216, 1);
  }
  const x = g.x;
  const y = Y(g.y);
  if (t < g.fly && g.rocket) {
    p.put("flame", x, y + 88, 1.3, 1.2 + Math.sin(v.t * 50) * 0.2);
    p.put("rocket", x, y - 40, 1);
    p.put(headOf(s, false), x, y - 62, 0.62);
  } else {
    const air = g.on < 0;
    if (t < g.fly) for (const k of [-1, 1]) p.put("flame", x + k * 34, y + 14, 0.6, 0.9 + Math.sin(v.t * 50 + k) * 0.2);
    const stretch = air ? 1 + Math.min(0.14, Math.abs(g.vy) / 6_000) : 1 + Math.sin(v.t * 8) * 0.03;
    const turn = air ? Math.max(-0.35, Math.min(0.35, g.vx / 1_600)) : 0;
    p.put("climber", x, y - 40 * stretch, 0.9, 0.9 * stretch, turn);
    p.put(headOf(s, g.y - g.lava < 150), x + turn * 60, y - 110 * stretch, 0.8, 0.8, turn);
  }
  for (const m of g.meteors) {
    p.put("meteor", m.x, Y(m.y), 1, 1, v.t * 7);
    v.tag(m.by, m.x, Y(m.y) - 84);
  }
  if (t < g.rain) for (let i = 0; i < 36; i++) p.put("rain", (i * 131) % 1_080, WORLD.top + ((i * 71 + v.t * 1_300) % 620), 1, 1, 0.12, 0.8);
  const lava = Y(g.lava) + Math.sin(v.t * 2.2) * 5;
  const drift = (v.t * 46) % 90;
  if (lava < WORLD.bottom + 60) {
    p.fill("lava-fill", -10, lava + 24, 1_100, Math.max(0, WORLD.bottom - lava));
    p.fill("lava-deep", -10, lava + 90, 1_100, Math.max(0, WORLD.bottom - lava - 60));
    for (let i = 0; i < 3; i++) p.put("lava-top", i * 540 - drift + 180, lava + 8);
  }
}

// ---- the capybara -----------------------------------------------------------------

function drawCapivara(p: Pen, s: ArcadeState, g: Capivara, v: View, t: number): void {
  const hop = Math.max(0, Math.min(1, 1 - (g.landAt - t) / 11));
  const at = g.from + (g.lane - g.from) * (g.landAt > t ? hop : 1);
  v.cam = glide(v, v.cam, at * LANE_H - 118, 6);
  const Y = (lane: number) => WORLD.ground - (lane * LANE_H - v.cam) - LANE_H / 2;
  const first = Math.floor(v.cam / LANE_H) - 1;
  for (let i = first; i < first + 10; i++) {
    const lane = g.lanes.find((l) => l.i === i);
    for (const x of [270, 810]) p.put(lane?.v ? "road" : "curb", x, Y(i));
  }
  // Far lanes first, so a near truck covers a far one's shadow.
  for (let i = g.lanes.length - 1; i >= 0; i--) {
    const lane = g.lanes[i] as (typeof g.lanes)[number];
    const y = Y(lane.i);
    if (y < WORLD.top - 60 || y > WORLD.bottom + 60) continue;
    for (const car of lane.cars) {
      if (car.x < -260 || car.x > 1_340) continue;
      p.put("shadow", car.x, y + 28, ((CAR_HALF[car.k] as number) * 2.1) / 120, 0.7);
      p.put(CAR_SPRITE[car.k] as string, car.x, y - 4 + Math.sin(v.t * 30 + car.x * 0.05) * 1.2, lane.v > 0 ? 1 : -1, 1);
      if (car.by) v.tag(car.by, Math.max(120, Math.min(960, car.x)), y - 48);
    }
    if (lane.i === g.lane + 1 && t < g.stop) p.put("light", 1_010, y, 0.85);
  }
  const y = Y(at) - Math.sin(hop * Math.PI) * (g.landAt > t ? 34 : 0);
  if (t < g.bridge) p.put("glow", g.x, y, 1.1, 1.1, 0, 0.9);
  if (t < g.safe && t >= g.bridge && Math.floor(v.t * 12) % 2) return;
  const flat = s.phase === "over" ? 0.4 : 1;
  p.put("shadow", g.x, Y(at) + 32, 0.95, 0.5);
  p.put("capybara", g.x, y - 6 + (1 - flat) * 30, 1, flat);
  p.put(headOf(s, g.waited > ARCADE_HZ * 2), g.x - 14, y - 66 + (1 - flat) * 60, 0.62, 0.62, Math.sin(v.t * 6) * 0.06);
  if (g.helmet) p.put("helmet", g.x - 14, y - 98, 0.9);
}

// ---- the keeper -------------------------------------------------------------------

function drawGoleiro(p: Pen, s: ArcadeState, g: Goleiro, v: View, t: number): void {
  const Y = (y: number) => WORLD.ground - y;
  const half = goalHalf(g, t);
  v.zoom = glide(v, v.zoom, half / ((GOAL.right - GOAL.left) / 2), 8);
  p.put("net", CX, Y((GOAL.top + GOAL.ground) / 2 + 6), v.zoom, 0.98);
  if (t < g.wall) {
    for (let j = 0; j < 6; j++) for (let i = 0; i < 7; i++) p.put("brick", GOAL.left + 48 + i * 116 - (j % 2) * 40, Y(GOAL.ground + 30 + j * 58), 0.98, 0.98, 0, 0.93);
  }
  // Balls that are in: behind the keeper.
  for (const b of g.balls) if (b.end === 2) p.put(b.by ? "ball-gift" : "ball", b.x, Y(b.y) + Math.min(60, (t - b.lands) * 3), 0.6, 0.6, v.t * 3);
  const lean = g.dive ? Math.sign(g.vx) * 1.15 : Math.max(-0.2, Math.min(0.2, g.vx / 2_600));
  const ky = Y(g.y) - 76;
  const size = 1.12;
  p.put("shadow", g.x, Y(GOAL.ground) + 6, 1.5, 0.6);
  const sin = Math.sin(lean);
  const cos = Math.cos(lean);
  const around = (sprite: string, dx: number, dy: number, scale: number) => p.put(sprite, g.x + dx * cos - dy * sin, ky + dx * sin + dy * cos, scale, Math.abs(scale), lean);
  const big = t < g.gloves ? 1.75 : 0.95;
  p.put("keeper", g.x, ky, size, size, lean);
  around(headOf(s, g.goals >= 2), 0, -88, 0.82);
  around("glove", -78, -62, -big);
  around("glove", 78, -62, big);
  for (let i = 0; i < g.back; i++) p.put("defender", CX + (i % 2 ? 1 : -1) * (150 + Math.floor(i / 2) * 120), Y(GOAL.ground) - 70 + Math.sin(v.t * 7 + i) * 6, 0.8);
  // Coming from us to the goal: big and near, then small.
  for (const b of g.balls) {
    if (b.end === 2 || t < b.at) continue;
    let x: number;
    let y: number;
    let scale: number;
    if (b.end) {
      const k = t - b.lands;
      x = b.x + (b.x - g.x) * k * 0.12;
      y = Y(b.y) - k * 9 + k * k * 0.5;
      scale = 0.62 + k * 0.012;
    } else {
      const k = (t - b.at) / (b.lands - b.at);
      x = b.x0 + (b.x - b.x0) * k + b.curl * 4 * k * (1 - k);
      y = WORLD.bottom + 40 + (Y(b.y) - WORLD.bottom - 40) * k - 210 * 4 * k * (1 - k) * 0.35;
      scale = 1.5 - 0.88 * k;
    }
    p.put(b.by ? "ball-gift" : "ball", x, y, scale, scale, v.t * 9);
    if (b.by && !b.end) v.tag(b.by, x, y - 62 * scale - 14);
  }
}
