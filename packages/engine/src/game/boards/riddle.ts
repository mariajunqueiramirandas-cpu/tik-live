import { BLACK, type Canvas2D, fat, paper, setLine, WHITE, YELLOW } from "../../text/kit";
import { blockHeight, Board, BOTTOM, CENTER, isCut, setLines, TOP } from "../board";
import type { RoundScene } from "../model";
import { foot, hintTag, howTo, winner } from "./common";

type Of<K extends RoundScene["kind"]> = Extract<RoundScene, { kind: K }>;

const COVER = "#FFB7D0";
const W = 860;
const LINE_Y = TOP - 2;

/** Cordel: a booklet pegged on a line at the fair, black woodcut on colored paper. The answer is on the back. */
export function riddle(b: Board, scene: Of<"riddle">): void {
  const reveal = scene.phase === "reveal" && scene.answer !== null;
  const top = LINE_Y + 18;
  const tag = scene.hint ? 110 : 0;
  const full = BOTTOM - top;
  const h = full - tag;
  const x = CENTER - W / 2;
  // Pegged at the top, so it swings from there: the turn is around the middle, and the sideways move makes up for it.
  const swing = (p: { turn: number; dx: number }, t: number, age: number) => {
    const a = Math.sin(t * 1.15) * 0.011 + Math.sin(age * 5) * 0.05 * Math.exp(-age * 1.6);
    p.turn += a;
    p.dx -= a * h * 0.5;
  };
  b.print1(-30, LINE_Y - 6, 1140, 46, (ctx) => {
    ctx.strokeStyle = "#F1E4C6";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.quadraticCurveTo(570, 44, 1140, 6);
    ctx.stroke();
  }, { enter: "left" });
  const since = reveal ? b.since("reveal") : 0;
  const turnAt = 0.15;
  // Front.
  b.print1(x, top, W, h, (ctx) => front(ctx, b, scene.riddle, h), {
    at: 0.08,
    enter: "drop",
    weight: 0.7,
    move: (p, t, age) => {
      swing(p, t, age);
      if (!reveal) return;
      const k = (t - since - turnAt) / 0.22;
      p.sx = Math.max(0, Math.min(1, 1 - k));
      if (k >= 1) p.alpha = 0;
      p.light = 0.6 + 0.4 * p.sx;
    },
  });
  if (reveal) {
    b.print1(x, top, W, full, (ctx) => back(ctx, b, scene.answer as string, scene.riddle, full), {
      since,
      at: turnAt + 0.22,
      move: (p, t, age) => {
        swing(p, t, age + 0.3);
        const k = Math.min(1, age / 0.3);
        p.sx = 1 - (1 - k) ** 3;
        p.light = 0.6 + 0.4 * p.sx;
        p.flash = 0.6 * Math.exp(-Math.max(0, age - 0.25) * 7) * (age > 0.25 ? 1 : 0);
      },
    });
  }
  for (const px of [CENTER - 300, CENTER + 300])
    b.print1(px - 16, LINE_Y - 12, 32, 92, (ctx) => {
      ctx.fillStyle = "#E2B26B";
      ctx.strokeStyle = BLACK;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.rect(4, 4, 24, 82);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = BLACK;
      ctx.fillRect(4, 36, 24, 9);
    }, { at: 0.36, enter: "drop", weight: 0.2 });
  if (scene.hint && !reveal) hintTag(b, scene.hint, CENTER, BOTTOM - tag + 10);
  if (reveal) winner(b, scene.winner, "matou a charada!", 1.05);
  else foot(b);
}

/** A border cut with a knife: teeth between two rules. */
function border(ctx: Canvas2D, w: number, h: number, ink: string): void {
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.lineWidth = 3;
  ctx.strokeRect(46, 46, w - 92, h - 92);
  const tooth = 22;
  ctx.beginPath();
  for (let x = 24; x < w - 24 - tooth / 2; x += tooth) {
    ctx.moveTo(x, 21);
    ctx.lineTo(x + tooth, 21);
    ctx.lineTo(x + tooth / 2, 42);
    ctx.moveTo(x, h - 21);
    ctx.lineTo(x + tooth, h - 21);
    ctx.lineTo(x + tooth / 2, h - 42);
  }
  for (let y = 24; y < h - 24 - tooth / 2; y += tooth) {
    ctx.moveTo(21, y);
    ctx.lineTo(21, y + tooth);
    ctx.lineTo(42, y + tooth / 2);
    ctx.moveTo(w - 21, y);
    ctx.lineTo(w - 21, y + tooth);
    ctx.lineTo(w - 42, y + tooth / 2);
  }
  ctx.fill();
}

