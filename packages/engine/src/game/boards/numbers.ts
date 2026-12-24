import { BLACK, burstPath, type Canvas2D, fat, KRAFT, ORANGE, paper, RED, setLine, slim, WHITE, YELLOW } from "../../text/kit";
import { measureWith } from "../../text/sprites";
import { Board, BOTTOM, CENTER, LEFT, RIGHT, TOP, WIDTH } from "../board";
import { type RoundScene, trackPosition } from "../model";
import { foot, howTo, loop, winner } from "./common";

type Of<K extends RoundScene["kind"]> = Extract<RoundScene, { kind: K }>;

// ---- guess the number: a flip board and a tape measure ------------------------------------

const TAPE_Y = TOP + 356;
const TAPE_H = 92;
const TAPE_X = LEFT + 34;
const TAPE_W = WIDTH - 68;

/** The range on two flip cards; the tape under them goes dark where the number can't be. */
export function number(b: Board, scene: Of<"number">): void {
  const reveal = scene.phase === "reveal" && scene.answer !== null;
  const low = b.value("low", trackPosition(scene.min, scene.min, scene.max), 70, 13);
  const high = b.value("high", 1, 70, 13);
  const flip = (name: string, age: number, t: number) => {
    const k = Math.min(1, (t - b.label(name).changedAt) / 0.32);
    return k < 1 && age > 0.4 ? Math.abs(Math.cos(Math.PI * k)) * 0.98 + 0.02 : 1;
  };
  if (reveal) {
    b.print1(CENTER - 330, TOP - 4, 660, 340, (ctx) => {
      ctx.shadowColor = "rgba(0,0,0,0.5)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 7;
      ctx.fillStyle = YELLOW;
      burstPath(ctx, 330, 170, 390, 214, 18, 0.2, 4);
      ctx.fill();
      ctx.shadowColor = "transparent";
      card(ctx, 40, 26, 580, 288);
    }, { since: b.since("reveal"), enter: "slam", weight: 1.8 }, 60);
    b.live("answer", CENTER, TOP + 166, 0.5, {
      since: b.since("reveal"),
      at: 0.12,
      move: (p, _t, age) => {
        // The card spins until it lands on the number.
        const k = Math.min(1, age / 0.7);
        p.sy = k < 1 ? Math.abs(Math.cos(age * 26 * (1 - k * 0.55))) * 0.9 + 0.1 : 1;
        p.flash = 0.7 * Math.exp(-Math.max(0, age - 0.7) * 6) * (k >= 1 ? 1 : 0);
      },
    });
  } else {
    const w = 450;
    const h = 300;
    [LEFT, RIGHT - w].forEach((x, i) => {
      const name = i === 0 ? "low" : "high";
      b.print1(x, TOP + 20, w, h, (ctx) => card(ctx, 0, 0, w, h), { at: 0.05 + i * 0.1, enter: "drop", weight: 1 }, 20);
      b.live(name, x + w / 2, TOP + 20 + h / 2 + 8, 0.5, { at: 0.2 + i * 0.1, enter: "cut", move: (p, t, age) => void (p.sy = age < 0.3 ? Math.max(0.02, age / 0.3) : flip(name, age, t)) });
    });
    b.print1(CENTER - 78, TOP + 118, 156, 84, (ctx) => {
      paper(ctx, 0, 0, 156, 84, RED, { seed: 7 });
      setLine(ctx, "ATÉ", 24, 20, 108, 44, WHITE, "fat");
    }, { at: 0.35, enter: "slam", weight: 0.6, rot: -0.06 });
  }
  // The tape, and what's been ruled out.
  b.print1(TAPE_X - 26, TAPE_Y, TAPE_W + 52, TAPE_H, (ctx) => tape(ctx, scene.min, scene.max), { at: 0.25, enter: "left" });
  for (const side of [0, 1])
    b.field("#17120E", TAPE_X, TAPE_Y + 3, TAPE_W, TAPE_H - 6, {
      at: 0.5,
      move: (p) => {
        p.alpha = 0.8;
        if (side === 0) p.x1 = Math.max(0, Math.min(1, low.value));
        else p.x0 = Math.max(0, Math.min(1, high.value));
      },
    });
  const mark = b.value("mark", 0.5, 120, 14);
  if (scene.last || reveal)
    b.print1(CENTER - 26, TAPE_Y - 30, 52, 56, (ctx) => {
      ctx.fillStyle = RED;
      ctx.strokeStyle = BLACK;
      ctx.lineWidth = 7;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(4, 4);
      ctx.lineTo(48, 4);
      ctx.lineTo(26, 50);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }, { since: b.since("mark"), enter: "drop", weight: 0.3, move: (p) => void (p.dx = TAPE_X + mark.value * TAPE_W - CENTER) });
  if (!reveal) {
    b.live("last", CENTER, TAPE_Y + TAPE_H + 52, 0.5, {
      at: 0.4,
      move: (p, t) => {
        const hit = Math.exp(-Math.max(0, t - b.label("last").changedAt) * 9);
        p.sx = p.sy = 1 + 0.18 * hit;
      },
    });
    foot(b);
  } else winner(b, scene.winner, "cravou!", 1);
}

