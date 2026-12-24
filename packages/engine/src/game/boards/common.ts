import { GAME_LABELS } from "@tik-live/shared";
import { BLACK, type Canvas2D, fat, KRAFT, PINK, paper, RED, slim, setLine, sheetPath, WHITE, YELLOW } from "../../text/kit";
import { measureWith } from "../../text/sprites";
import { blockHeight, Board, CAP, CENTER, FOOT, HEAD, LEFT, type LabelStyle, noun, RIGHT, setLines, WIDTH } from "../board";
import { ellipsize, formatCount, type RoundScene } from "../model";

/** What every round shares: the header, the clock, the strip with what to type, and the winner's strip. */

/** The strip under the board: what to type, or how it ended. */
export function footer(b: Board, strong: string, rest: string): void {
  if (!strong && !rest) b.label("foot").clear();
  else b.say("foot", strong, rest, FOOT_STYLE);
}
const FOOT_STYLE: LabelStyle = { size: 44, ink: YELLOW, rest: WHITE, paper: BLACK };

/** "37 respostas  digite A, B, C ou D" */
export function howTo(b: Board, action: string, n: number, one: string, many?: string): void {
  footer(b, action, n > 0 ? `   ${formatCount(n)} ${noun(n, one, many)}` : "");
}

export function header(b: Board, scene: RoundScene, accent: string, clock: () => number, seconds: () => number): void {
  const name = GAME_LABELS[scene.kind].toUpperCase();
  const h = 66;
  const room = scene.boosts?.includes("double") ? 520 : 640;
  let size = 46;
  while (size > 30 && measureWith(fat(size))(name) > room - 40) size--;
  const w = measureWith(fat(size))(name) + 44;
  b.print1(
    LEFT,
    HEAD,
    w,
    h,
    (ctx) => {
      paper(ctx, 0, 0, w, h, BLACK, { seed: 11 });
      ctx.font = fat(size);
      ctx.fillStyle = WHITE;
      ctx.fillText(name, 22, h / 2 + size * CAP.fat * 0.5);
    },
    { enter: "left" },
  );
  tab(b, `${scene.round}/${scene.rounds}`, LEFT + w - 6, HEAD + 8, YELLOW, BLACK, 0.05);
  if (scene.boosts?.includes("double")) tab(b, "VALE ×2", LEFT + w + 92, HEAD + 4, PINK, WHITE, 0, "slam", b.since("double"));
  if (scene.phase !== "open" || scene.durationMs <= 0) return;
  // The clock: a strip of tape that runs out, and the seconds on a slip that swells at the end.
  b.field(BLACK, LEFT, HEAD + 76, WIDTH, 16, { at: 0.1, enter: "left" });
  b.field(accent, LEFT + 3, HEAD + 79, WIDTH - 6, 10, {
    at: 0.12,
    enter: "left",
    move: (p, t) => {
      p.x1 = clock();
      if (seconds() <= 5) p.flash = 0.5 + 0.5 * Math.sin(t * 16);
    },
  });
  b.live("clock", RIGHT, HEAD + 34, 1, {
    enter: "pop",
    move: (p, t) => {
      const left = seconds();
      if (left > 5) return;
      // The last five hit one by one.
      const hit = Math.exp(-(t - b.label("clock").changedAt) * 7);
      const s = 1.25 + 0.5 * hit;
      p.sx = s;
      p.sy = s;
      p.dx = -26 * s;
      p.turn = -0.06 + 0.08 * hit;
      p.dy = 6;
    },
  });
}

export function tab(b: Board, text: string, x: number, y: number, ink: string, letters: string, at = 0, enter: "left" | "slam" | "pop" = "left", since?: number, size = 40): number {
  const w = measureWith(slim(size))(text) + 32;
  const h = size * 1.35;
  b.print1(
    x,
    y,
    w,
    h,
    (ctx) => {
      paper(ctx, 0, 0, w, h, ink, { flat: true, lift: 4 });
      ctx.font = slim(size);
      ctx.fillStyle = letters;
      ctx.fillText(text, 16, h / 2 + size * CAP.slim * 0.5);
    },
    { at, enter, rot: 0.02, ...(since === undefined ? {} : { since }) },
  );
  return w;
}

export function foot(b: Board): void {
  b.live("foot", CENTER, FOOT, 0.5, { at: 0.45, enter: "up" });
}

/**
 * The winner, across the whole stage: the name in the biggest type of the
 * round. It lands after the answer, so there's a beat between "what" and "who".
 */
