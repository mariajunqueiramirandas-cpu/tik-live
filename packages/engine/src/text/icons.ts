import { BLACK, BLUE, burstPath, type Canvas2D, GREEN, ORANGE, PINK, RED, SKY, WHITE, YELLOW } from "./kit";

/**
 * What's printed on a gift's sticker (ADR-0052): flat inks and a thick black
 * line, drawn in a -100..100 box around the origin. TikTok names hundreds of
 * gifts; each lands on the closest drawing by name, or on the wrapped box.
 */
export type GiftIcon = "rose" | "heart" | "galaxy" | "rocket" | "lion" | "crown" | "donut" | "perfume" | "money" | "bracelet" | "banana" | "glasses" | "box";

export function giftIcon(name: string): GiftIcon {
  if (/bracelet|pulseira/i.test(name)) return "bracelet";
  if (/banana/i.test(name)) return "banana";
  if (/sunglass|glasses|goggles|[oó]culos/i.test(name)) return "glasses";
  if (/ros[ea]|flower|flor|tulip/i.test(name)) return "rose";
  if (/lion|le[aã]o|tiger|tigre|leop/i.test(name)) return "lion";
  if (/crown|coroa|coroinha|king|queen|rei\b|rainha/i.test(name)) return "crown";
  if (/rocket|foguet|jet|plane|avi[aã]o|interstellar|shuttle/i.test(name)) return "rocket";
  if (/gal[aá]x|univers|planet|star|estrel|cosm|moon|lua|meteor|comet/i.test(name)) return "galaxy";
  if (/donut|doughnut|rosquinha|cake|bolo|ice cream|sorvete|candy|doce|chocolate/i.test(name)) return "donut";
  if (/perfum|cologne/i.test(name)) return "perfume";
  if (/money|dinheiro|gold|ouro|coin|moeda|diamond|diamante|bill/i.test(name)) return "money";
  if (/heart|cora[cç]|love|kiss|beij|amor|hand/i.test(name)) return "heart";
  return "box";
}

const TAU = Math.PI * 2;

/** The colors a sticker's picture is printed over, per drawing. */
export const ICON_INKS: Record<GiftIcon, readonly [string, string]> = {
  rose: [YELLOW, ORANGE],
  heart: [SKY, BLUE],
  galaxy: ["#3A1BB8", "#0E0B3A"],
  rocket: [ORANGE, RED],
  lion: [GREEN, "#00713E"],
  crown: [RED, "#7E0F14"],
  donut: [SKY, "#29A9E0"],
  perfume: [PINK, "#B0125A"],
  money: [GREEN, "#00713E"],
  bracelet: [YELLOW, ORANGE],
  banana: [PINK, "#B0125A"],
  glasses: [YELLOW, ORANGE],
  box: [BLUE, "#0D1F8C"],
};

export function drawIcon(ctx: Canvas2D, icon: GiftIcon, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 200, size / 200);
  ctx.lineWidth = 9;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = BLACK;
  DRAW[icon](ctx);
  ctx.restore();
}

function shape(ctx: Canvas2D, ink: string, path: () => void, line = true): void {
  ctx.beginPath();
  path();
  ctx.fillStyle = ink;
  ctx.fill();
  if (line) ctx.stroke();
}

