import type { GoalView, SupportWay } from "@tik-live/shared";
import { FONT_FAMILY, measureWith, roundRect, type TextSprite, truncate, withAlpha } from "./sprites";

/**
 * The stage's print shop (ADR-0052). The show happens in front of a paredão,
 * and everything a viewer reads is printed and pasted on it, the way street
 * parties are announced in Brazil: lambe-lambe posters, price signs, tape.
 *
 * - Ink on paper: flat, matte, dark letters on a bright sheet (or white on
 *   black). No glows, no glass, no gradient borders.
 * - Two wood types: FAT for names, numbers and shouting, SLIM for anything
 *   longer than a few words. Posters set each line to the full width.
 * - Metal is money. Foil and gold belong to gifts and to nothing else, so a
 *   gift is the one thing on the stage that shines.
 * - A phone shows the 1080 px stage about 360 points wide, a third of its size
 *   (ADR-0050). So what a viewer needs is 36 px or more here, 34 px at the
 *   least when a long text has to shrink. What doesn't fit at that size takes
 *   turns or goes.
 */

export type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

// Inks and papers.
export const BLACK = "#15110E";
export const WHITE = "#FFFDF6";
export const YELLOW = "#FFDD00";
export const PINK = "#FF3D8A";
export const ORANGE = "#FF7A1A";
export const BLUE = "#1F4BFF";
export const GREEN = "#00C46A";
export const RED = "#E1251B";
export const SKY = "#6FD6FF";
/** Kraft paper, for bills and tags. */
export const KRAFT = "#D9A866";

export const HEART = PINK;
export const DIAMOND = "#FFC52E";
/** The two sides of a gift in a game the host plays: it hurts the host, or it helps. */
export const HURT = RED;
export const HELP = GREEN;
export const MEDALS = ["#FFC52E", "#D5DCE6", "#D98A52"] as const;

/** Fat wood type: names, numbers, shouting. */
export const FAT = '"Gasoek One", "Arial Black", "Segoe UI Black", system-ui, sans-serif';
/** Slim wood type: anything longer than a few words. */
export const SLIM = FONT_FAMILY;

export function fat(size: number): string {
  return `400 ${size}px ${FAT}`;
}

export function slim(size: number): string {
  return `400 ${size}px ${SLIM}`;
}

/**
 * Where things sit on the 1080 × 1920 stage (ADR-0050). Everything a viewer
 * must read stays inside the frame TikTok leaves clear, measured on a phone:
 * TikTok shows the stream at full width under its header, its chips cover
 * the top 80 px, and its "entrou" notices and comment feed cover everything
 * from y 1325 down. Inside it, top to bottom: the title and its chips, the
 * side cards flanking the character, the moment stage under the character,
 * and the caption. Under it, only the top likers (ADR-0068): beside the
 * comments, and nothing anyone needs to follow the show.
 */
export const HUD = {
  /** The side margin: the whole width shows, this just keeps cards off the edge. */
  margin: 48,
  /** The right edge of everything. */
  right: 1080 - 48,
  /** The title row, and the row of chips under it (the AI badge, now playing). */
  titleTop: 104,
  chipsTop: 164,
  /** Where the side cards start, under the chips. */
  sideTop: 222,
  /** The side columns: beside the character at rest, wider beside the smaller one in a game. */
  column: 320,
  gameColumn: 372,
  gap: 10,
  /** The moment stage under the character: one card at a time, centered in this slot. */
  stageTop: 702,
  stageHeight: 184,
  /** In a game, where the board starts: side panels end above it. */
  boardTop: 440,
  /** Where TikTok's notices and comments start: nothing a viewer needs below this. */
  safeBottom: 1310,
  /** The top likers, right of the comments: they start at the left and most end before this. Over TikTok's input bar (y 1908). */
  likersTop: 1384,
  likersWidth: 372,
} as const;

/** How wide a side column is, at rest or in a game. */
export function columnWidth(compact: boolean): number {
  return compact ? HUD.gameColumn : HUD.column;
}