/** A flip card on its two rings. */
function card(ctx: Canvas2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 9;
  ctx.fillStyle = BLACK;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.fillStyle = "#26201B";
  ctx.fillRect(x + 8, y + 8, w - 16, h / 2 - 10);
  ctx.fillStyle = "#1C1713";
  ctx.fillRect(x + 8, y + h / 2 + 2, w - 16, h / 2 - 10);
  ctx.strokeStyle = "#E9E4D8";
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  for (const rx of [x + w * 0.22, x + w * 0.78]) {
    ctx.beginPath();
    ctx.moveTo(rx, y - 14);
    ctx.lineTo(rx, y + 26);
    ctx.stroke();
  }
}

/** A builder's tape from `min` to `max`. */
function tape(ctx: Canvas2D, min: number, max: number): void {
  const w = TAPE_W + 52;
  paper(ctx, 0, 0, w, TAPE_H, YELLOW, { flat: true, lift: 7 });
  ctx.fillStyle = BLACK;
  const step = TAPE_W / 50;
  for (let i = 0; i <= 50; i++) ctx.fillRect(26 + i * step - 1.5, 0, 3, i % 10 === 0 ? 38 : i % 5 === 0 ? 28 : 17);
  ctx.font = slim(36);
  for (let i = 0; i <= 4; i++) {
    const text = String(Math.round(min + ((max - min) * i) / 4));
    const tw = measureWith(slim(36))(text);
    const x = 26 + (TAPE_W * i) / 4;
    ctx.fillText(text, Math.max(12, Math.min(w - 12 - tw, x - tw / 2)), TAPE_H - 12);
  }
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, 0, 10, TAPE_H);
  ctx.fillRect(w - 10, 0, 10, TAPE_H);
}

export function numberLive(b: Board, scene: Of<"number">): void {
  const reveal = scene.phase === "reveal" && scene.answer !== null;
  const at = (n: number) => trackPosition(n, scene.min, scene.max);
  const low = reveal ? (scene.answer as number) : scene.low;
  const high = reveal ? (scene.answer as number) : scene.high;
  // A sliver stays lit around the number itself.
  b.value("low").target = Math.max(0, at(low) - (reveal ? 0.012 : 0));
  b.value("high").target = Math.min(1, at(high) + (reveal ? 0.012 : 0));
  if (reveal) {
    b.value("mark").target = at(scene.answer as number);
    b.say("answer", String(scene.answer), "", { size: 230, face: "fat", ink: YELLOW, maxWidth: 540 });
    return;
  }
  const big = Math.max(String(scene.min).length, String(scene.max).length) > 3 ? 112 : 200;
  b.say("low", String(low), "", { size: big, face: "fat", ink: WHITE, maxWidth: 410 });
  b.say("high", String(high), "", { size: big, face: "fat", ink: WHITE, maxWidth: 410 });
  if (scene.last) {
    b.value("mark").target = at(scene.last.value);
    // The hint is about the secret: "maior" means it's higher than this guess.
    const hint = scene.last.hint === "higher" ? "   É MAIOR!" : scene.last.hint === "lower" ? "   É MENOR!" : "   NA MOSCA!";
    b.say("last", `${scene.last.name}: ${scene.last.value}`, hint, { size: 56, ink: BLACK, rest: RED, paper: WHITE });
  }
  howTo(b, "DIGITE O NÚMERO", scene.guesses, "palpite");
}

// ---- quick math: the bakery's bill ----------------------------------------------------------