const DRAW: Record<GiftIcon, (ctx: Canvas2D) => void> = {
  rose(ctx) {
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(2, 10);
    ctx.quadraticCurveTo(12, 60, -8, 96);
    ctx.stroke();
    ctx.strokeStyle = "#009A52";
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 8;
    for (const s of [1, -1]) {
      shape(ctx, GREEN, () => {
        ctx.moveTo(4, s > 0 ? 66 : 52);
        ctx.quadraticCurveTo(s * 26, 18, s * 74, 26);
        ctx.quadraticCurveTo(s * 60, 72, 4, s > 0 ? 66 : 52);
      });
    }
    // Petals from the outside in.
    const petal = (ink: string, cx: number, cy: number, rx: number, ry: number, a: number) => shape(ctx, ink, () => ctx.ellipse(cx, cy, rx, ry, a, 0, TAU));
    petal("#C4121C", -30, -28, 40, 50, -0.35);
    petal("#C4121C", 32, -28, 40, 50, 0.35);
    petal(RED, 0, -14, 44, 40, 0);
    petal("#FF4A44", -14, -44, 34, 38, -0.5);
    petal("#FF4A44", 16, -48, 32, 36, 0.5);
    petal("#C4121C", 1, -50, 20, 24, 0.2);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(1, -50, 9, 0.4, 4.6);
    ctx.stroke();
  },
  heart(ctx) {
    const heart = (s: number) => {
      ctx.moveTo(0, 82 * s);
      ctx.bezierCurveTo(-130 * s, 6 * s, -84 * s, -96 * s, 0, -36 * s);
      ctx.bezierCurveTo(84 * s, -96 * s, 130 * s, 6 * s, 0, 82 * s);
    };
    ctx.lineWidth = 11;
    shape(ctx, PINK, () => heart(1));
    ctx.save();
    ctx.beginPath();
    heart(0.93);
    ctx.clip();
    ctx.fillStyle = "#C4125F";
    ctx.beginPath();
    ctx.ellipse(34, 62, 90, 60, -0.5, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(-38, -26, 26, Math.PI * 0.95, Math.PI * 1.5);
    ctx.stroke();
  },
  galaxy(ctx) {
    ctx.fillStyle = WHITE;
    for (const [x, y, r] of [
      [-78, -62, 5],
      [70, -78, 7],
      [84, 44, 5],
      [-66, 74, 6],
      [18, 88, 4],
      [-92, 12, 4],
    ] as const) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.save();
    ctx.rotate(-0.42);
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.ellipse(0, 0, 100, 34, 0, Math.PI * 0.98, TAU * 1.01);
    ctx.lineWidth = 26;
    ctx.stroke();
    ctx.strokeStyle = YELLOW;
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 9;
    shape(ctx, PINK, () => ctx.arc(0, 0, 58, 0, TAU));
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 53, 0, TAU);
    ctx.clip();
    ctx.rotate(-0.42);
    ctx.fillStyle = ORANGE;
    ctx.fillRect(-60, -26, 120, 14);
    ctx.fillStyle = "#B0125A";
    ctx.fillRect(-60, 14, 120, 50);
    ctx.fillStyle = SKY;
    ctx.fillRect(-60, 22, 120, 9);
    ctx.restore();
    ctx.save();
    ctx.rotate(-0.42);
    ctx.beginPath();
    ctx.ellipse(0, 0, 100, 34, 0, 0.02, Math.PI * 0.98);
    ctx.lineWidth = 26;
    ctx.stroke();
    ctx.strokeStyle = YELLOW;
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.restore();
  },
  rocket(ctx) {
    ctx.rotate(0.6);
    shape(ctx, YELLOW, () => {
      ctx.moveTo(-24, 52);
      ctx.quadraticCurveTo(-34, 84, 0, 104);
      ctx.quadraticCurveTo(34, 84, 24, 52);
    });
    for (const s of [1, -1])
      shape(ctx, RED, () => {
        ctx.moveTo(s * 30, 8);
        ctx.lineTo(s * 66, 46);
        ctx.lineTo(s * 60, 76);
        ctx.lineTo(s * 26, 50);
      });
    shape(ctx, WHITE, () => {
      ctx.moveTo(0, -104);
      ctx.bezierCurveTo(52, -62, 44, 20, 28, 58);
      ctx.lineTo(-28, 58);
      ctx.bezierCurveTo(-44, 20, -52, -62, 0, -104);
    });
    shape(ctx, RED, () => {
      ctx.moveTo(0, -104);
      ctx.bezierCurveTo(20, -88, 32, -70, 37, -50);
      ctx.lineTo(-37, -50);
      ctx.bezierCurveTo(-32, -70, -20, -88, 0, -104);
    });
    shape(ctx, SKY, () => ctx.arc(0, -12, 19, 0, TAU));
  },
  lion(ctx) {
    ctx.fillStyle = "#B4530A";
    burstPath(ctx, 0, 0, 100, 100, 15, 0.24, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ORANGE;
    burstPath(ctx, 0, 2, 78, 78, 13, 0.2, 7);
    ctx.fill();
    for (const s of [1, -1]) shape(ctx, YELLOW, () => ctx.arc(s * 44, -44, 17, 0, TAU));
    shape(ctx, YELLOW, () => ctx.ellipse(0, 6, 54, 56, 0, 0, TAU));
    shape(ctx, WHITE, () => ctx.ellipse(0, 32, 32, 24, 0, 0, TAU), false);
    ctx.fillStyle = BLACK;
    for (const s of [1, -1]) {
      ctx.beginPath();
      ctx.ellipse(s * 22, -8, 8, 11, 0, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * 8, -26);
      ctx.lineTo(s * 38, -34);
      ctx.stroke();
    }
    shape(ctx, BLACK, () => {
      ctx.moveTo(-14, 14);
      ctx.lineTo(14, 14);
      ctx.lineTo(0, 28);
    });
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-22, 40);
    ctx.quadraticCurveTo(-8, 50, 0, 32);
    ctx.quadraticCurveTo(8, 50, 22, 40);
    ctx.stroke();
  },
  crown(ctx) {
    ctx.lineWidth = 11;
    shape(ctx, YELLOW, () => {
      ctx.moveTo(-86, 62);
      ctx.lineTo(-96, -40);
      ctx.lineTo(-46, 4);
      ctx.lineTo(0, -76);
      ctx.lineTo(46, 4);
      ctx.lineTo(96, -40);
      ctx.lineTo(86, 62);
    });
    shape(ctx, "#D98800", () => ctx.rect(-86, 38, 172, 34));
    for (const [x, y, ink] of [
      [-96, -46, PINK],
      [0, -82, SKY],
      [96, -46, PINK],
    ] as const) shape(ctx, ink, () => ctx.arc(x, y, 14, 0, TAU));
    for (const x of [-44, 0, 44]) shape(ctx, x ? SKY : RED, () => ctx.arc(x, 55, 9, 0, TAU), false);
  },
  donut(ctx) {
    ctx.lineWidth = 10;
    shape(ctx, "#D9924A", () => ctx.arc(0, 6, 88, 0, TAU));
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      const r = 76 + 7 * Math.sin(a * 7);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r - 4);
    }
    ctx.fillStyle = PINK;
    ctx.fill();
    ctx.lineWidth = 9;
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * TAU + (i % 3) * 0.2;
      const r = 42 + (i % 3) * 13;
      ctx.strokeStyle = [WHITE, YELLOW, SKY][i % 3] as string;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r - 6, Math.sin(a) * r - 6);
      ctx.lineTo(Math.cos(a) * r + 5 * Math.cos(i * 2.1), Math.sin(a) * r + 5);
      ctx.stroke();
    }
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 10;
    shape(ctx, "#29A9E0", () => ctx.arc(0, 0, 25, 0, TAU));
  },
  perfume(ctx) {
    ctx.lineWidth = 10;
    shape(ctx, YELLOW, () => ctx.rect(-24, -92, 48, 32));
    shape(ctx, WHITE, () => ctx.rect(-16, -60, 32, 18));
    shape(ctx, SKY, () => ctx.roundRect(-62, -42, 124, 130, 26));
    ctx.fillStyle = "#1B86C9";
    ctx.beginPath();
    ctx.roundRect(-56, 10, 112, 72, 20);
    ctx.fill();
    shape(ctx, WHITE, () => ctx.rect(-36, 0, 72, 44));
    ctx.fillStyle = PINK;
    ctx.beginPath();
    ctx.moveTo(0, 38);
    ctx.bezierCurveTo(-32, 18, -18, -4, 0, 12);
    ctx.bezierCurveTo(18, -4, 32, 18, 0, 38);
    ctx.fill();
  },
  money(ctx) {
    for (let i = 2; i >= 0; i--) {
      ctx.save();
      ctx.translate(-8 + i * 9, 14 - i * 26);
      ctx.rotate(-0.14 + i * 0.1);
      shape(ctx, i % 2 ? "#8FF0BC" : "#D3FFE6", () => ctx.rect(-88, -36, 176, 72));
      shape(ctx, GREEN, () => ctx.arc(0, 0, 24, 0, TAU));
      ctx.restore();
    }
  },
  bracelet(ctx) {
    ctx.lineWidth = 44;
    ctx.beginPath();
    ctx.ellipse(0, 4, 72, 58, -0.2, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = SKY;
    ctx.lineWidth = 26;
    ctx.stroke();
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 9;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.5;
      const [x, y] = [Math.cos(a) * 72, 4 + Math.sin(a) * 58];
      shape(ctx, [PINK, YELLOW, WHITE][i % 3] as string, () => ctx.arc(x, y, i === 2 ? 27 : 18, 0, TAU));
    }
  },
  banana(ctx) {
    ctx.lineWidth = 11;
    shape(ctx, YELLOW, () => {
      ctx.moveTo(52, -84);
      ctx.bezierCurveTo(60, -20, 10, 38, -88, 34);
      ctx.bezierCurveTo(-60, 92, 96, 92, 80, -82);
      ctx.closePath();
    });
    shape(ctx, "#7A4A12", () => ctx.rect(48, -100, 34, 22));
    shape(ctx, "#7A4A12", () => ctx.arc(-86, 40, 10, 0, TAU));
    ctx.strokeStyle = "#D98800";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(66, -62);
    ctx.bezierCurveTo(74, 10, 20, 56, -56, 50);
    ctx.stroke();
  },
  glasses(ctx) {
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(-94, -26);
    ctx.lineTo(94, -26);
    ctx.stroke();
    ctx.lineWidth = 11;
    for (const s of [1, -1]) {
      shape(ctx, SKY, () => ctx.roundRect(s > 0 ? 8 : -92, -34, 84, 68, [8, 8, 34, 34]));
      ctx.save();
      ctx.strokeStyle = WHITE;
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(s * 50 + 12, -18);
      ctx.lineTo(s * 50 - 12, 14);
      ctx.stroke();
      ctx.restore();
    }
  },
  box(ctx) {
    ctx.lineWidth = 10;
    shape(ctx, RED, () => ctx.rect(-76, -14, 152, 100));
    shape(ctx, "#FF4A44", () => ctx.rect(-90, -46, 180, 40));
    ctx.fillStyle = YELLOW;
    ctx.fillRect(-17, -42, 34, 124);
    for (const s of [1, -1])
      shape(ctx, YELLOW, () => {
        ctx.moveTo(0, -48);
        ctx.bezierCurveTo(s * 20, -104, s * 84, -100, s * 66, -62);
        ctx.quadraticCurveTo(s * 54, -44, 0, -48);
      });
    shape(ctx, YELLOW, () => ctx.arc(0, -52, 14, 0, TAU));
  },
};