/** Where a card of `height` sits so it's centered in the moment stage. */
export function stageY(height: number): number {
  return HUD.stageTop + Math.max(0, (HUD.stageHeight - height) / 2);
}

/** Room around a panel's body in its texture, so its glow never clips into a hard edge. */
export const BLEED = 18;

// ---- panels ------------------------------------------------------------------

/** Paints a panel `width` × `height` with room for its shadow; `paint` draws from the body's top-left corner. */
export function paintPanel(sprite: TextSprite, width: number, height: number, scale: number, paint: (ctx: Canvas2D) => void, crossfade = false, now = 0): void {
  sprite.draw(
    width + BLEED * 2,
    height + BLEED * 2,
    scale,
    (ctx) => {
      ctx.translate(BLEED, BLEED);
      paint(ctx);
    },
    crossfade,
    now,
  );
}

/** Puts a panel's body (not its shadow) at x, y. */
export function place(sprite: TextSprite, x: number, y: number): void {
  sprite.x = x - BLEED;
  sprite.y = y - BLEED;
}

/** A panel's body height (without the room around it). */
export function bodyHeight(sprite: TextSprite): number {
  return Math.max(0, sprite.height - BLEED * 2);
}

// ---- paper -------------------------------------------------------------------

/** A repeatable number 0..1 for a sheet's cut: the same sheet always has the same edges. */
function cut(seed: number, i: number): number {
  const s = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export interface PaperOptions {
  /** Which sheet: its cut and creases. */
  seed?: number;
  /** Ripped by hand instead of cut: a rough edge with white fiber showing. */
  torn?: boolean;
  /** How far it lifts off the wall (its shadow). */
  lift?: number;
  /** No creases (small slips, things that repaint while they move). */
  flat?: boolean;
}

/** The outline of a sheet cut (or torn) by hand. */
export function sheetPath(ctx: Canvas2D, x: number, y: number, w: number, h: number, seed = 1, rough = 1.6, step = 74): void {
  const corners: ReadonlyArray<readonly [number, number]> = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  ctx.beginPath();
  let k = 0;
  for (let side = 0; side < 4; side++) {
    const [ax, ay] = corners[side] as readonly [number, number];
    const [bx, by] = corners[(side + 1) % 4] as readonly [number, number];
    const n = Math.max(1, Math.round((side % 2 ? h : w) / step));
    for (let i = 0; i < n; i++) {
      const p = i / n;
      const off = (cut(seed, k++) - 0.5) * 2 * rough;
      const px = ax + (bx - ax) * p + (side % 2 ? off : 0);
      const py = ay + (by - ay) * p + (side % 2 ? 0 : off);
      if (side === 0 && i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

/** A sheet of printed paper pasted on the wall: flat ink, a hand-made edge, a tight shadow, a crease or two. */
export function paper(ctx: Canvas2D, x: number, y: number, w: number, h: number, ink: string | CanvasGradient, options: PaperOptions = {}): void {
  const seed = options.seed ?? Math.round(w * 7 + h);
  const lift = options.lift ?? 5;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = lift * 1.5;
  ctx.shadowOffsetY = lift;
  if (options.torn) {
    ctx.fillStyle = "#F4EFE4";
    sheetPath(ctx, x, y, w, h, seed, 5, 13);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = ink;
    sheetPath(ctx, x + 5, y + 5, w - 10, h - 10, seed + 3, 4, 11);
    ctx.fill();
  } else {
    ctx.fillStyle = ink;
    sheetPath(ctx, x, y, w, h, seed);
    ctx.fill();
  }
  ctx.restore();
  if (options.flat) return;
  ctx.save();
  sheetPath(ctx, x, y, w, h, seed);
  ctx.clip();
  // Creases from the paste: a dark side and a light side.
  for (let i = 0; i < 2; i++) {
    const sx = x + w * (0.15 + 0.7 * cut(seed, 90 + i));
    const lean = (cut(seed, 95 + i) - 0.5) * h * 1.1;
    const fold = ctx.createLinearGradient(sx - 16, 0, sx + 16, 0);
    fold.addColorStop(0, "rgba(0,0,0,0)");
    fold.addColorStop(0.49, "rgba(0,0,0,0.10)");
    fold.addColorStop(0.51, "rgba(255,255,255,0.22)");
    fold.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save();
    ctx.transform(1, 0, lean / Math.max(1, h), 1, (-lean / Math.max(1, h)) * (y + h / 2), 0);
    ctx.fillStyle = fold;
    ctx.fillRect(sx - 16, y, 32, h);
    ctx.restore();
  }
  ctx.restore();
}

/** Split fountain: two or three inks in one roller, the lambe-lambe rainbow. For what asks the room to act. */
export function splitFountain(ctx: Canvas2D, x: number, y: number, w: number, h: number, inks: readonly string[] = [PINK, ORANGE, YELLOW]): CanvasGradient {
  const g = ctx.createLinearGradient(x, y, x + w * 0.12, y + h);
  inks.forEach((ink, i) => g.addColorStop(0.08 + (0.84 * i) / Math.max(1, inks.length - 1), ink));
  return g;
}

/** Gold foil, as flat color bands (static panels). Only for gifts. */
export function goldLeaf(ctx: Canvas2D, x: number, y: number, w: number, h: number): CanvasGradient {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, "#B9770E");
  g.addColorStop(0.18, "#FFE27A");
  g.addColorStop(0.3, "#FFF9D8");
  g.addColorStop(0.42, "#F5B921");
  g.addColorStop(0.62, "#A8650A");
  g.addColorStop(0.8, "#FFD452");
  g.addColorStop(1, "#C98412");
  return g;
}

/** Dots of ink, bigger toward the bottom: a printed shadow over a sheet. */
export function halftone(ctx: Canvas2D, x: number, y: number, w: number, h: number, ink: string, from = 0, to = 1, cell = 12): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = ink;
  const rows = Math.ceil(h / cell);
  for (let j = 0; j <= rows; j++) {
    const p = (j / rows - from) / Math.max(0.001, to - from);
    const r = cell * 0.62 * Math.sqrt(Math.max(0, Math.min(1, p)));
    if (r < 0.6) continue;
    // A path per row: one path with thousands of dots takes the rasterizer half a second.
    ctx.beginPath();
    for (let i = -1; i <= Math.ceil(w / cell); i++) {
      const cx = x + (i + (j % 2) / 2) * cell;
      const cy = y + j * cell;
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();
}

/** The edge of something that hurts: teeth all around. */
export function burstPath(ctx: Canvas2D, cx: number, cy: number, rx: number, ry: number, points: number, depth = 0.22, seed = 1): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const k = i % 2 ? 1 - depth : 1 + (cut(seed, i) - 0.5) * depth;
    ctx.lineTo(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k);
  }
  ctx.closePath();
}

/**
 * A slip for a gift in a game the host plays. "hurt" is torn red paper with
 * hazard stripes; "help" is clean green with a white band. The two differ in
 * color, edge and pattern, so they read at a glance and without color too.
 */
export function sideSlip(ctx: Canvas2D, x: number, y: number, w: number, h: number, side: "hurt" | "help", seed = 1): void {
  const band = Math.min(26, h * 0.2);
  paper(ctx, x, y, w, h, side === "hurt" ? HURT : HELP, { seed, torn: side === "hurt" });
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 7, y + h - band - 8, w - 14, band);
  ctx.clip();
  ctx.fillStyle = side === "hurt" ? YELLOW : WHITE;
  ctx.fillRect(x, y + h - band - 8, w, band);
  if (side === "hurt") {
    ctx.fillStyle = BLACK;
    for (let i = -1; i < w / 34 + 1; i++) {
      ctx.beginPath();
      ctx.moveTo(x + i * 34, y + h - 8);
      ctx.lineTo(x + i * 34 + 17, y + h - 8);
      ctx.lineTo(x + i * 34 + 17 + band, y + h - 8 - band);
      ctx.lineTo(x + i * 34 + band, y + h - 8 - band);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---- type --------------------------------------------------------------------

export function measureText(font: string, text: string): number {
  return measureWith(font)(text);
}

/** Sets `text` to fill `w` × `h` exactly, the way posters do: the type that needs the least squeezing, then stretched the rest. */
export function setLine(ctx: Canvas2D, text: string, x: number, y: number, w: number, h: number, ink: string | CanvasGradient = BLACK, face?: "fat" | "slim"): void {
  if (!text) return;
  // Cap heights, in ems: what "h tall" means for each face.
  const caps = { fat: 0.8, slim: 0.86 };
  const natural = (f: "fat" | "slim") => {
    const size = h / caps[f];
    return { f, size, width: measureWith(f === "fat" ? fat(size) : slim(size))(text) };
  };
  const options = face ? [natural(face)] : [natural("fat"), natural("slim")];
  const best = options.reduce((a, b) => (Math.abs(Math.log(w / a.width)) <= Math.abs(Math.log(w / b.width)) ? a : b));
  // Never stretched past what still looks like type: a short word stays centered.
  const stretch = Math.max(0.55, Math.min(1.5, w / best.width));
  ctx.save();
  ctx.translate(x + (w - best.width * stretch) / 2, y + h);
  ctx.scale(stretch, 1);
  ctx.font = best.f === "fat" ? fat(best.size) : slim(best.size);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** White letters with a thick black edge: reads on anything (captions, numbers over a fill). */
export function outlined(ctx: Canvas2D, text: string, x: number, y: number, color = WHITE, edge = BLACK, width = 8): void {
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.strokeStyle = edge;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** A level meter: `segments` lamps, lit up to `fraction`. `peak` lights the last ones in that color. */
export function meter(ctx: Canvas2D, x: number, y: number, w: number, h: number, fraction: number, lamp: string, segments = 18, peak = lamp): void {
  const gap = Math.max(2, (w / segments) * 0.2);
  const cell = (w - gap * (segments - 1)) / segments;
  const lit = Math.max(0, Math.min(1, fraction)) * segments;
  for (let i = 0; i < segments; i++) {
    const on = Math.max(0, Math.min(1, lit - i));
    ctx.fillStyle = "#2B2622";
    ctx.fillRect(x + i * (cell + gap), y, cell, h);
    if (on <= 0) continue;
    ctx.fillStyle = withAlpha(i >= segments * 0.8 ? peak : lamp, on);
    ctx.fillRect(x + i * (cell + gap), y, cell, h);
  }
}

/** A numbered disc for the top three. */
export function medal(ctx: Canvas2D, x: number, y: number, r: number, place: number): void {
  ctx.fillStyle = BLACK;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = fat(Math.round(r * 1.25));
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = MEDALS[place - 1] ?? MEDALS[2];
  ctx.fillText(String(place), x, y + r * 0.48);
  ctx.textAlign = "left";
}

export type Mark = (ctx: Canvas2D, x: number, y: number, size: number, color: string) => void;

// ---- marks -------------------------------------------------------------------

export const heart: Mark = (ctx, x, y, size, color) => {
  const s = size / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.3, y, x - s * 0.7, y - s * 1.05, x, y - s * 0.35);
  ctx.bezierCurveTo(x + s * 0.7, y - s * 1.05, x + s * 1.3, y, x, y + s * 0.9);
  ctx.fill();
};

export const diamond: Mark = (ctx, x, y, size, color) => {
  const s = size / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - s, y - s * 0.3);
  ctx.lineTo(x - s * 0.5, y - s * 0.8);
  ctx.lineTo(x + s * 0.5, y - s * 0.8);
  ctx.lineTo(x + s, y - s * 0.3);
  ctx.lineTo(x, y + s);
  ctx.closePath();
  ctx.fill();
};

export const crown: Mark = (ctx, x, y, size, color) => {
  const s = size / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - s, y + s * 0.7);
  ctx.lineTo(x - s, y - s * 0.6);
  ctx.lineTo(x - s * 0.5, y);
  ctx.lineTo(x, y - s * 0.9);
  ctx.lineTo(x + s * 0.5, y);
  ctx.lineTo(x + s, y - s * 0.6);
  ctx.lineTo(x + s, y + s * 0.7);
  ctx.closePath();
  ctx.fill();
};

/** A four-point twinkle. */
export const sparkle: Mark = (ctx, x, y, size, color) => {
  const s = size / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y);
  ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y);
  ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
};

/** A five-point star. */
export const star: Mark = (ctx, x, y, size, color) => {
  const r = size / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    ctx.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
  }
  ctx.closePath();
  ctx.fill();
};

export const plus: Mark = (ctx, x, y, size, color) => {
  const s = size * 0.42;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2.5, size * 0.18);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - s, y);
  ctx.lineTo(x + s, y);
  ctx.moveTo(x, y - s);
  ctx.lineTo(x, y + s);
  ctx.stroke();
};

