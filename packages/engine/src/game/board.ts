import { Spring } from "../anim/spring";
import type { Program } from "../gl/gl";
import type { StageContext } from "../stage/layer";
import { BLACK, type Canvas2D, fat, paper, slim } from "../text/kit";
import { measureWith, TextSprite } from "../text/sprites";
import { easeOutBack, ellipsize, fitText, type FittedText } from "./model";

/**
 * What a game's board is made of (ADR-0052): printed pieces pasted on the
 * paredão. A board is laid out once per content change; every piece is
 * painted with Canvas2D into one shared sheet, and each frame only moves,
 * turns, crops and shades the pieces. One program draws them all, so a board
 * costs the same on a software rasterizer however lively it is.
 */

/** The board's part of the stage: under the folded side panels, above the caption (ADR-0050). */
export const LEFT = 48;
export const RIGHT = 1080 - 48;
export const WIDTH = RIGHT - LEFT;
export const CENTER = 540;
export const HEAD = 456;
export const TOP = 556;
/** Where the play area ends and the strip with what to type starts. */
export const BOTTOM = 1104;
export const FOOT = 1156;

const PRINT_VERTEX = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
uniform vec2 u_res;
uniform vec4 u_rect;  // x, y, w, h of the part shown, before turning
uniform vec4 u_turn;  // center x, y; cos, sin
uniform vec4 u_uv;
out vec2 v_uv;
out vec2 v_at;
void main() {
  vec2 p = u_rect.xy + a_corner * u_rect.zw - u_turn.xy;
  p = vec2(p.x * u_turn.z - p.y * u_turn.w, p.x * u_turn.w + p.y * u_turn.z) + u_turn.xy;
  v_uv = u_uv.xy + a_corner * u_uv.zw;
  v_at = a_corner;
  gl_Position = vec4(p.x / u_res.x * 2.0 - 1.0, 1.0 - p.y / u_res.y * 2.0, 0.0, 1.0);
}`;

const PRINT_FRAGMENT = /* glsl */ `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec2 v_at;
out vec4 o;
uniform sampler2D u_tex;
uniform vec4 u_look;  // opacity, light, flash, how much the bottom edge still curls
void main() {
  vec4 c = texture(u_tex, v_uv);
  float curl = u_look.w * smoothstep(0.86, 1.0, v_at.y);
  c.rgb *= u_look.y * (1.0 - 0.55 * curl);
  c.rgb = mix(c.rgb, vec3(c.a), u_look.z);
  o = c * u_look.x;
}`;

/** A painted thing on the shared sheet; pieces show it. */
export interface Art {
  w: number;
  h: number;
  bleed: number;
  paint: (ctx: Canvas2D) => void;
  /** Where it landed on the sheet, stage px. */
  u: number;
  v: number;
}

/**
 * How a piece arrives. "unroll": pasted from the top down, like a poster.
 * "slam": thrown on from the viewer, and the wall takes the hit. "drop":
 * falls in and settles. "left"/"right"/"up": slides in from that edge.
 */
export type Enter = "unroll" | "slam" | "drop" | "left" | "right" | "up" | "pop" | "cut";

/** Moves a piece each frame. `age` counts from the piece's own entrance. Must not allocate. */
export type Motion = (p: Piece, t: number, age: number) => void;

export interface PieceOptions {
  /** Which moment of the round it belongs to (Board.since), and the delay after it. */
  since?: number;
  at?: number;
  enter?: Enter;
  /** Resting turn, radians. */
  rot?: number;
  move?: Motion;
  /** How hard a slam hits the wall. */
  weight?: number;
}

export class Piece {
  art: Art | null = null;
  label: Label | null = null;
  align = 0;
  x = 0;
  y = 0;
  w = 0;
  h = 0;
  rot = 0;
  start = 0;
  enter: Enter = "cut";
  weight = 1;
  move: Motion | null = null;
  landed = false;
  // This frame, reset before every update.
  dx = 0;
  dy = 0;
  sx = 1;
  sy = 1;
  turn = 0;
  alpha = 1;
  /** Below 1 the piece stands in the dark. */
  light = 1;
  /** Toward white: a hit, a flash of a camera. */
  flash = 0;
  curl = 0;
  /** The part that shows, 0..1 of the body. */
  x0 = 0;
  y0 = 0;
  x1 = 1;
  y1 = 1;
}

export interface LabelStyle {
  size: number;
  face?: "fat" | "slim";
  ink?: string;
  /** The second part's ink. */
  rest?: string;
  /** A slip of paper behind it. */
  paper?: string;
  /** A thick edge around the letters, for text over anything. */
  edge?: number;
  maxWidth?: number;
}

/** One live line in its own small texture, repainted only when its text changes. */
export class Label {
  readonly sprite: TextSprite;
  /** Its body: the slip, or the text. */
  w = 0;
  h = 0;
  changedAt = -10;
  private key = "";
  private a = "";
  private b = "";
  private style: LabelStyle = { size: 40 };
  readonly bleed = 14;

  constructor(ctx: StageContext) {
    this.sprite = new TextSprite(ctx.gl);
  }

  get empty(): boolean {
    return !this.a && !this.b;
  }

  /** `strong` in its ink, then `rest` in the second one, shrunk and then cut to fit. */
  set(strong: string, rest: string, style: LabelStyle, now: number, scale: number): void {
    const key = `${strong}\u0000${rest}\u0000${style.size}|${style.face}|${style.ink}|${style.rest}|${style.paper}|${style.edge}|${style.maxWidth}`;
    if (key === this.key) return;
    if (this.key && (this.a !== strong || this.b !== rest)) this.changedAt = now;
    this.key = key;
    this.a = strong;
    this.b = rest;
    this.style = style;
    this.paint(scale);
  }

  clear(): void {
    this.key = "";
    this.a = "";
    this.b = "";
    this.changedAt = -10;
  }

  paint(scale: number): void {
    if (this.empty) return;
    const { face = "slim", ink = BLACK, rest = ink, edge = 0, maxWidth = WIDTH } = this.style;
    const font = face === "fat" ? fat : slim;
    let { a, b } = this;
    let size = this.style.size;
    const padX = this.style.paper ? size * 0.4 : edge / 2;
    const room = maxWidth - padX * 2;
    let m = measureWith(font(size));
    if (m(a) + m(b) > room) {
      size = Math.max(Math.round(size * 0.68), Math.floor((size * room) / (m(a) + m(b))));
      m = measureWith(font(size));
      if (m(a) + m(b) > room) [a, b] = cutLonger(a, b, room, m);
    }
    const wa = m(a);
    this.w = wa + m(b) + padX * 2;
    this.h = this.style.size * (this.style.paper ? 1.5 : 1.16);
    this.sprite.opacity.snap(1);
    this.sprite.draw(this.w + this.bleed * 2, this.h + this.bleed * 2, scale, (ctx) => {
      ctx.translate(this.bleed, this.bleed);
      if (this.style.paper) paper(ctx, 0, 0, this.w, this.h, this.style.paper, { flat: true, seed: size, lift: 4 });
      ctx.font = font(size);
      ctx.textBaseline = "alphabetic";
      const y = this.h / 2 + size * CAP[face] * 0.5;
      if (edge) {
        ctx.lineWidth = edge;
        ctx.lineJoin = "round";
        ctx.strokeStyle = BLACK;
        ctx.strokeText(a, padX, y);
        ctx.strokeText(b, padX + wa, y);
      }
      ctx.fillStyle = ink;
      ctx.fillText(a, padX, y);
      ctx.fillStyle = rest;
      ctx.fillText(b, padX + wa, y);
    });
  }
}

/** Cap heights, in ems. */
export const CAP = { fat: 0.8, slim: 0.86 } as const;

const SHEET_W = 1100;
const LEAVE_S = 0.42;

export class Board {
  readonly pieces: Piece[] = [];
  private readonly pool: Piece[] = [];
  private arts: Art[] = [];
  private readonly labels = new Map<string, Label>();
  private readonly springs = new Map<string, Spring>();
  private readonly springList: Spring[] = [];
  private readonly moments = new Map<string, number>();
  private readonly sheet: TextSprite;
  private readonly program: Program | null;
  private sheetH = 1;
  leaveAt = -1;
  /** How hard pieces hit the wall since the last frame. */
  thump = 0;
  now = 0;
  scale = 1;
  /** What the pieces are drawn on top of: how lit the board is as a whole. */
  light = 1;

  constructor(private readonly ctx: StageContext) {
    this.program = ctx.program("print", PRINT_VERTEX, PRINT_FRAGMENT);
    this.sheet = new TextSprite(ctx.gl);
  }

  /** A clean wall: a new round. */
  reset(now: number): void {
    this.now = now;
    this.moments.clear();
    this.leaveAt = -1;
    this.light = 1;
    for (const label of this.labels.values()) label.clear();
    for (const spring of this.springList) spring.snap(0);
    this.springs.clear();
    this.springList.length = 0;
  }

  /** When something first happened this round: the first call with a name says it's happening now. */
  since(moment: string): number {
    let at = this.moments.get(moment);
    if (at === undefined) this.moments.set(moment, (at = this.now));
    return at;
  }

  /** Forgets a moment, so it can happen again this round. */
  forget(moment: string): void {
    this.moments.delete(moment);
  }

  /** A live value that eases to its target. Starts at `from`. */
  value(name: string, from = 0, stiffness = 90, damping = 14): Spring {
    let spring = this.springs.get(name);
    if (!spring) {
      spring = new Spring(from, { stiffness, damping });
      this.springs.set(name, spring);
      this.springList.push(spring);
    }
    return spring;
  }

  label(name: string): Label {
    let label = this.labels.get(name);
    if (!label) this.labels.set(name, (label = new Label(this.ctx)));
    return label;
  }

  say(name: string, strong: string, rest: string, style: LabelStyle): void {
    this.label(name).set(strong, rest, style, this.now, this.scale);
  }

  // ---- layout ------------------------------------------------------------------

  /** Clears the pieces and lays out new ones with `build`, then prints their sheet. */
  layout(build: () => void): void {
    this.pieces.length = 0;
    this.arts = [];
    build();
    this.print();
  }

  art(w: number, h: number, paint: (ctx: Canvas2D) => void, bleed = 14): Art {
    const art: Art = { w, h, bleed, paint, u: 0, v: 0 };
    this.arts.push(art);
    return art;
  }

  /** Puts art on the board with its body at x, y, at its own size or stretched to w × h. */
  put(art: Art, x: number, y: number, options: PieceOptions = {}, w = art.w, h = art.h): Piece {
    const p = this.piece(x, y, w, h, options);
    p.art = art;
    return p;
  }

  /** Art shown once: paints it and puts it up. */
  print1(x: number, y: number, w: number, h: number, paint: (ctx: Canvas2D) => void, options: PieceOptions = {}, bleed = 14): Piece {
    return this.put(this.art(w, h, paint, bleed), x, y, options);
  }

  /** A flat field of ink, any size. */
  field(ink: string, x: number, y: number, w: number, h: number, options: PieceOptions = {}): Piece {
    const art = this.art(
      8,
      8,
      (ctx) => {
        ctx.fillStyle = ink;
        ctx.fillRect(-4, -4, 16, 16);
      },
      0,
    );
    return this.put(art, x, y, options, w, h);
  }

  /** A live label anchored at x (align 0 left, 0.5 center, 1 right), centered on y. */
  live(name: string, x: number, y: number, align = 0.5, options: PieceOptions = {}): Piece {
    const p = this.piece(x, y, 0, 0, options);
    p.label = this.label(name);
    p.align = align;
    return p;
  }

  private piece(x: number, y: number, w: number, h: number, options: PieceOptions): Piece {
    const index = this.pieces.length;
    let p = this.pool[index];
    if (!p) this.pool.push((p = new Piece()));
    p.art = null;
    p.label = null;
    p.x = x;
    p.y = y;
    p.w = w;
    p.h = h;
    p.rot = options.rot ?? 0;
    p.start = (options.since ?? this.since("enter")) + (options.at ?? 0);
    p.enter = options.enter ?? "cut";
    p.weight = options.weight ?? 1;
    p.move = options.move ?? null;
    p.landed = this.now - p.start > 0.3;
    this.pieces.push(p);
    return p;
  }

  /** Text fitted to a box: lines, size and widths. */
  fit(text: string, maxWidth: number, maxLines: number, sizes: readonly number[], face: "fat" | "slim" = "slim"): FittedText {
    const font = face === "fat" ? fat : slim;
    return fitText(text, maxWidth, maxLines, sizes, (size) => measureWith(font(size)));
  }

  /** Packs every art on one sheet, tallest first, and paints it. */
  private print(): void {
    const arts = this.arts;
    const order = [...arts].sort((a, b) => b.h + b.bleed * 2 - (a.h + a.bleed * 2));
    let x = 0;
    let y = 0;
    let row = 0;
    for (const art of order) {
      const w = Math.ceil(art.w + art.bleed * 2) + 2;
      const h = Math.ceil(art.h + art.bleed * 2) + 2;
      if (x + w > SHEET_W && x > 0) {
        x = 0;
        y += row;
        row = 0;
      }
      art.u = x + art.bleed;
      art.v = y + art.bleed;
      x += w;
      row = Math.max(row, h);
    }
    this.sheetH = Math.max(1, y + row);
    this.sheet.draw(SHEET_W, this.sheetH, this.scale, (ctx) => {
      for (const art of arts) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(art.u - art.bleed, art.v - art.bleed, art.w + art.bleed * 2 + 1, art.h + art.bleed * 2 + 1);
        ctx.clip();
        ctx.translate(art.u, art.v);
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        art.paint(ctx);
        ctx.restore();
      }
    });
  }

  repaint(scale: number): void {
    this.scale = scale;
    if (this.arts.length) this.print();
    for (const label of this.labels.values()) label.paint(scale);
  }

  // ---- frames ------------------------------------------------------------------

  leave(now: number): void {
    if (this.leaveAt < 0) this.leaveAt = now;
  }

  gone(now: number): boolean {
    return this.leaveAt >= 0 && now - this.leaveAt > LEAVE_S;
  }

  update(dt: number, t: number): void {
    this.now = t;
    this.thump = 0;
    for (let i = 0; i < this.springList.length; i++) (this.springList[i] as Spring).step(dt);
    const q = this.leaveAt < 0 ? 0 : Math.min(1, (t - this.leaveAt) / LEAVE_S);
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i] as Piece;
      const age = t - p.start;
      p.dx = 0;
      p.dy = 0;
      p.sx = 1;
      p.sy = 1;
      p.turn = p.rot;
      p.alpha = age < 0 ? 0 : 1;
      p.light = 1;
      p.flash = 0;
      p.curl = 0;
      p.x0 = 0;
      p.y0 = 0;
      p.x1 = 1;
      p.y1 = 1;
      if (age < 0) continue;
      this.arrive(p, age);
      p.move?.(p, t, age);
      if (q > 0) {
        // The paste gives out: everything comes off the wall and falls.
        const lag = Math.max(0, q * 1.35 - 0.35 * ((i * 0.37) % 1));
        p.dy += lag * lag * 620;
        p.turn += lag * lag * ((i % 2 ? 1 : -1) * 0.16);
        p.alpha *= 1 - Math.max(0, lag - 0.45) / 0.55;
      }
      p.light *= this.light;
    }
  }

  private arrive(p: Piece, age: number): void {
    switch (p.enter) {
      case "unroll": {
        const k = 1 - (1 - Math.min(1, age / 0.38)) ** 3;
        p.y1 = k;
        p.curl = 1 - k;
        break;
      }
      case "slam": {
        const k = Math.min(1, age / 0.17);
        const s = 1 + 1.5 * (1 - k * k);
        const settle = age > 0.17 ? Math.exp(-(age - 0.17) * 13) : 0;
        const wobble = 1 - 0.07 * settle * Math.cos((age - 0.17) * 34);
        p.sx = age < 0.17 ? s : wobble;
        p.sy = p.sx;
        p.alpha = Math.min(1, age / 0.06);
        p.flash = settle * 0.55;
        if (!p.landed && k >= 1) {
          p.landed = true;
          this.thump += p.weight;
        }
        break;
      }
      case "drop": {
        const k = Math.min(1, age / 0.26);
        p.dy = -760 * (1 - k * k);
        const swing = age > 0.26 ? Math.exp(-(age - 0.26) * 6) : 1;
        p.dy -= age > 0.26 ? Math.abs(Math.sin((age - 0.26) * 11)) * 26 * swing : 0;
        p.turn += Math.sin(age * 12) * 0.05 * swing;
        if (!p.landed && k >= 1) {
          p.landed = true;
          this.thump += p.weight * 0.6;
        }
        break;
      }
      case "left":
      case "right":
      case "up": {
        const k = 1 - easeOutBack(Math.min(1, age / 0.42));
        if (p.enter === "up") p.dy = 560 * k;
        else p.dx = (p.enter === "left" ? -1120 : 1120) * k;
        break;
      }
      case "pop": {
        const s = easeOutBack(Math.min(1, age / 0.32));
        p.sx = s;
        p.sy = s;
        break;
      }
      case "cut":
        break;
    }
  }

  draw(): void {
    const { program } = this;
    if (!program) return;
    program.use().v2("u_res", 1080, 1920).i("u_tex", 0);
    const sheet = this.sheet.textures[this.sheet.mix >= 0.5 ? 1 : 0];
    let bound: unknown = null;
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i] as Piece;
      if (p.alpha <= 0.004) continue;
      let texture = sheet;
      let { x, y, w, h } = p;
      let u: number;
      let v: number;
      let du: number;
      let dv: number;
      if (p.label) {
        const { label } = p;
        if (label.empty) continue;
        texture = label.sprite.textures[label.sprite.mix >= 0.5 ? 1 : 0];
        w = label.sprite.width;
        h = label.sprite.height;
        x = p.x - label.bleed - label.w * p.align;
        y = p.y - h / 2;
        u = 0;
        v = 0;
        du = 1;
        dv = 1;
      } else if (p.art) {
        const { art } = p;
        const bx = art.bleed * (p.w / art.w);
        const by = art.bleed * (p.h / art.h);
        x -= bx;
        y -= by;
        w += bx * 2;
        h += by * 2;
        u = (art.u - art.bleed) / SHEET_W;
        v = (art.v - art.bleed) / this.sheetH;
        du = (art.w + art.bleed * 2) / SHEET_W;
        dv = (art.h + art.bleed * 2) / this.sheetH;
      } else continue;
      if (p.x1 <= p.x0 || p.y1 <= p.y0) continue;
      const cx = x + w / 2 + p.dx;
      const cy = y + h / 2 + p.dy;
      w *= p.sx;
      h *= p.sy;
      if (w < 0.5 || h < 0.5) continue;
      if (texture !== bound) {
        texture.bind(0);
        bound = texture;
      }
      const cw = p.x1 - p.x0;
      const ch = p.y1 - p.y0;
      program
        .v4("u_rect", cx - w / 2 + p.x0 * w, cy - h / 2 + p.y0 * h, cw * w, ch * h)
        .v4("u_turn", cx, cy, Math.cos(p.turn), Math.sin(p.turn))
        .v4("u_uv", u + p.x0 * du, v + p.y0 * dv, cw * du, ch * dv)
        .v4("u_look", Math.min(1, p.alpha), p.light, p.flash, p.curl);
      this.ctx.quad.draw();
    }
  }
}

/** Paints fitted lines from `top`, aligned at x. Returns the block's bottom. */
export function setLines(ctx: Canvas2D, f: FittedText, x: number, top: number, ink: string, options: { face?: "fat" | "slim"; align?: 0 | 0.5 | 1; lineHeight?: number } = {}): number {
  const { face = "slim", align = 0.5, lineHeight = LINE } = options;
  ctx.font = (face === "fat" ? fat : slim)(f.size);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink;
  f.lines.forEach((line, i) => ctx.fillText(line, x - (f.widths[i] ?? 0) * align, top + (i + 0.5) * f.size * lineHeight + f.size * CAP[face] * 0.5));
  return top + blockHeight(f, lineHeight);
}

/** Line height in ems: tall letters set tight, the way posters do, with room for Portuguese accents. */
export const LINE = 1.24;

export function blockHeight(f: FittedText, lineHeight = LINE): number {
  return f.lines.length * f.size * lineHeight;
}

/** Whether fitting `text` had to cut it. */
export function isCut(fitted: FittedText, text: string): boolean {
  const last = fitted.lines[fitted.lines.length - 1] ?? "";
  return last.endsWith("…") && !text.trimEnd().endsWith("…");
}

/** Cuts a two-part line: a short end ("acertou!") stays whole and the long part, usually a name, gives way. */
export function cutLonger(a: string, b: string, maxWidth: number, m: (text: string) => number): [string, string] {
  if (m(b) <= m(a) && m(b) <= maxWidth / 2) return [ellipsize(a, maxWidth - m(b), m), b];
  if (m(a) > maxWidth) return [ellipsize(a, maxWidth, m), ""];
  return [a, ellipsize(b, maxWidth - m(a), m)];
}

/** "resposta" or "respostas" (the count itself is the label's strong part). */
export function noun(n: number, one: string, many = `${one}s`): string {
  return n === 1 ? one : many;
}