export function winner(b: Board, name: string | null, rest: string, at = 0.95, nobody = "NINGUÉM ACERTOU", y = FOOT - 58): void {
  const h = 116;
  const x = LEFT - 14;
  const w = WIDTH + 28;
  if (!name) {
    b.print1(CENTER - 330, y + 18, 660, 80, (ctx) => {
      paper(ctx, 0, 0, 660, 80, BLACK, { seed: 5 });
      setLine(ctx, nobody, 40, 18, 580, 44, WHITE, "slim");
    }, { since: b.since("reveal"), at, enter: "slam", rot: -0.02, weight: 0.5 });
    return;
  }
  b.print1(
    x,
    y,
    w,
    h,
    (ctx) => {
      paper(ctx, 0, 0, w, h, YELLOW, { torn: true, seed: 31, lift: 8 });
      const tail = 0.3;
      const m = measureWith(slim(40));
      const restW = Math.min(w * tail, m(rest.toUpperCase()) + 10);
      const room = w - restW - 90;
      let size = 84;
      while (size > 44 && measureWith(fat(size))(name.toUpperCase()) > room) size--;
      const f = fat(size);
      const text = ellipsize(name.toUpperCase(), room, measureWith(f));
      const nameW = measureWith(f)(text);
      const left = (w - nameW - restW - 26) / 2;
      ctx.font = f;
      ctx.fillStyle = BLACK;
      ctx.fillText(text, left, h / 2 + size * 0.4);
      ctx.fillStyle = RED;
      ctx.font = slim(40);
      ctx.fillText(rest.toUpperCase(), left + nameW + 26, h / 2 + 17, restW);
    },
    { since: b.since("reveal"), at, enter: "slam", rot: -0.018, weight: 1.6 },
    20,
  );
}

/** Kraft tag on a string: the hint. */
export function hintTag(b: Board, hint: string | null, cx: number, y: number, maxWidth = 960): void {
  if (!hint) return;
  const one = b.fit(hint, maxWidth - 220, 1, [50, 46, 42, 38, 34]);
  const f = one.lines[0]?.endsWith("…") ? b.fit(hint, maxWidth - 220, 2, [36, 33]) : one;
  const w = Math.max(...f.widths) + 220;
  const h = blockHeight(f) + 30;
  b.print1(
    cx - w / 2,
    y,
    w,
    h,
    (ctx) => {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = KRAFT;
      ctx.beginPath();
      ctx.moveTo(38, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(38, h);
      ctx.lineTo(0, h * 0.7);
      ctx.lineTo(0, h * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = "#3A2A18";
      ctx.beginPath();
      ctx.arc(30, h / 2, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = fat(44);
      ctx.fillStyle = RED;
      ctx.fillText("DICA", 54, h / 2 + 18);
      setLines(ctx, f, 194, 15, BLACK, { align: 0 });
    },
    { since: b.since("hint"), at: 0.15, enter: "drop", weight: 0.4, move: (p, _t, age) => void (p.turn += Math.sin(age * 1.7) * 0.012) },
  );
}

/** A stroke of a thick pen, a little uneven: circles, ticks and crosses. */
export function pen(ctx: Canvas2D, ink: string, width: number, path: () => void): void {
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  path();
  ctx.stroke();
}

/** A hand-drawn loop around something: it overshoots where it closes. */
export function loop(ctx: Canvas2D, cx: number, cy: number, rx: number, ry: number, ink: string, width: number): void {
  pen(ctx, ink, width, () => {
    for (let i = 0; i <= 46; i++) {
      const a = -2.5 + (i / 40) * Math.PI * 2;
      const k = 1 + 0.05 * Math.sin(i * 0.31) + i * 0.0016;
      const x = cx + Math.cos(a) * rx * k;
      const y = cy + Math.sin(a) * ry * k;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  });
}

/** A rubber stamp: letters in a frame, the ink missing in places. */
export function stamp(b: Board, text: string, cx: number, cy: number, w: number, h: number, ink: string, at: number, rot = -0.13, weight = 1.4): void {
  b.print1(
    cx - w / 2,
    cy - h / 2,
    w,
    h,
    (ctx) => {
      paper(ctx, 0, 0, w, h, ink, { torn: true, seed: 8, lift: 9 });
      ctx.strokeStyle = WHITE;
      ctx.lineWidth = 5;
      sheetPath(ctx, 18, 18, w - 36, h - 36, 3);
      ctx.stroke();
      setLine(ctx, text, 40, h * 0.26, w - 80, h * 0.48, WHITE, "fat");
    },
    { since: b.since("reveal"), at, enter: "slam", rot, weight },
    22,
  );
}