/** An arrow out of the corner. */
export const share: Mark = (ctx, x, y, size, color) => {
  const s = size * 0.38;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2.5, size * 0.18);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x - s, y + s);
  ctx.lineTo(x + s, y - s);
  ctx.moveTo(x - s * 0.2, y - s);
  ctx.lineTo(x + s, y - s);
  ctx.lineTo(x + s, y + s * 0.2);
  ctx.stroke();
};

export const play: Mark = (ctx, x, y, size, color) => {
  const s = size / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.7, y - s);
  ctx.lineTo(x + s, y);
  ctx.lineTo(x - s * 0.7, y + s);
  ctx.closePath();
  ctx.fill();
};

/** A speech bubble. */
export const bubble: Mark = (ctx, x, y, size, color) => {
  const w = size;
  const h = size * 0.72;
  ctx.fillStyle = color;
  roundRect(ctx, x - w / 2, y - h / 2 - size * 0.08, w, h, h * 0.35);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - w * 0.22, y + h * 0.3);
  ctx.lineTo(x - w * 0.36, y + h * 0.72);
  ctx.lineTo(x + w * 0.04, y + h * 0.3);
  ctx.closePath();
  ctx.fill();
};

export const WAY_MARKS: Record<SupportWay, Mark> = { like: heart, follow: plus, share, gift: diamond };
export const WAY_COLORS: Record<SupportWay, string> = { like: PINK, follow: BLUE, share: GREEN, gift: YELLOW };

