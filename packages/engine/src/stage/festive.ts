import { Spring, SPRINGS } from "../anim/spring";
import type { Program, QuadGeometry } from "../gl/gl";
import { BLACK, RED, WHITE, type Canvas2D } from "../text/kit";
import { print } from "../text/outfits";
import { TextSprite } from "../text/sprites";
import { STAGE_HEIGHT, STAGE_WIDTH } from "./atmosphere";
import { FESTIVE_FRAGMENT, FESTIVE_VERTEX } from "./festive-shaders";
import type { Frame, Layer, StageContext } from "./layer";

const FLAKES = 90;
/** The host's speaker frame, in body radii: the string goes around it, wherever the host is. */
const RING = 1.98;
const RING_BULBS = 22;
const WIRE = 0;
const BULB = 1;
const FLAKE = 2;
const TAU = Math.PI * 2;
const FLOATS = 4;

/** The hat's sheet, around a body of radius 100 like the outfits gifts put on. */
const HAT = { width: 340, height: 250, x: 170, y: 215 } as const;

/** Each piece: where and how it turns (a), then its kind, ink, phase and size, negative when it's placed around the host (b). */
class Pieces {
  readonly a: number[] = [];
  readonly b: number[] = [];

  add(x: number, y: number, angle: number, length: number, kind: number, ink: number, phase: number, size: number): void {
    this.a.push(x, y, angle, length);
    this.b.push(kind, ink, phase, size);
  }

  get count(): number {
    return this.a.length / FLOATS;
  }
}

/** A string of lights through these points; the bulbs hang `out` from the wire. */
function string(pieces: Pieces, points: ReadonlyArray<readonly [number, number]>, every: number, first: number, size: number, turn: (i: number) => number, ring = false): number {
  let ink = first;
  const sign = ring ? -1 : 1;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1] as readonly [number, number];
    const [x1, y1] = points[i] as readonly [number, number];
    pieces.add((x0 + x1) / 2, (y0 + y1) / 2, Math.atan2(y1 - y0, x1 - x0), Math.hypot(x1 - x0, y1 - y0), WIRE, 0, 0, sign);
  }
  for (let i = Math.floor(every / 2); i < points.length; i += every) {
    const [x, y] = points[i] as readonly [number, number];
    pieces.add(x, y, turn(i), 0, BULB, ink % 4, ink * 1.7, size * sign);
    ink++;
  }
  return ink;
}

function lights(): Pieces {
  const pieces = new Pieces();
  let ink = 0;
  // Hung from the corners of the top boxes, over the title.
  for (let k = 0; k < 3; k++) {
    const points = Array.from({ length: 19 }, (_, i) => {
      const p = i / 18;
      return [k * 360 + p * 360, 14 + 70 * 4 * p * (1 - p)] as const;
    });
    ink = string(pieces, points, 3, ink, 27, () => 0);
  }
  // Down both edges, in the margin no card uses.
  for (const side of [-1, 1]) {
    const points = Array.from({ length: 85 }, (_, i) => [side < 0 ? 13 + Math.sin(i * 0.55) * 6 : 1067 + Math.sin(i * 0.55) * 6, 206 + i * 20] as const);
    ink = string(pieces, points, 5, ink, 25, (i) => (side < 0 ? -1 : 1) * (Math.PI / 2 - 0.35 * Math.sin(i)));
  }
  // Around the host's own speaker, in body radii.
  const steps = RING_BULBS * 3;
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * TAU - Math.PI / 2;
    return [Math.cos(a) * RING, Math.sin(a) * RING] as const;
  });
  string(pieces, points, 3, ink, 27, (i) => (i / steps) * TAU + Math.PI, true);
  return pieces;
}

function snow(random: () => number): Pieces {
  const pieces = new Pieces();
  for (let i = 0; i < FLAKES; i++) {
    // Near ones are bigger and fall faster.
    const near = random() ** 2;
    pieces.add(random() * STAGE_WIDTH, random() * 2000, 0, 48 + near * 75, FLAKE, 0, random() * TAU, 10 + near * 19);
  }
  return pieces;
}

