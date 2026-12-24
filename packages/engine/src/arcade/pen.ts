import type { Program, QuadGeometry, Texture } from "../gl/gl";
import type { StageContext } from "../stage/layer";
import type { Canvas2D } from "../text/kit";

/**
 * Draws the arcade's worlds (ADR-0053): every sprite is painted once with
 * Canvas2D into one atlas, then thrown at the GPU in a single instanced
 * call, turned, stretched and flipped as each game asks. Nothing here
 * allocates per frame.
 */
const VERTEX = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_rect;  // center x, y, width, height (stage px; a negative width flips)
layout(location = 2) in vec4 a_uv;
layout(location = 3) in vec4 a_fx;    // sine, cosine, opacity, white flash
out vec2 v_uv;
out vec2 v_fx;
void main() {
  vec2 p = (a_corner - 0.5) * a_rect.zw;
  p = vec2(p.x * a_fx.y - p.y * a_fx.x, p.x * a_fx.x + p.y * a_fx.y) + a_rect.xy;
  gl_Position = vec4(p.x / 540.0 - 1.0, 1.0 - p.y / 960.0, 0.0, 1.0);
  v_uv = a_uv.xy + a_corner * a_uv.zw;
  v_fx = a_fx.zw;
}`;
const FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec2 v_fx;
out vec4 o;
uniform sampler2D u_tex;
void main() {
  vec4 c = texture(u_tex, v_uv);
  o = vec4(mix(c.rgb, vec3(c.a), v_fx.y), c.a) * v_fx.x;
}`;

const MAX = 700;
const GUTTER = 3;

export type Paint = (ctx: Canvas2D, w: number, h: number) => void;

function canvasOf(size: number): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Canvas2D } {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(size, size);
    return { canvas, ctx: canvas.getContext("2d") as OffscreenCanvasRenderingContext2D };
  }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return { canvas, ctx: canvas.getContext("2d") as CanvasRenderingContext2D };
}

/** Where a sprite sits in the atlas, and how big it was painted. */
interface Spot {
  u: number;
  v: number;
  du: number;
  dv: number;
  w: number;
  h: number;
}

export class Atlas {
  readonly texture: Texture;
  readonly spots = new Map<string, Spot>();
  private readonly surface: ReturnType<typeof canvasOf>;
  private x = GUTTER;
  private y = GUTTER;
  private row = 0;

  constructor(
    ctx: StageContext,
    private readonly size: number,
  ) {
    this.surface = canvasOf(size);
    this.texture = ctx.gl.texture();
  }

  /** Paints a sprite `w` × `h` into the next free spot. */
  add(name: string, w: number, h: number, paint: Paint): void {
    if (this.x + w + GUTTER > this.size) {
      this.x = GUTTER;
      this.y += this.row + GUTTER;
      this.row = 0;
    }
    if (this.y + h + GUTTER > this.size) throw new Error(`arcade atlas is full at "${name}"`);
    const { ctx } = this.surface;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    paint(ctx, w, h);
    ctx.restore();
    this.spots.set(name, { u: this.x / this.size, v: this.y / this.size, du: w / this.size, dv: h / this.size, w, h });
    this.x += w + GUTTER;
    this.row = Math.max(this.row, h);
  }

  upload(): void {
    this.texture.upload(this.surface.canvas, this.size, this.size);
  }

  /** Repaints a sprite's spot (a name tag taken over by someone else). */
  repaint(name: string, paint: Paint): void {
    const spot = this.spots.get(name);
    if (!spot) return;
    const { ctx } = this.surface;
    ctx.save();
    ctx.translate(spot.u * this.size, spot.v * this.size);
    ctx.clearRect(0, 0, spot.w, spot.h);
    ctx.beginPath();
    ctx.rect(0, 0, spot.w, spot.h);
    ctx.clip();
    paint(ctx, spot.w, spot.h);
    ctx.restore();
  }
}

export class Pen {
  private readonly program: Program | null;
  private readonly quads: QuadGeometry;
  private readonly rects = new Float32Array(MAX * 4);
  private readonly uvs = new Float32Array(MAX * 4);
  private readonly fx = new Float32Array(MAX * 4);
  private count = 0;
  /** Added to every sprite's place: the screen shaking. */
  dx = 0;
  dy = 0;

  constructor(
    ctx: StageContext,
    private readonly atlas: Atlas,
  ) {
    this.program = ctx.program("arcade", VERTEX, FRAGMENT);
    this.quads = ctx.gl.quad();
    this.quads.attachInstances(1, 4, this.rects);
    this.quads.attachInstances(2, 4, this.uvs);
    this.quads.attachInstances(3, 4, this.fx);
  }

  /** A sprite centered at x, y. `sx` and `sy` stretch it (a negative `sx` flips it); `turn` is in radians, clockwise. */
  put(name: string, x: number, y: number, sx = 1, sy = Math.abs(sx), turn = 0, alpha = 1, flash = 0): void {
    const spot = this.atlas.spots.get(name);
    if (!spot || this.count >= MAX || alpha <= 0.004) return;
    const i = this.count++ * 4;
    this.rects[i] = x + this.dx;
    this.rects[i + 1] = y + this.dy;
    this.rects[i + 2] = spot.w * sx;
    this.rects[i + 3] = spot.h * sy;
    this.uvs[i] = spot.u;
    this.uvs[i + 1] = spot.v;
    this.uvs[i + 2] = spot.du;
    this.uvs[i + 3] = spot.dv;
    this.fx[i] = Math.sin(turn);
    this.fx[i + 1] = Math.cos(turn);
    this.fx[i + 2] = alpha;
    this.fx[i + 3] = flash;
  }

  /** The same, given the box it must fill. */
  fill(name: string, x: number, y: number, w: number, h: number, alpha = 1): void {
    const spot = this.atlas.spots.get(name);
    if (spot) this.put(name, x + w / 2, y + h / 2, w / spot.w, h / spot.h, 0, alpha);
  }

  flush(): void {
    if (!this.count || !this.program) return;
    const n = this.count * 4;
    this.quads.updateInstances(1, 0, n);
    this.quads.updateInstances(2, 0, n);
    this.quads.updateInstances(3, 0, n);
    this.atlas.texture.bind(0);
    this.program.use().i("u_tex", 0);
    this.quads.draw(this.count);
    this.count = 0;
  }
}