/** `fat` or `slim`: a face at a size. */
export type Face = (size: number) => string;

// ---- text --------------------------------------------------------------------

/** Cuts `text` with an ellipsis until it fits `maxWidth` in `font`. */
export function fit(text: string, f: string, maxWidth: number): string {
  const measure = measureWith(f);
  if (measure(text) <= maxWidth) return text;
  let max = text.length;
  while (max > 2 && measure(truncate(text, max)) > maxWidth) max -= 1;
  return truncate(text, max);
}

/** The font a line fits `maxWidth` in, shrinking from `size` down to `minSize`, and the text (cut only once it's as small as it goes). */
export function shrinkToFit(text: string, face: Face, size: number, minSize: number, maxWidth: number): { font: string; text: string; size: number } {
  let s = size;
  while (s > minSize && measureWith(face(s))(text) > maxWidth) s -= 1;
  const f = face(s);
  return { font: f, text: fit(text, f, maxWidth), size: s };
}

/**
 * Breaks `text` into at most `maxLines` lines no wider than `maxWidth`, with
 * `measure`; the last line is cut with an ellipsis if the rest doesn't fit.
 */
export function wrapLines(text: string, maxWidth: number, maxLines: number, measure: (text: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= maxWidth || !line) {
      line = next;
      continue;
    }
    if (lines.length === maxLines - 1) {
      line = `${line} ${words.slice(i).join(" ")}`;
      break;
    }
    lines.push(line);
    line = word;
  }
  if (line) lines.push(line);
  const last = lines.length - 1;
  if (last >= 0 && measure(lines[last] as string) > maxWidth) {
    let cut = lines[last] as string;
    let max = cut.length;
    while (max > 2 && measure(truncate(cut, max)) > maxWidth) max -= 1;
    cut = truncate(cut, max);
    lines[last] = cut;
  }
  return lines;
}

