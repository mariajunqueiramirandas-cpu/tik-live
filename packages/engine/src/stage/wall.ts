import type { Canvas2D } from "../text/kit";

/**
 * The paredão (ADR-0052): the wall of speakers the show happens in front of.
 * Painted once with Canvas2D into a data texture, so the wall can change
 * color, light up and move without ever being repainted:
 *
 * - red: painted wood, shaded. The shader multiplies it by the paint color.
 * - green: everything black or metal (cones, rubber, grilles, bolts).
 * - blue: LEDs, which only show when they're lit.
 */

export interface Woofer {
  x: number;
  y: number;
  r: number;
}

/** The four big woofers under the host; the shader moves their cones with the sound. */
export const WOOFERS: readonly Woofer[] = [
  { x: 270, y: 1068, r: 232 },
  { x: 810, y: 1068, r: 232 },
  { x: 270, y: 1612, r: 232 },
  { x: 810, y: 1612, r: 232 },
];

const paint = (v: number) => `rgb(${Math.round(v)},0,0)`;
const metal = (v: number) => `rgb(0,${Math.round(v)},0)`;
const TAU = Math.PI * 2;

/** A small fixed random source: the wall looks the same on every load. */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function rounded(ctx: Canvas2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function bolt(ctx: Canvas2D, x: number, y: number, r: number, turn: number): void {
  ctx.fillStyle = metal(12);
  ctx.beginPath();
  ctx.arc(x, y + 1.5, r + 2, 0, TAU);
  ctx.fill();
  const shine = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  shine.addColorStop(0, metal(210));
  shine.addColorStop(1, metal(70));
  ctx.fillStyle = shine;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = metal(20);
  ctx.lineWidth = r * 0.34;
  ctx.beginPath();
  for (const a of [turn, turn + Math.PI / 2]) {
    ctx.moveTo(x - Math.cos(a) * r * 0.6, y - Math.sin(a) * r * 0.6);
    ctx.lineTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6);
  }
  ctx.stroke();
}

/** A painted plywood box: a dark seam around it, a lit top edge, steel corners. */
function cabinet(ctx: Canvas2D, x: number, y: number, w: number, h: number, random: () => number): void {
  ctx.fillStyle = "#000";
  ctx.fillRect(x, y, w, h);
  const g = 5;
  const face = ctx.createLinearGradient(0, y, 0, y + h);
  face.addColorStop(0, paint(232));
  face.addColorStop(0.5, paint(205));
  face.addColorStop(1, paint(168));
  ctx.fillStyle = face;
  rounded(ctx, x + g, y + g, w - g * 2, h - g * 2, 14);
  ctx.fill();
  ctx.save();
  rounded(ctx, x + g, y + g, w - g * 2, h - g * 2, 14);
  ctx.clip();
  // The roller left the paint a little uneven, and years of vans chipped it.
  for (let i = 0; i < (w * h) / 420; i++) {
    const s = 1 + random() * 2.4;
    ctx.fillStyle = random() > 0.5 ? "rgba(255,0,0,0.10)" : "rgba(0,0,0,0.10)";
    ctx.fillRect(x + random() * w, y + random() * h, s * (1 + random() * 3), s);
  }
  for (let i = 0; i < 9; i++) {
    const along = random();
    const side = Math.floor(random() * 4);
    const cx = side === 0 ? x + g : side === 1 ? x + w - g : x + along * w;
    const cy = side === 2 ? y + g : side === 3 ? y + h - g : y + along * h;
    ctx.fillStyle = paint(70 + random() * 40);
    ctx.beginPath();
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TAU;
      const r = 4 + random() * 13;
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.fill();
  }
  ctx.restore();
  // The edge catches the light on top and loses it below.
  ctx.lineWidth = 3;
  ctx.strokeStyle = paint(255);
  ctx.beginPath();
  ctx.moveTo(x + g + 14, y + g + 1.5);
  ctx.lineTo(x + w - g - 14, y + g + 1.5);
  ctx.stroke();
  ctx.strokeStyle = paint(96);
  ctx.beginPath();
  ctx.moveTo(x + g + 14, y + h - g - 1.5);
  ctx.lineTo(x + w - g - 14, y + h - g - 1.5);
  ctx.stroke();
  // Steel corners.
  const c = 40;
  for (const [sx, sy] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ] as const) {
    ctx.save();
    ctx.translate(sx ? x + w - g : x + g, sy ? y + h - g : y + g);
    ctx.scale(sx ? -1 : 1, sy ? -1 : 1);
    const steel = ctx.createLinearGradient(0, 0, c, c);
    steel.addColorStop(0, metal(sy ? 120 : 200));
    steel.addColorStop(1, metal(sy ? 60 : 105));
    ctx.fillStyle = steel;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.arcTo(0, 0, 14, 0, 14);
    ctx.lineTo(c, 0);
    ctx.quadraticCurveTo(c - 4, c - 4, 0, c);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    bolt(ctx, sx ? x + w - g - 13 : x + g + 13, sy ? y + h - g - 13 : y + g + 13, 5, random() * 3);
  }
}