/** Sums on bread paper, the way the corner bakery does them. */
export function math(b: Board, scene: Of<"math">): void {
  const reveal = scene.phase === "reveal" && scene.answer !== null;
  const w = 900;
  const h = BOTTOM - TOP - 4;
  const x = CENTER - w / 2;
  const sway = (p: { turn: number }, t: number) => void (p.turn += Math.sin(t * 1.3) * 0.004);
  b.print1(x, TOP, w, h, (ctx) => {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = KRAFT;
    ctx.beginPath();
    // Pinked edges, top and bottom.
    const teeth = 36;
    for (let i = 0; i <= teeth; i++) ctx.lineTo((w * i) / teeth, i % 2 ? 10 : 0);
    for (let i = teeth; i >= 0; i--) ctx.lineTo((w * i) / teeth, i % 2 ? h - 10 : h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // Wrapping-paper print, one ink.
    ctx.fillStyle = "rgba(190,60,20,0.16)";
    for (let j = 0; j < 7; j++) for (let i = 0; i < 9; i++) loaf(ctx, 56 + i * 108 + (j % 2) * 54, 62 + j * 82, 30, true);
    ctx.fillStyle = "#B8341A";
    ctx.fillRect(40, 30, w - 80, 70);
    setLine(ctx, "CONTA DE PADARIA", 66, 46, 520, 38, "#FFF1D6", "fat");
    loaf(ctx, w - 150, 66, 84, false);
  }, { enter: "unroll", rot: -0.01, move: sway });
  const expr = b.fit(scene.expression, w - 110, 1, [210, 190, 170, 150, 132, 116, 100, 88, 76, 64], "fat");
  const ey = TOP + 128;
  b.print1(x, ey, w, 190, (ctx) => {
    ctx.font = fat(expr.size);
    ctx.fillStyle = BLACK;
    ctx.fillText(expr.lines[0] ?? "", (w - (expr.widths[0] ?? 0)) / 2, 95 + expr.size * 0.4);
  }, { at: 0.28, rot: -0.01, move: (p, t, age) => {
    // Written left to right.
    p.x1 = Math.min(1, age / 0.5);
    sway(p, t);
  } });
  b.print1(x + 70, ey + 198, w - 140, 26, (ctx) => {
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(8, 12);
    ctx.quadraticCurveTo((w - 140) * 0.5, 22, w - 150, 9);
    ctx.stroke();
  }, { at: 0.7, move: (p, _t, age) => void (p.x1 = Math.min(1, age / 0.2)) });
  const ay = ey + 226;
  const ah = BOTTOM - 14 - ay;
  if (reveal) {
    const text = String(scene.answer);
    const aw = Math.min(560, Math.max(220, measureWith(fat(ah * 0.95))(text) + 20));
    b.print1(CENTER - aw / 2, ay + 14, aw, ah - 34, (ctx) => setLine(ctx, text, 6, 6, aw - 12, ah - 48, RED, "fat"), { since: b.since("reveal"), enter: "slam", rot: -0.03, weight: 1.8 });
    b.print1(CENTER - aw / 2 - 90, ay - 16, aw + 180, ah + 26, (ctx) => loop(ctx, aw / 2 + 90, ah / 2 + 12, aw / 2 + 62, ah / 2 + 2, RED, 11), {
      since: b.since("reveal"),
      at: 0.35,
      move: (p, _t, age) => void (p.x1 = Math.min(1, age / 0.28)),
    }, 24);
    winner(b, scene.winner, "fez a conta!", 0.9);
  } else {
    b.print1(CENTER - 110, ay + 10, 220, ah - 24, (ctx) => setLine(ctx, "?", 10, 0, 200, ah - 34, RED, "fat"), {
      at: 0.85,
      enter: "pop",
      move: (p, t) => {
        p.turn += Math.sin(t * 3.1) * 0.12;
        p.dy += -Math.abs(Math.sin(t * 3.1)) * 8;
      },
    });
    foot(b);
  }
}

/** A French loaf, the kind every corner sells. As a watermark it's one flat shape. */
function loaf(ctx: Canvas2D, x: number, y: number, size: number, flat: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.35);
  ctx.beginPath();
  ctx.ellipse(0, 0, size, size * 0.46, 0, 0, Math.PI * 2);
  if (flat) {
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.fillStyle = "#F2B04A";
  ctx.fill();
  ctx.strokeStyle = BLACK;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, -size * 0.08, size * 0.62, size * 0.15, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#FFE7B8";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
}

export function mathLive(b: Board, scene: Of<"math">): void {
  if (scene.phase === "open") howTo(b, "DIGITE O RESULTADO", scene.guesses, "palpite");
}