/** Wraps at the biggest size from `size` down to `minSize` where it fits in `maxLines` without cutting. */
export function wrapToFit(text: string, face: Face, size: number, minSize: number, maxWidth: number, maxLines: number): { font: string; size: number; lines: string[] } {
  for (let s = size; ; s -= 1) {
    const f = face(s);
    const measure = measureWith(f);
    const lines = wrapLines(text, maxWidth, maxLines, measure);
    const whole = lines.join(" ") === text.split(/\s+/).filter(Boolean).join(" ");
    if (whole || s <= minSize) return { font: f, size: s, lines };
  }
}

/** One line, shrinking from `size` to `minOne`, if the whole text fits; else two lines from `twoSize` down to `minTwo`. */
export function lineOrTwo(text: string, face: Face, size: number, minOne: number, twoSize: number, minTwo: number, maxWidth: number): { font: string; size: number; lines: string[] } {
  const one = shrinkToFit(text, face, size, minOne, maxWidth);
  if (one.text === text) return { font: one.font, size: one.size, lines: [text] };
  return wrapToFit(text, face, twoSize, minTwo, maxWidth, 2);
}

// ---- words and numbers ----------------------------------------------------------

/** "2:05", "1h05", or "já já" once it's due. */
export function formatCountdown(seconds: number): string {
  const s = Math.ceil(seconds);
  if (s <= 0) return "já já";
  if (s >= 3600) return `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "4:32", "0:07": a short countdown that never says "já já". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 1234 → "1.234", 25300 → "25,3 mil" (pt-BR). */
export function formatCount(n: number): string {
  if (n >= 10_000) return `${(Math.round(n / 100) / 10).toLocaleString("pt-BR")} mil`;
  return n.toLocaleString("pt-BR");
}

/** "15 MIN", "1 H". */
export function windowLabel(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60} H` : `${minutes} MIN`;
}

