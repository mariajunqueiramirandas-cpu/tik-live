import type { Outfit } from "@tik-live/shared";
import { BLACK, BLUE, GREEN, ORANGE, paper, PINK, RED, setLine, SKY, slim, WHITE, YELLOW, type Canvas2D } from "./kit";

/**
 * What a gift puts on the host (ADR-0054), printed like the host itself:
 * flat inks with a black line around them. Drawn around a body of radius
 * 100 with its center at 0, 0; the face stays clear.
 */
export const OUTFIT_BOX = { width: 340, height: 350, x: 170, y: 215 } as const;

const TAU = Math.PI * 2;

export function print(ctx: Canvas2D, ink: string, path: () => void): void {
  ctx.beginPath();
  path();
  ctx.fillStyle = ink;
  ctx.fill();
  ctx.stroke();
}

const DRAW: Record<Outfit, (ctx: Canvas2D) => void> = {
  cartola(ctx) {
    ctx.rotate(-0.12);
    print(ctx, "#2B2530", () => {
      ctx.moveTo(-54, -84);
      ctx.lineTo(-62, -186);
      ctx.quadraticCurveTo(0, -200, 62, -186);
      ctx.lineTo(54, -84);
      ctx.closePath();
    });
    print(ctx, RED, () => {
      ctx.moveTo(-57, -104);
      ctx.lineTo(-58, -130);
      ctx.quadraticCurveTo(0, -120, 58, -130);
      ctx.lineTo(57, -104);
      ctx.closePath();
    });
    print(ctx, "#2B2530", () => ctx.ellipse(0, -84, 98, 17, 0, 0, TAU));
  },
  palhaço(ctx) {
    for (const side of [-1, 1]) {
      print(ctx, ORANGE, () => ctx.arc(side * 104, -22, 30, 0, TAU));
      print(ctx, YELLOW, () => ctx.arc(side * 98, -62, 33, 0, TAU));
      print(ctx, PINK, () => ctx.arc(side * 68, -96, 31, 0, TAU));
    }
    print(ctx, BLUE, () => {
      ctx.moveTo(-40, -92);
      ctx.lineTo(6, -190);
      ctx.lineTo(42, -92);
      ctx.closePath();
    });
    print(ctx, YELLOW, () => ctx.arc(6, -190, 14, 0, TAU));
    print(ctx, RED, () => ctx.arc(0, 14, 17, 0, TAU));
  },
  boiadeiro(ctx) {
    ctx.rotate(0.07);
    print(ctx, "#A85A1E", () => {
      ctx.moveTo(-58, -86);
      ctx.bezierCurveTo(-66, -150, -48, -178, -24, -168);
      ctx.quadraticCurveTo(0, -152, 24, -168);
      ctx.bezierCurveTo(48, -178, 66, -150, 58, -86);
      ctx.closePath();
    });
    print(ctx, YELLOW, () => ctx.rect(-59, -108, 118, 17));
    print(ctx, "#C4722B", () => {
      ctx.moveTo(-140, -112);
      ctx.quadraticCurveTo(-100, -74, 0, -78);
      ctx.quadraticCurveTo(100, -74, 140, -112);
      ctx.quadraticCurveTo(110, -52, 0, -56);
      ctx.quadraticCurveTo(-110, -52, -140, -112);
      ctx.closePath();
    });
  },
  diabinho(ctx) {
    for (const side of [-1, 1]) {
      print(ctx, RED, () => {
        ctx.moveTo(side * 34, -92);
        ctx.quadraticCurveTo(side * 58, -128, side * 48, -168);
        ctx.quadraticCurveTo(side * 104, -132, side * 82, -58);
        ctx.quadraticCurveTo(side * 60, -84, side * 34, -92);
        ctx.closePath();
      });
    }
    print(ctx, RED, () => {
      ctx.moveTo(-15, 78);
      ctx.quadraticCurveTo(0, 90, 15, 78);
      ctx.lineTo(0, 122);
      ctx.closePath();
    });
  },
  pirata(ctx) {
    print(ctx, "#2B2530", () => {
      ctx.moveTo(-122, -70);
      ctx.quadraticCurveTo(-96, -176, 0, -172);
      ctx.quadraticCurveTo(96, -176, 122, -70);
      ctx.quadraticCurveTo(0, -112, -122, -70);
      ctx.closePath();
    });
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.arc(0, -136, 17, 0, TAU);
    ctx.rect(-9, -125, 18, 14);
    ctx.fill();
    ctx.fillStyle = BLACK;
    for (const x of [-7, 7]) {
      ctx.beginPath();
      ctx.arc(x, -137, 4.6, 0, TAU);
      ctx.fill();
    }
    // The patch, on its string.
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-84, -46);
    ctx.lineTo(92, -22);
    ctx.stroke();
    print(ctx, "#2B2530", () => ctx.ellipse(38, -14, 26, 28, 0, 0, TAU));
  },
  flor(ctx) {
    const inks = [PINK, YELLOW, SKY, PINK, ORANGE, YELLOW, SKY];
    ctx.lineWidth = 12;
    ctx.strokeStyle = GREEN;
    ctx.beginPath();
    ctx.arc(0, 0, 92, Math.PI * 1.14, Math.PI * 1.86);
    ctx.stroke();
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 5;
    inks.forEach((ink, i) => {
      const a = Math.PI * (1.14 + (0.72 * i) / (inks.length - 1));
      const x = Math.cos(a) * 95;
      const y = Math.sin(a) * 95;
      const r = i % 2 ? 15 : 19;
      print(ctx, ink, () => {
        for (let k = 0; k < 5; k++) {
          const b = (k / 5) * TAU + i;
          ctx.moveTo(x + Math.cos(b) * r * 0.8 + r * 0.72, y + Math.sin(b) * r * 0.8);
          ctx.arc(x + Math.cos(b) * r * 0.8, y + Math.sin(b) * r * 0.8, r * 0.72, 0, TAU);
        }
      });
      ctx.fillStyle = ink === YELLOW ? ORANGE : YELLOW;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.55, 0, TAU);
      ctx.fill();
    });
  },
};

/** Draws an outfit into a sheet of OUTFIT_BOX's size. */
export function drawOutfit(ctx: Canvas2D, outfit: Outfit): void {
  ctx.save();
  ctx.translate(OUTFIT_BOX.x, OUTFIT_BOX.y);
  ctx.lineWidth = 7;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = BLACK;
  DRAW[outfit](ctx);
  ctx.restore();
}

export const BADGE = { width: 320, height: 104 } as const;

/** The host's name badge, the way they are at any event: "OLÁ, MEU NOME É". */
export function drawNameBadge(ctx: Canvas2D, name: string): void {
  const { width, height } = BADGE;
  paper(ctx, 0, 0, width, height, WHITE, { seed: 131, flat: true });
  ctx.fillStyle = RED;
  ctx.fillRect(5, 5, width - 10, 34);
  ctx.font = slim(25);
  ctx.textAlign = "center";
  ctx.fillStyle = WHITE;
  ctx.fillText("OLÁ, MEU NOME É", width / 2, 32);
  ctx.textAlign = "left";
  setLine(ctx, name.toUpperCase(), 16, 48, width - 32, 43, BLACK);
}