/** The Santa hat, printed like the other outfits: flat inks with a black line around them. */
function drawHat(ctx: Canvas2D): void {
  ctx.translate(HAT.x, HAT.y);
  ctx.lineWidth = 7;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = BLACK;
  // The cone, folded over to the right; it stays between the cards beside the host.
  print(ctx, RED, () => {
    ctx.moveTo(-84, -68);
    ctx.bezierCurveTo(-84, -140, -48, -192, 4, -190);
    ctx.bezierCurveTo(52, -188, 86, -160, 92, -118);
    ctx.lineTo(62, -116);
    ctx.quadraticCurveTo(80, -92, 84, -68);
    ctx.closePath();
  });
  // Its folds.
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(62, -116);
  ctx.quadraticCurveTo(48, -138, 18, -142);
  ctx.moveTo(-50, -112);
  ctx.quadraticCurveTo(-44, -140, -24, -154);
  ctx.stroke();
  ctx.lineWidth = 7;
  const tuft = (bumps: ReadonlyArray<readonly [number, number, number]>) => {
    // One outline around all the bumps: every line first, then the wool over them.
    for (const [x, y, r] of bumps) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = WHITE;
    for (const [x, y, r] of bumps) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
  };
  // The pompom.
  tuft(Array.from({ length: 8 }, (_, i) => [80 + Math.cos((i / 8) * TAU) * 12, -112 + Math.sin((i / 8) * TAU) * 12, 12] as const));
  // The band follows the head and stays over the eyebrows.
  tuft(Array.from({ length: 9 }, (_, i) => {
    const p = i / 4 - 1;
    return [p * 88, -80 + p * p * 22, i % 2 ? 21 : 19] as const;
  }));
}

/**
 * The show dressed up for Christmas (ADR-0056): lights on the wall and
 * around the host's speaker, light snow in front of them, and a Santa hat.
 * The wall's part draws right over the wall, behind everything else, so it
 * never covers a face, a card, a game or the AI notice.
 */
export class FestiveLayer implements Layer {
  /** Drawn right after the character, under what gifts put on it. */
  readonly hat: Layer = { update: () => {}, draw: () => this.ctx.drawSprite(this.sprite) };
  private readonly program: Program | null;
  private readonly lights: QuadGeometry;
  private readonly snow: QuadGeometry;
  private readonly bulbs: number;
  private readonly sprite: TextSprite;
  private readonly level = new Spring(0, SPRINGS.gentle);
  private on = false;
  private dressedUntil = -1;
  private worn = false;

  constructor(
    private readonly ctx: StageContext,
    random: () => number,
  ) {
    this.program = ctx.program("festive", FESTIVE_VERTEX, FESTIVE_FRAGMENT);
    const strings = lights();
    this.bulbs = strings.count;
    this.lights = this.geometry(strings);
    this.snow = this.geometry(snow(random));
    this.sprite = new TextSprite(ctx.gl);
  }

  set(on: boolean): void {
    this.on = on;
    this.level.target = on ? 1 : 0;
  }

  /** A gift's outfit is on until then (-1: none); the hat comes back after it. */
  wear(until: number): void {
    this.dressedUntil = until;
  }

  update(dt: number, f: Frame): void {
    this.level.step(dt);
    const s = this.sprite;
    const worn = this.on && f.t >= this.dressedUntil;
    if (worn && !this.worn) {
      // Dropped on from above, like any outfit.
      s.offsetY.snap(-260);
      s.offsetY.target = 0;
    }
    this.worn = worn;
    s.opacity.target = worn ? 1 : 0;
    const k = (f.orbAlpha > 0.5 ? f.orbR : f.restR * 0.7) / 100;
    s.width = HAT.width * k;
    s.height = HAT.height * k;
    s.x = f.orbX - HAT.x * k;
    s.y = f.orbY - HAT.y * k;
    s.update(dt, f.t);
  }

  draw(f: Frame): void {
    const level = Math.max(0, Math.min(1, this.level.value));
    if (!this.program || level < 0.01) return;
    this.program
      .use()
      .v2("u_res", STAGE_WIDTH, STAGE_HEIGHT)
      .f("u_time", f.t)
      .f("u_level", level)
      .v4("u_host", STAGE_WIDTH / 2, f.restY, f.restR, f.characterMix);
    this.lights.draw(this.bulbs);
    // A slow machine gets fewer flakes, like the other particles.
    this.snow.draw(Math.max(2, Math.round(FLAKES * f.moteFraction)));
  }

  repaint(scale: number): void {
    this.sprite.draw(HAT.width, HAT.height, scale * 1.8, drawHat);
  }

  private geometry(pieces: Pieces): QuadGeometry {
    const quad = this.ctx.gl.quad();
    quad.attachInstances(1, FLOATS, new Float32Array(pieces.a));
    quad.attachInstances(2, FLOATS, new Float32Array(pieces.b));
    return quad;
  }
}