/** How full a goal's bar is, 0 to 1. */
export function goalFraction(goal: Pick<GoalView, "value" | "target">): number {
  return goal.target > 0 ? Math.max(0, Math.min(1, goal.value / goal.target)) : 0;
}

/** "3.240 / 5.000", "25,3 mil / 50 mil". */
export function goalProgress(goal: Pick<GoalView, "value" | "target">): string {
  return `${formatCount(goal.value)} / ${formatCount(goal.target)}`;
}

/** What's left to reach a goal, the way a viewer counts it: "FALTAM 1.760", "FALTA 1". */
export function goalLeft(goal: Pick<GoalView, "value" | "target">): string {
  const left = Math.max(0, goal.target - goal.value);
  return left === 1 ? "FALTA 1" : `FALTAM ${formatCount(left)}`;
}

/** Close enough to the goal that the panel says so (80% and up, not yet reached). */
export function goalNear(goal: Pick<GoalView, "value" | "target">): boolean {
  const f = goalFraction(goal);
  return f >= 0.8 && f < 1;
}

/** "65%": how far along a goal is, rounded down so it never says 100% before it's reached. */
export function goalPercent(goal: Pick<GoalView, "value" | "target">): string {
  return `${Math.floor(goalFraction(goal) * 100)}%`;
}

/** How much of the countdown ring is left, 1 (just set) to 0 (due). */
export function ringFraction(left: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
}

/** "ESCOLHA DE DUDA": the header of a card where one viewer chooses. */
export function pickHeader(by: string): string {
  return `ESCOLHA DE ${by.toUpperCase()}`;
}