function front(ctx: Canvas2D, b: Board, text: string, h: number): void {
  paper(ctx, 0, 0, W, h, COVER, { seed: 14, lift: 8 });
  border(ctx, W, h, BLACK);
  const art = h > 440 ? 128 : 0;
  const room = h - 128 - art;
  let f = b.fit(text, W - 170, 3, [84, 76, 70, 64]);
  for (const [lines, size] of [[4, 60], [4, 54], [5, 50], [5, 46], [6, 42], [6, 38]] as const) {
    if (blockHeight(f, 1.2) <= room && !isCut(f, text)) break;
    f = b.fit(text, W - 170, lines, [size]);
  }
  if (art) {
    sun(ctx, W / 2, 128, 40);
    cactus(ctx, 170, 186, 0.9);
    cactus(ctx, W - 170, 186, -0.9);
    ctx.fillStyle = BLACK;
    ctx.fillRect(74, 186, W - 148, 5);
  }
  setLines(ctx, f, W / 2, 64 + art + (room - blockHeight(f, 1.2)) / 2, BLACK, { lineHeight: 1.2 });
}

/** Woodcut sun: a face of ink and wedges for rays. */
function sun(ctx: Canvas2D, x: number, y: number, r: number): void {
  ctx.fillStyle = BLACK;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.moveTo(x + Math.cos(a - 0.12) * r * 1.12, y + Math.sin(a - 0.12) * r * 1.12);
    ctx.lineTo(x + Math.cos(a) * r * (i % 2 ? 1.75 : 1.45), y + Math.sin(a) * r * (i % 2 ? 1.75 : 1.45));
    ctx.lineTo(x + Math.cos(a + 0.12) * r * 1.12, y + Math.sin(a + 0.12) * r * 1.12);
  }
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COVER;
  ctx.font = fat(r * 1.45);
  ctx.fillText("?", x - r * 0.42, y + r * 0.56);
}

/** Mandacaru, the backlands' cactus. */
function cactus(ctx: Canvas2D, x: number, y: number, side: number): void {
  const s = Math.abs(side) * 1.05;
  const d = Math.sign(side);
  ctx.strokeStyle = BLACK;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 24 * s;
  ctx.beginPath();
  ctx.moveTo(x, y - 6);
  ctx.lineTo(x, y - 100 * s);
  ctx.moveTo(x, y - 40 * s);
  ctx.lineTo(x + d * 36 * s, y - 40 * s);
  ctx.lineTo(x + d * 36 * s, y - 78 * s);
  ctx.moveTo(x, y - 54 * s);
  ctx.lineTo(x - d * 34 * s, y - 54 * s);
  ctx.lineTo(x - d * 34 * s, y - 94 * s);
  ctx.stroke();
  // The knife's light lines.
  ctx.strokeStyle = COVER;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y - 8);
  ctx.lineTo(x, y - 98 * s);
  ctx.moveTo(x + d * 36 * s, y - 46 * s);
  ctx.lineTo(x + d * 36 * s, y - 76 * s);
  ctx.moveTo(x - d * 34 * s, y - 60 * s);
  ctx.lineTo(x - d * 34 * s, y - 92 * s);
  ctx.stroke();
}

function back(ctx: Canvas2D, b: Board, answer: string, text: string, h: number): void {
  paper(ctx, 0, 0, W, h, BLACK, { seed: 15, lift: 8 });
  border(ctx, W, h, YELLOW);
  const small = b.fit(text, W - 170, 3, [42, 38, 34, 30]);
  setLines(ctx, small, W / 2, 70, WHITE, { lineHeight: 1.2 });
  const y = 70 + blockHeight(small, 1.2) + 22;
  const f = b.fit(answer.toUpperCase(), W - 150, 2, [150, 130, 112, 98, 86, 74, 64, 54, 46], "fat");
  const room = h - 74 - y;
  if (f.lines.length === 1 && f.size < 150) setLine(ctx, f.lines[0] as string, 78, y + (room - f.size * 0.9) / 2, W - 156, f.size * 0.9, YELLOW, "fat");
  else setLines(ctx, f, W / 2, y + (room - blockHeight(f, 1.05)) / 2, YELLOW, { face: "fat", lineHeight: 1.05 });
}

export function riddleLive(b: Board, scene: Of<"riddle">): void {
  if (scene.phase === "open") howTo(b, "DIGITE A RESPOSTA", scene.guesses, "palpite");
}