/** A speaker: steel frame and bolts, an LED ring, the rubber surround, the paper cone and its cap. */
function speaker(ctx: Canvas2D, x: number, y: number, r: number, random: () => number, led = true): void {
  const disc = (radius: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fill();
  };
  const halo = ctx.createRadialGradient(x, y + 6, r * 0.96, x, y + 6, r * 1.1);
  halo.addColorStop(0, "rgba(0,0,0,0.85)");
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y + 6, r * 1.1, 0, TAU);
  ctx.fill();
  const frame = ctx.createLinearGradient(0, y - r, 0, y + r);
  frame.addColorStop(0, metal(118));
  frame.addColorStop(0.45, metal(52));
  frame.addColorStop(1, metal(26));
  disc(r, frame);
  disc(r * 0.905, metal(8));
  const bolts = r > 150 ? 8 : 6;
  for (let i = 0; i < bolts; i++) {
    const a = ((i + 0.5) / bolts) * TAU;
    bolt(ctx, x + Math.cos(a) * r * 0.952, y + Math.sin(a) * r * 0.952, Math.max(3, r * 0.026), random() * 3);
  }
  if (led) {
    ctx.strokeStyle = "rgb(0,0,255)";
    ctx.lineWidth = Math.max(3, r * 0.026);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.888, 0, TAU);
    ctx.stroke();
  }
  // The surround: a half-round of rubber.
  const rubber = ctx.createRadialGradient(x, y - r * 0.05, r * 0.7, x, y, r * 0.87);
  rubber.addColorStop(0, metal(10));
  rubber.addColorStop(0.45, metal(66));
  rubber.addColorStop(0.62, metal(46));
  rubber.addColorStop(1, metal(6));
  disc(r * 0.87, rubber);
  const cone = ctx.createRadialGradient(x, y + r * 0.1, r * 0.1, x, y, r * 0.71);
  cone.addColorStop(0, metal(10));
  cone.addColorStop(0.7, metal(30));
  cone.addColorStop(1, metal(48));
  disc(r * 0.71, cone);
  ctx.strokeStyle = "rgba(0,255,0,0.05)";
  ctx.lineWidth = 1.5;
  for (let k = 1; k < 7; k++) {
    ctx.beginPath();
    ctx.arc(x, y, r * (0.28 + k * 0.062), 0, TAU);
    ctx.stroke();
  }
  disc(r * 0.265, metal(6));
  const cap = ctx.createRadialGradient(x - r * 0.08, y - r * 0.1, r * 0.01, x, y, r * 0.25);
  cap.addColorStop(0, metal(104));
  cap.addColorStop(0.5, metal(38));
  cap.addColorStop(1, metal(14));
  disc(r * 0.25, cap);
}

/** A tweeter horn: a flared mouth going into the dark. */
function horn(ctx: Canvas2D, x: number, y: number, w: number, h: number, random: () => number): void {
  ctx.fillStyle = metal(14);
  rounded(ctx, x - 4, y, w + 8, h + 8, 12);
  ctx.fill();
  const rim = ctx.createLinearGradient(0, y, 0, y + h);
  rim.addColorStop(0, metal(112));
  rim.addColorStop(1, metal(40));
  ctx.fillStyle = rim;
  rounded(ctx, x, y, w, h, 10);
  ctx.fill();
  const steps = 9;
  for (let k = 1; k <= steps; k++) {
    const p = k / steps;
    const iw = (w - 26) * (1 - p * 0.62);
    const ih = (h - 26) * (1 - p * 0.5);
    ctx.fillStyle = metal(62 * (1 - p) ** 1.4 + 3);
    rounded(ctx, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih, 8 + p * 10);
    ctx.fill();
  }
  for (const [bx, by] of [
    [9, 9],
    [w - 9, 9],
    [9, h - 9],
    [w - 9, h - 9],
  ] as const) bolt(ctx, x + bx, y + by, 4, random() * 3);
}

/** Where the host's own woofer cabinet sits; its speaker is drawn live around the character. */
const HOST = { x: 236, y: 206, w: 608, h: 600 };

/** Paints the whole wall, 1080 × 1920. */
export function paintWall(ctx: Canvas2D): void {
  const random = dice(0x9a7ed);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 1080, 1920);
  // Tweeters across the top.
  for (let i = 0; i < 3; i++) {
    cabinet(ctx, i * 360, -14, 360, 220, random);
    horn(ctx, i * 360 + 34, 22, 292, 150, random);
  }
  // Mids down both sides of the host.
  for (const x of [0, HOST.x + HOST.w]) {
    cabinet(ctx, x, HOST.y, 236, HOST.h, random);
    for (let k = 0; k < 3; k++) speaker(ctx, x + 118, HOST.y + 110 + k * 190, 84, random, false);
  }
  cabinet(ctx, HOST.x, HOST.y, HOST.w, HOST.h, random);
  // The woofers.
  for (const [x, y] of [
    [0, 806],
    [540, 806],
    [0, 1350],
    [540, 1350],
  ] as const) cabinet(ctx, x, y, 540, y > 1000 ? 570 : 544, random);
  for (const w of WOOFERS) speaker(ctx, w.x, w.y, w.r, random);
}
