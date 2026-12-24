import type { BotMode } from "@tik-live/shared";
import { BLACK, BLUE, burstPath, GREEN, halftone, type Canvas2D, ORANGE, PINK, RED, SKY, WHITE, YELLOW } from "../text/kit";
import { roundRect } from "../text/sprites";
import type { Atlas } from "./pen";

/**
 * The arcade's cut-outs (ADR-0053): flat ink with a thick black edge, like
 * figures cut from the same posters as the rest of the stage, so they read on
 * a phone through TikTok's compression.
 */
const EDGE = 6;

type Draw = () => void;

/** Fills and edges whatever path `path` lays down. */
function ink(ctx: Canvas2D, fill: string | null, path: Draw, edge = EDGE): void {
  ctx.beginPath();
  path();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (edge) {
    ctx.lineWidth = edge;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = BLACK;
    ctx.stroke();
  }
}

const oval = (ctx: Canvas2D, x: number, y: number, rx: number, ry = rx, turn = 0) => () => ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
const box = (ctx: Canvas2D, x: number, y: number, w: number, h: number, r: number) => () => roundRectPath(ctx, x, y, w, h, r);
function roundRectPath(ctx: Canvas2D, x: number, y: number, w: number, h: number, r: number): void {
  roundRect(ctx, x, y, w, h, Math.min(r, w / 2, h / 2));
}
const poly = (ctx: Canvas2D, ...points: number[]) => () => {
  for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i] as number, points[i + 1] as number);
  ctx.closePath();
};

export type Face = "ok" | "panic" | "dead";
export const FACES: readonly Face[] = ["ok", "panic", "dead"];
export const MODE_INK: Record<BotMode, string> = { safe: SKY, normal: YELLOW, wild: PINK };

/** The robot's head: a TV with a face, in its mode's color and hat. 130 × 140. */
function head(ctx: Canvas2D, mode: BotMode, face: Face): void {
  const color = MODE_INK[mode];
  // Antenna.
  ink(ctx, null, () => (ctx.moveTo(65, 40), ctx.lineTo(mode === "wild" ? 50 : 65, 14)), 6);
  ink(ctx, face === "dead" ? "#6B625B" : RED, oval(ctx, mode === "wild" ? 48 : 65, 13, 9));
  // Ears and shell.
  ink(ctx, "#3A332E", box(ctx, 6, 66, 18, 36, 6));
  ink(ctx, "#3A332E", box(ctx, 106, 66, 18, 36, 6));
  ink(ctx, color, box(ctx, 16, 38, 98, 92, 22));
  // Screen.
  ink(ctx, BLACK, box(ctx, 27, 52, 76, 60, 14), 0);
  ctx.fillStyle = WHITE;
  ctx.strokeStyle = WHITE;
  ctx.lineCap = "round";
  ctx.lineWidth = 6;
  if (face === "dead") {
    for (const x of [48, 82]) {
      ctx.beginPath();
      ctx.moveTo(x - 8, 66);
      ctx.lineTo(x + 8, 82);
      ctx.moveTo(x + 8, 66);
      ctx.lineTo(x - 8, 82);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(50, 100);
    ctx.quadraticCurveTo(65, 90, 80, 100);
    ctx.stroke();
  } else if (face === "panic") {
    for (const x of [47, 83]) {
      ctx.beginPath();
      ctx.arc(x, 73, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = BLACK;
      ctx.beginPath();
      ctx.arc(x, 73, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = WHITE;
    }
    ctx.beginPath();
    ctx.ellipse(65, 99, 13, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    if (mode === "wild") {
      // Eyes slanted, teeth out.
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(65 + s * 7, 77);
        ctx.lineTo(65 + s * 30, 63);
        ctx.lineTo(65 + s * 28, 81);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillRect(44, 91, 42, 13);
      ctx.fillStyle = BLACK;
      for (const x of [54, 65, 76]) ctx.fillRect(x - 1.5, 91, 3, 13);
    } else {
      const open = mode === "safe" ? 12 : 10;
      for (const x of [48, 82]) {
        ctx.beginPath();
        ctx.ellipse(x, 73, 8, open, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      if (mode === "safe") {
        ctx.moveTo(50, 98);
        for (let i = 1; i <= 4; i++) ctx.lineTo(50 + i * 7.5, 98 + (i % 2 ? -5 : 5));
      } else {
        ctx.moveTo(52, 94);
        ctx.quadraticCurveTo(66, 106, 82, 92);
      }
      ctx.stroke();
    }
  }
  // What it wears: a safety helmet, a cap, a headband.
  if (mode === "safe") {
    ink(ctx, WHITE, () => {
      ctx.moveTo(14, 48);
      ctx.bezierCurveTo(16, 14, 114, 14, 116, 48);
      ctx.closePath();
    });
    ink(ctx, RED, box(ctx, 56, 20, 18, 28, 4), 4);
  } else if (mode === "normal") {
    ink(ctx, BLUE, () => {
      ctx.moveTo(20, 46);
      ctx.bezierCurveTo(24, 16, 100, 16, 106, 46);
      ctx.closePath();
    });
    ink(ctx, BLUE, box(ctx, 74, 40, 54, 12, 6));
  } else {
    ink(ctx, RED, box(ctx, 13, 40, 104, 15, 4), 5);
    ink(ctx, RED, poly(ctx, 112, 44, 129, 34, 126, 50, 129, 62), 4);
  }
}

function legs(ctx: Canvas2D, x: number, y: number, color: string): void {
  for (const s of [-1, 1]) {
    ink(ctx, color, box(ctx, x + s * 20 - 11, y, 22, 40, 6));
    ink(ctx, BLACK, box(ctx, x + s * 24 - 18, y + 34, 36, 14, 7), 0);
  }
}

function car(ctx: Canvas2D, w: number, h: number, color: string, stripe?: string): void {
  // From above, nose to the right.
  ink(ctx, "#2B2622", box(ctx, 18, 3, 28, h - 6, 5), 0);
  ink(ctx, "#2B2622", box(ctx, w - 48, 3, 28, h - 6, 5), 0);
  ink(ctx, color, box(ctx, 5, 9, w - 10, h - 18, 18));
  ink(ctx, "#1B2A3A", box(ctx, w * 0.6, 15, 24, h - 30, 7), 4);
  ink(ctx, "#1B2A3A", box(ctx, 20, 17, 14, h - 34, 5), 4);
  if (stripe) {
    ctx.fillStyle = stripe;
    ctx.fillRect(42, h / 2 - 5, w * 0.6 - 48, 10);
  }
  ctx.fillStyle = "#FFF3A6";
  ctx.fillRect(w - 13, 14, 7, 11);
  ctx.fillRect(w - 13, h - 25, 7, 11);
}

export function paintSprites(a: Atlas): void {
  for (const mode of ["safe", "normal", "wild"] as const) for (const face of FACES) a.add(`head-${mode}-${face}`, 134, 140, (ctx) => head(ctx, mode, face));

  // ---- the waiter --------------------------------------------------------------
  a.add("waiter", 170, 150, (ctx) => {
    legs(ctx, 85, 94, "#2B2622");
    // Arms up and out, steadying.
    ink(ctx, null, () => (ctx.moveTo(56, 48), ctx.quadraticCurveTo(26, 56, 16, 28)), 24);
    ink(ctx, null, () => (ctx.moveTo(114, 48), ctx.quadraticCurveTo(144, 56, 154, 28)), 24);
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 13;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(85 + s * 29, 48);
      ctx.quadraticCurveTo(85 + s * 59, 56, 85 + s * 69, 30);
      ctx.stroke();
    }
    ink(ctx, WHITE, box(ctx, 48, 24, 74, 78, 16));
    ink(ctx, RED, () => {
      ctx.moveTo(50, 66);
      ctx.lineTo(120, 66);
      ctx.lineTo(116, 112);
      ctx.lineTo(54, 112);
      ctx.closePath();
    });
    ink(ctx, BLACK, poly(ctx, 85, 38, 68, 29, 68, 47), 2);
    ink(ctx, BLACK, poly(ctx, 85, 38, 102, 29, 102, 47), 2);
  });
  const china = (rim: string, w: number, h: number) => (ctx: Canvas2D) => {
    ink(ctx, WHITE, () => {
      ctx.moveTo(4, 5);
      ctx.lineTo(w - 4, 5);
      ctx.quadraticCurveTo(w - 16, h - 4, w * 0.68, h - 4);
      ctx.lineTo(w * 0.32, h - 4);
      ctx.quadraticCurveTo(16, h - 4, 4, 5);
      ctx.closePath();
    }, 5);
    ctx.fillStyle = rim;
    ctx.fillRect(16, 7, w - 32, 4);
  };
  a.add("dish-0", 132, 22, china(BLUE, 132, 22));
  a.add("dish-1", 78, 40, (ctx) => {
    ink(ctx, null, () => ctx.arc(62, 18, 10, -1.4, 1.4), 7);
    ink(ctx, ORANGE, () => {
      ctx.moveTo(12, 4);
      ctx.lineTo(60, 4);
      ctx.lineTo(54, 36);
      ctx.lineTo(18, 36);
      ctx.closePath();
    }, 5);
    ctx.fillStyle = "#FFC79B";
    ctx.fillRect(21, 9, 7, 22);
  });
  a.add("dish-2", 104, 32, (ctx) => {
    ink(ctx, GREEN, () => {
      ctx.moveTo(4, 4);
      ctx.lineTo(100, 4);
      ctx.quadraticCurveTo(94, 28, 70, 28);
      ctx.lineTo(34, 28);
      ctx.quadraticCurveTo(10, 28, 4, 4);
      ctx.closePath();
    }, 5);
  });
  a.add("dish-3", 112, 46, (ctx) => {
    ink(ctx, "#7A3E1D", box(ctx, 14, 12, 84, 26, 5), 5);
    ink(ctx, PINK, () => {
      ctx.moveTo(12, 18);
      ctx.lineTo(12, 8);
      ctx.lineTo(100, 8);
      ctx.lineTo(100, 18);
      for (let i = 0; i < 4; i++) ctx.quadraticCurveTo(100 - i * 22 - 11, 32, 100 - (i + 1) * 22, 18);
      ctx.closePath();
    }, 5);
    ink(ctx, WHITE, box(ctx, 5, 37, 102, 7, 3), 4);
  });
  a.add("dish-4", 112, 50, (ctx) => {
    ink(ctx, null, () => ctx.arc(24, 28, 13, 1.6, 4.7), 7);
    ink(ctx, null, () => (ctx.moveTo(84, 34), ctx.quadraticCurveTo(98, 28, 104, 12)), 12);
    ink(ctx, SKY, oval(ctx, 56, 29, 33, 18), 5);
    ink(ctx, SKY, box(ctx, 42, 5, 28, 9, 4), 4);
  });
  a.add("dish-5", 122, 64, (ctx) => {
    ink(ctx, GREEN, oval(ctx, 61, 33, 56, 27));
    ctx.strokeStyle = "#087A43";
    ctx.lineWidth = 7;
    for (const x of [30, 52, 74, 95]) {
      ctx.beginPath();
      ctx.moveTo(x, 12);
      ctx.quadraticCurveTo(x + (x - 61) * 0.35, 33, x, 54);
      ctx.stroke();
    }
  });
  a.add("dish-6", 190, 98, (ctx) => {
    ink(ctx, "#2A211C", box(ctx, 8, 6, 174, 62, 8));
    ink(ctx, WHITE, box(ctx, 16, 44, 158, 24, 3), 4);
    ctx.fillStyle = BLACK;
    for (let i = 1; i < 13; i++) if (i % 7 !== 3 && i % 7 !== 0) ctx.fillRect(12 + i * 12, 44, 7, 13);
    for (const x of [22, 158]) ink(ctx, "#2A211C", box(ctx, x, 70, 12, 24, 3), 4);
  });
  a.add("cat", 130, 100, (ctx) => {
    ink(ctx, null, () => (ctx.moveTo(24, 74), ctx.quadraticCurveTo(-4, 50, 14, 22)), 15);
    ctx.strokeStyle = ORANGE;
    ctx.lineWidth = 7;
    ctx.stroke();
    ink(ctx, ORANGE, oval(ctx, 54, 72, 38, 24));
    ink(ctx, ORANGE, () => {
      ctx.moveTo(66, 42);
      ctx.lineTo(66, 12);
      ctx.lineTo(82, 26);
      ctx.lineTo(104, 26);
      ctx.lineTo(120, 12);
      ctx.lineTo(120, 46);
      ctx.quadraticCurveTo(118, 70, 93, 70);
      ctx.quadraticCurveTo(66, 70, 66, 42);
    });
    ctx.fillStyle = WHITE;
    for (const x of [82, 105]) {
      ctx.beginPath();
      ctx.ellipse(x, 43, 8, 9, 0, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = BLACK;
    for (const x of [82, 105]) ctx.fillRect(x - 2, 36, 4, 14);
    ink(ctx, PINK, poly(ctx, 89, 54, 98, 54, 93.5, 60), 2);
    ctx.strokeStyle = "#A8450A";
    ctx.lineWidth = 6;
    for (const x of [36, 50, 64]) {
      ctx.beginPath();
      ctx.moveTo(x, 52);
      ctx.lineTo(x - 3, 68);
      ctx.stroke();
    }
  });
  a.add("fly", 56, 44, (ctx) => {
    ink(ctx, "#DDF3FF", oval(ctx, 18, 14, 14, 9, 0.5), 3);
    ink(ctx, "#DDF3FF", oval(ctx, 38, 14, 14, 9, -0.5), 3);
    ink(ctx, "#2B2622", oval(ctx, 28, 28, 15, 11), 3);
    ink(ctx, RED, oval(ctx, 20, 26, 5), 2);
    ink(ctx, RED, oval(ctx, 36, 26, 5), 2);
  });
  a.add("banana", 90, 50, (ctx) => {
    for (const t of [-0.9, 0, 0.9]) {
      ctx.save();
      ctx.translate(45, 14);
      ctx.rotate(t);
      ink(ctx, YELLOW, oval(ctx, 0, 18, 9, 22), 5);
      ctx.restore();
    }
    ink(ctx, "#8A5A12", box(ctx, 39, 2, 12, 15, 4), 4);
  });
  a.add("hand", 130, 96, (ctx) => {
    ink(ctx, GREEN, box(ctx, 2, 32, 46, 48, 6));
    ink(ctx, WHITE, box(ctx, 42, 24, 62, 62, 20));
    for (let i = 0; i < 4; i++) ink(ctx, WHITE, box(ctx, 88, 22 + i * 16, 38, 16, 8), 5);
    ink(ctx, WHITE, box(ctx, 56, 4, 20, 34, 10), 5);
  });

  // ---- the ice -----------------------------------------------------------------
  a.add("ice-2", 60, 60, (ctx) => {
    ctx.fillStyle = "#E9F8FF";
    ctx.fillRect(0, 0, 60, 60);
    ctx.fillStyle = "#CDEBFA";
    ctx.fillRect(0, 54, 60, 6);
    ctx.fillRect(54, 0, 6, 60);
    ctx.fillStyle = WHITE;
    ctx.fillRect(8, 8, 18, 5);
    ctx.fillRect(8, 17, 9, 5);
  });
  a.add("ice-1", 60, 60, (ctx) => {
    ctx.fillStyle = "#A9DDF5";
    ctx.fillRect(0, 0, 60, 60);
    ctx.strokeStyle = "#2F7FA8";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(2, 20);
    ctx.lineTo(22, 26);
    ctx.lineTo(32, 14);
    ctx.lineTo(58, 22);
    ctx.moveTo(22, 26);
    ctx.lineTo(28, 42);
    ctx.lineTo(18, 58);
    ctx.moveTo(28, 42);
    ctx.lineTo(56, 46);
    ctx.stroke();
  });
  a.add("ice-0", 60, 60, (ctx) => {
    ctx.fillStyle = "#0E5E94";
    ctx.fillRect(0, 0, 60, 60);
    ctx.fillStyle = "#0A4C7A";
    ctx.fillRect(0, 0, 60, 12);
    ctx.strokeStyle = "#5FB6E0";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(10, 36);
    ctx.quadraticCurveTo(18, 28, 26, 36);
    ctx.quadraticCurveTo(34, 44, 44, 36);
    ctx.stroke();
  });
  const penguin = (scarf: string | null) => (ctx: Canvas2D) => {
    for (const x of [26, 50]) ink(ctx, ORANGE, oval(ctx, x, 78, 11, 6), 4);
    ink(ctx, "#26282E", oval(ctx, 9, 48, 7, 18, 0.35), 4);
    ink(ctx, "#26282E", oval(ctx, 67, 48, 7, 18, -0.35), 4);
    ink(ctx, "#26282E", oval(ctx, 38, 42, 28, 36), 5);
    ink(ctx, WHITE, oval(ctx, 38, 50, 19, 25), 0);
    ctx.fillStyle = WHITE;
    for (const x of [28, 48]) {
      ctx.beginPath();
      ctx.arc(x, 26, 8, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = BLACK;
    for (const x of [30, 46]) {
      ctx.beginPath();
      ctx.arc(x, 27, 4, 0, 7);
      ctx.fill();
    }
    ink(ctx, ORANGE, poly(ctx, 29, 34, 47, 34, 38, 44), 3);
    if (scarf) ink(ctx, scarf, box(ctx, 14, 45, 48, 10, 5), 4);
  };
  a.add("penguin", 76, 88, penguin(null));
  a.add("penguin-red", 76, 88, penguin(RED));
  a.add("penguin-green", 76, 88, penguin(GREEN));
  a.add("fish", 76, 50, (ctx) => {
    ink(ctx, ORANGE, poly(ctx, 50, 25, 72, 6, 72, 44), 5);
    ink(ctx, ORANGE, oval(ctx, 32, 25, 28, 18), 5);
    ink(ctx, WHITE, oval(ctx, 20, 21, 7), 3);
    ctx.fillStyle = BLACK;
    ctx.fillRect(17, 19, 5, 5);
    ctx.strokeStyle = "#B3480A";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(30, 25, 11, -0.9, 0.9);
    ctx.stroke();
  });
  a.add("seal", 96, 84, (ctx) => {
    ink(ctx, "#6E7C8C", () => {
      ctx.moveTo(8, 76);
      ctx.quadraticCurveTo(8, 12, 48, 8);
      ctx.quadraticCurveTo(88, 12, 88, 76);
      ctx.closePath();
    });
    ink(ctx, "#C9D3DC", oval(ctx, 48, 46, 22, 14), 4);
    ink(ctx, BLACK, oval(ctx, 48, 38, 7, 5), 0);
    for (const x of [30, 66]) ink(ctx, BLACK, oval(ctx, x, 28, 6), 0);
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 3;
    for (const y of [44, 52]) {
      ctx.beginPath();
      ctx.moveTo(34, y);
      ctx.lineTo(14, y - 3);
      ctx.moveTo(62, y);
      ctx.lineTo(82, y - 3);
      ctx.stroke();
    }
  });
  a.add("orca", 230, 250, (ctx) => {
    ink(ctx, "#1C1E24", () => {
      ctx.moveTo(30, 250);
      ctx.quadraticCurveTo(20, 60, 115, 8);
      ctx.quadraticCurveTo(210, 60, 200, 250);
      ctx.closePath();
    }, 8);
    ink(ctx, WHITE, () => {
      ctx.moveTo(62, 250);
      ctx.quadraticCurveTo(66, 160, 115, 150);
      ctx.quadraticCurveTo(164, 160, 168, 250);
    }, 0);
    for (const s of [-1, 1]) {
      ink(ctx, WHITE, oval(ctx, 115 + s * 48, 92, 14, 24, s * 0.4), 0);
      ink(ctx, BLACK, oval(ctx, 115 + s * 36, 118, 6), 0);
    }
    ink(ctx, "#B3202B", () => {
      ctx.moveTo(70, 138);
      ctx.quadraticCurveTo(115, 104, 160, 138);
      ctx.quadraticCurveTo(115, 206, 70, 138);
    });
    ctx.fillStyle = WHITE;
    for (let i = 0; i < 6; i++) {
      const x = 80 + i * 13;
      ctx.beginPath();
      ctx.moveTo(x, 130 - Math.sin(((i + 0.5) / 6) * Math.PI) * 10);
      ctx.lineTo(x + 10, 130 - Math.sin(((i + 0.5) / 6) * Math.PI) * 10);
      ctx.lineTo(x + 5, 146);
      ctx.fill();
    }
  });
  a.add("shadow", 120, 60, (ctx) => {
    ctx.fillStyle = "rgba(21,17,14,0.32)";
    ctx.beginPath();
    ctx.ellipse(60, 30, 58, 28, 0, 0, 7);
    ctx.fill();
  });

  // ---- the lava ----------------------------------------------------------------
  const ledge = (top: string, side: string) => (ctx: Canvas2D) => {
    ink(ctx, side, () => {
      ctx.moveTo(6, 12);
      ctx.lineTo(214, 12);
      ctx.lineTo(196, 40);
      ctx.lineTo(160, 46);
      ctx.lineTo(136, 62);
      ctx.lineTo(96, 50);
      ctx.lineTo(60, 60);
      ctx.lineTo(26, 40);
      ctx.closePath();
    });
    ink(ctx, top, box(ctx, 4, 4, 212, 20, 9));
  };
  a.add("ledge", 220, 68, ledge("#FFB45C", "#7B3B2A"));
  a.add("ledge-moving", 220, 68, ledge(SKY, "#31506B"));
  a.add("ledge-broken", 220, 68, (ctx, w, h) => {
    ledge("#E8C9A8", "#7B3B2A")(ctx);
    void w;
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (const x of [52, 110, 160]) {
      ctx.moveTo(x, 4);
      ctx.lineTo(x + 12, 22);
      ctx.lineTo(x - 4, 36);
      ctx.lineTo(x + 6, h - 18);
    }
    ctx.stroke();
  });
  a.add("lava-top", 540, 70, (ctx, w, h) => {
    const wave = (y: number) => {
      ctx.moveTo(-10, h + 10);
      ctx.lineTo(-10, y);
      for (let i = 0; i < 6; i++) ctx.quadraticCurveTo(i * 90 + 22.5, y - 26, i * 90 + 45, y), ctx.quadraticCurveTo(i * 90 + 67.5, y + 26, i * 90 + 90, y);
      ctx.lineTo(w + 10, h + 10);
    };
    ink(ctx, YELLOW, () => wave(26), 7);
    ctx.beginPath();
    wave(46);
    ctx.fillStyle = ORANGE;
    ctx.fill();
  });
  a.add("lava-fill", 16, 16, (ctx) => {
    ctx.fillStyle = ORANGE;
    ctx.fillRect(0, 0, 16, 16);
  });
  a.add("lava-deep", 16, 16, (ctx) => {
    ctx.fillStyle = "#D93A14";
    ctx.fillRect(0, 0, 16, 16);
  });
  a.add("meteor", 130, 130, (ctx) => {
    burstPath(ctx, 65, 65, 62, 62, 11, 0.22, 4);
    ctx.fillStyle = ORANGE;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = BLACK;
    ctx.stroke();
    ink(ctx, "#5A3A33", oval(ctx, 65, 65, 38));
    ink(ctx, "#40272A", oval(ctx, 52, 56, 9), 3);
    ink(ctx, "#40272A", oval(ctx, 77, 74, 12), 3);
  });
  a.add("climber", 130, 96, (ctx) => {
    legs(ctx, 65, 44, "#3E4A8A");
    for (const s of [-1, 1]) ink(ctx, WHITE, oval(ctx, 65 + s * 44, 30, 12), 5);
    ink(ctx, WHITE, box(ctx, 32, 6, 66, 46, 16));
    ink(ctx, GREEN, box(ctx, 50, 18, 30, 16, 5), 4);
  });
  a.add("flame", 60, 90, (ctx) => {
    ink(ctx, ORANGE, () => {
      ctx.moveTo(6, 4);
      ctx.lineTo(54, 4);
      ctx.quadraticCurveTo(52, 50, 30, 86);
      ctx.quadraticCurveTo(8, 50, 6, 4);
    }, 5);
    ink(ctx, YELLOW, () => {
      ctx.moveTo(18, 4);
      ctx.lineTo(42, 4);
      ctx.quadraticCurveTo(40, 34, 30, 54);
      ctx.quadraticCurveTo(20, 34, 18, 4);
    }, 0);
  });
  a.add("rocket", 130, 210, (ctx) => {
    ink(ctx, RED, poly(ctx, 34, 130, 6, 190, 38, 178));
    ink(ctx, RED, poly(ctx, 96, 130, 124, 190, 92, 178));
    ink(ctx, WHITE, () => {
      ctx.moveTo(30, 182);
      ctx.lineTo(30, 86);
      ctx.quadraticCurveTo(34, 26, 65, 6);
      ctx.quadraticCurveTo(96, 26, 100, 86);
      ctx.lineTo(100, 182);
      ctx.closePath();
    });
    ink(ctx, BLUE, box(ctx, 30, 150, 70, 18, 2), 4);
  });

  // ---- the avenue --------------------------------------------------------------
  a.add("road", 540, 84, (ctx) => {
    ctx.fillStyle = "#3B3835";
    ctx.fillRect(0, 0, 540, 84);
    ctx.fillStyle = "#4B4743";
    for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % 540, (i * 53) % 84, 5, 3);
    ctx.fillStyle = "#E8E2D2";
    for (let i = 0; i < 6; i++) ctx.fillRect(i * 90 + 18, 0, 46, 4);
  });
  // São Paulo's sidewalk: the state's map in black and white, over and over.
  a.add("curb", 540, 84, (ctx) => {
    ctx.fillStyle = "#EDE7DA";
    ctx.fillRect(0, 0, 540, 84);
    ctx.fillStyle = "#26221F";
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 2; j++) {
        const x = i * 90 + (j ? 45 : 0);
        const y = j * 42;
        ctx.beginPath();
        ctx.moveTo(x, y + 8);
        ctx.lineTo(x + 26, y + 8);
        ctx.lineTo(x + 26, y + 20);
        ctx.lineTo(x + 45, y + 20);
        ctx.lineTo(x + 45, y + 36);
        ctx.lineTo(x + 14, y + 36);
        ctx.lineTo(x + 14, y + 24);
        ctx.lineTo(x, y + 24);
        ctx.fill();
      }
    }
    ctx.fillStyle = "#B7AE9C";
    ctx.fillRect(0, 78, 540, 6);
  });
  a.add("capybara", 116, 92, (ctx) => {
    for (const x of [28, 48, 74, 92]) ink(ctx, "#6A3F1E", box(ctx, x - 7, 66, 14, 22, 5), 4);
    ink(ctx, "#A8672F", box(ctx, 6, 30, 84, 48, 24));
    ink(ctx, "#A8672F", box(ctx, 60, 16, 50, 42, 14));
    ink(ctx, "#6A3F1E", oval(ctx, 70, 16, 8), 4);
    ink(ctx, "#5A3114", box(ctx, 96, 34, 16, 20, 7), 4);
    ink(ctx, BLACK, oval(ctx, 86, 30, 5), 0);
  });
  a.add("car-0", 96, 52, (ctx) => {
    for (const x of [16, 80]) ink(ctx, "#2B2622", box(ctx, x - 13, 18, 26, 16, 7), 4);
    ink(ctx, RED, box(ctx, 20, 17, 52, 18, 8), 5);
    // The bag is the giveaway.
    ink(ctx, RED, box(ctx, 8, 5, 36, 42, 5), 5);
    ink(ctx, BLUE, oval(ctx, 58, 26, 13), 5);
    ctx.fillStyle = WHITE;
    ctx.fillRect(18, 22, 16, 8);
  });
  a.add("car-1", 152, 74, (ctx, w, h) => car(ctx, w, h, "#2F6BFF"));
  a.add("car-2", 152, 74, (ctx, w, h) => car(ctx, w, h, WHITE, RED));
  a.add("car-3", 334, 78, (ctx) => {
    for (const x of [40, 250]) ink(ctx, "#2B2622", box(ctx, x, 2, 44, 74, 5), 0);
    ink(ctx, GREEN, box(ctx, 5, 7, 324, 64, 12));
    for (let i = 0; i < 5; i++) ink(ctx, "#D9F5E6", box(ctx, 26 + i * 52, 20, 36, 38, 5), 4);
    ink(ctx, "#1B2A3A", box(ctx, 292, 13, 20, 52, 6), 4);
  });
  a.add("car-4", 304, 80, (ctx) => {
    for (const x of [24, 78, 240]) ink(ctx, "#2B2622", box(ctx, x, 1, 40, 78, 5), 0);
    ink(ctx, ORANGE, box(ctx, 4, 6, 212, 68, 5));
    ctx.strokeStyle = "#B54D08";
    ctx.lineWidth = 5;
    for (let x = 30; x < 210; x += 26) {
      ctx.beginPath();
      ctx.moveTo(x, 13);
      ctx.lineTo(x, 67);
      ctx.stroke();
    }
    ink(ctx, RED, box(ctx, 222, 10, 78, 60, 12));
    ink(ctx, "#1B2A3A", box(ctx, 268, 17, 18, 46, 5), 4);
  });
  a.add("light", 60, 130, (ctx) => {
    ink(ctx, "#2B2622", box(ctx, 8, 4, 44, 122, 12));
    ink(ctx, RED, oval(ctx, 30, 28, 14), 3);
    ink(ctx, "#5B5320", oval(ctx, 30, 65, 14), 3);
    ink(ctx, "#1C4A33", oval(ctx, 30, 102, 14), 3);
  });
  a.add("helmet", 100, 66, (ctx) => {
    ink(ctx, YELLOW, () => {
      ctx.moveTo(10, 50);
      ctx.bezierCurveTo(10, -8, 90, -8, 90, 50);
      ctx.closePath();
    });
    ink(ctx, YELLOW, box(ctx, 3, 46, 94, 13, 6));
  });

  // ---- the goal ----------------------------------------------------------------
  a.add("keeper", 170, 160, (ctx) => {
    legs(ctx, 85, 104, BLACK);
    ink(ctx, null, () => (ctx.moveTo(56, 58), ctx.lineTo(22, 30), ctx.moveTo(114, 58), ctx.lineTo(148, 30)), 28);
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(56, 58);
    ctx.lineTo(24, 32);
    ctx.moveTo(114, 58);
    ctx.lineTo(146, 32);
    ctx.stroke();
    ink(ctx, GREEN, box(ctx, 47, 32, 76, 80, 16));
    ctx.fillStyle = WHITE;
    ctx.font = '400 44px "Gasoek One", "Arial Black", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("1", 85, 90);
  });
  a.add("glove", 66, 70, (ctx) => {
    for (let i = 0; i < 3; i++) ink(ctx, YELLOW, box(ctx, 13 + i * 14, 3, 15, 34, 7), 5);
    ink(ctx, YELLOW, box(ctx, 10, 24, 48, 34, 12), 5);
    ink(ctx, RED, box(ctx, 14, 54, 40, 13, 4), 5);
  });
  const ball = (color: string, patch: string) => (ctx: Canvas2D) => {
    ink(ctx, color, oval(ctx, 50, 50, 44));
    ink(ctx, patch, () => {
      for (let i = 0; i < 5; i++) ctx.lineTo(50 + Math.cos((i / 5) * 6.283 - 1.571) * 17, 50 + Math.sin((i / 5) * 6.283 - 1.571) * 17);
      ctx.closePath();
    }, 3);
    ctx.lineWidth = 5;
    for (let i = 0; i < 5; i++) {
      const c = Math.cos((i / 5) * 6.283 - 1.571);
      const s = Math.sin((i / 5) * 6.283 - 1.571);
      ctx.beginPath();
      ctx.moveTo(50 + c * 17, 50 + s * 17);
      ctx.lineTo(50 + c * 42, 50 + s * 42);
      ctx.stroke();
    }
  };
  a.add("ball", 100, 100, ball(WHITE, BLACK));
  a.add("ball-gift", 100, 100, ball(RED, YELLOW));
  a.add("net", 800, 360, (ctx, w, h) => {
    ctx.strokeStyle = "rgba(255,253,246,0.75)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 20; x < w; x += 38) {
      ctx.moveTo(x, 14);
      ctx.lineTo(x, h);
    }
    for (let y = 24; y < h; y += 34) {
      ctx.moveTo(14, y);
      ctx.lineTo(w - 14, y);
    }
    ctx.stroke();
    const frame = () => {
      ctx.moveTo(12, h + 10);
      ctx.lineTo(12, 13);
      ctx.lineTo(w - 12, 13);
      ctx.lineTo(w - 12, h + 10);
    };
    ink(ctx, null, frame, 24);
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = 13;
    ctx.stroke();
  });
  a.add("defender", 130, 200, (ctx) => {
    legs(ctx, 65, 146, WHITE);
    for (const s of [-1, 1]) ink(ctx, BLUE, box(ctx, 65 + s * 44 - 11, 74, 22, 62, 10));
    ink(ctx, BLUE, box(ctx, 30, 68, 70, 84, 14));
    ink(ctx, "#8A5530", oval(ctx, 65, 38, 28, 30));
    ink(ctx, BLACK, () => ctx.arc(65, 30, 29, Math.PI, 0), 4);
    ink(ctx, WHITE, box(ctx, 34, 26, 62, 10, 3), 3);
    for (const x of [55, 76]) ink(ctx, BLACK, oval(ctx, x, 44, 4), 0);
  });
  a.add("brick", 120, 60, (ctx) => {
    ink(ctx, "#D8693C", box(ctx, 3, 3, 114, 54, 5), 5);
    ctx.fillStyle = "#EE9468";
    ctx.fillRect(12, 11, 60, 7);
  });

  for (const [name, color] of [["red", RED], ["green", GREEN], ["black", BLACK], ["yellow", "#C98A00"]] as const) {
    a.add(`solid-${name}`, 16, 16, (ctx) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 16, 16);
    });
  }

  // ---- sparks ------------------------------------------------------------------
  a.add("burst", 260, 260, (ctx) => {
    burstPath(ctx, 130, 130, 122, 122, 13, 0.32, 7);
    ctx.fillStyle = YELLOW;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.lineJoin = "round";
    ctx.strokeStyle = BLACK;
    ctx.stroke();
    burstPath(ctx, 130, 130, 76, 76, 13, 0.32, 8);
    ctx.fillStyle = WHITE;
    ctx.fill();
  });
  a.add("puff", 70, 70, (ctx) => ink(ctx, WHITE, () => {
    for (const [x, y, r] of [[24, 40, 17], [44, 28, 19], [48, 46, 16]] as const) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, 7);
    }
  }, 0));
  a.add("shard", 40, 34, (ctx) => ink(ctx, WHITE, poly(ctx, 4, 28, 14, 5, 35, 14, 28, 29), 4));
  a.add("rock", 40, 40, (ctx) => ink(ctx, "#7B3B2A", poly(ctx, 6, 24, 12, 7, 30, 6, 36, 22, 24, 35), 4));
  a.add("drop", 36, 44, (ctx) => ink(ctx, SKY, () => {
    ctx.moveTo(18, 4);
    ctx.quadraticCurveTo(34, 26, 18, 40);
    ctx.quadraticCurveTo(2, 26, 18, 4);
  }, 4));
  a.add("snow", 24, 24, (ctx) => ink(ctx, WHITE, oval(ctx, 12, 12, 9), 0));
  a.add("rain", 8, 60, (ctx) => {
    ctx.fillStyle = "#BFE8FF";
    ctx.fillRect(1, 0, 5, 60);
  });
  a.add("sweat", 26, 34, (ctx) => ink(ctx, SKY, () => {
    ctx.moveTo(13, 3);
    ctx.quadraticCurveTo(26, 20, 13, 30);
    ctx.quadraticCurveTo(0, 20, 13, 3);
  }, 3));
  a.add("glow", 240, 240, (ctx) => {
    const g = ctx.createRadialGradient(120, 120, 20, 120, 120, 118);
    g.addColorStop(0, "rgba(0,196,106,0.75)");
    g.addColorStop(1, "rgba(0,196,106,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 240, 240);
  });
}

// ---- backdrops ------------------------------------------------------------------

/** What's behind each game, `w` × `h`, with the ground `ground` px down. `scene` (0 to 2) picks the time and place. */
export function paintBackdrop(ctx: Canvas2D, kind: string, scene: number, w: number, h: number, ground: number): void {
  switch (kind) {
    case "garcom": {
      // A boteco: tiles to the shoulder, wall above, a shelf of bottles.
      const wall = ["#F2B632", "#F47C5B", "#59B7A8"][scene] as string;
      const tile = ["#2456C8", "#0F7A54", "#B32B52"][scene] as string;
      ctx.fillStyle = wall;
      ctx.fillRect(0, 0, w, h);
      halftone(ctx, 0, 0, w, ground * 0.5, "rgba(21,17,14,0.10)", 1, 0, 16);
      const top = ground - 200;
      ctx.fillStyle = WHITE;
      ctx.fillRect(0, top, w, 200);
      for (let j = 0; j < 4; j++) {
        for (let i = 0; i < w / 50; i++) {
          const x = i * 50;
          const y = top + j * 50;
          ctx.fillStyle = tile;
          ctx.beginPath();
          if ((i + j) % 2) {
            ctx.moveTo(x + 25, y + 5);
            ctx.lineTo(x + 45, y + 25);
            ctx.lineTo(x + 25, y + 45);
            ctx.lineTo(x + 5, y + 25);
          } else {
            ctx.arc(x + 25, y + 25, 9, 0, 7);
          }
          ctx.fill();
          ctx.strokeStyle = "rgba(21,17,14,0.18)";
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, 50, 50);
        }
      }
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, top - 10, w, 10);
      for (const [x, n] of [[40, 6], [w - 310, 6]] as const) {
        ctx.fillStyle = "#6B3B1C";
        ctx.fillRect(x, 262, 270, 14);
        for (let i = 0; i < n; i++) {
          const color = [GREEN, "#7A3E1D", RED, SKY][(i + scene) % 4] as string;
          ctx.globalAlpha = 0.8;
          ink(ctx, color, box(ctx, x + 12 + i * 43, 196, 26, 66, 6), 4);
          ink(ctx, color, box(ctx, x + 19 + i * 43, 172, 12, 28, 3), 4);
          ctx.globalAlpha = 1;
        }
      }
      ctx.fillStyle = "#3D2A20";
      ctx.fillRect(0, ground, w, h - ground);
      ctx.fillStyle = "#523829";
      for (let i = 0; i < 8; i++) ctx.fillRect(i * 150 - 20, ground, 130, h - ground);
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, ground, w, 6);
      break;
    }
    case "pinguim": {
      ctx.fillStyle = ["#0B4A78", "#123A66", "#0D5A6E"][scene] as string;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 6;
      for (let j = 0; j < 8; j++) {
        ctx.beginPath();
        for (let i = 0; i <= 12; i++) ctx.quadraticCurveTo(i * 90 - 22, j * 90 + (i % 2 ? 14 : 34), i * 90 + 22, j * 90 + 24);
        ctx.stroke();
      }
      break;
    }
    case "lava": {
      const sky = [["#38164E", "#8E2B3F"], ["#152A52", "#6E2B57"], ["#43200F", "#B3401E"]][scene] as [string, string];
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, sky[0]);
      g.addColorStop(1, sky[1]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Rock on both sides of the shaft.
      ctx.fillStyle = "rgba(21,17,14,0.5)";
      for (const s of [0, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * w, 0);
        for (let i = 0; i <= 10; i++) ctx.lineTo(s ? w - 34 - (i % 3) * 26 : 34 + ((i + 1) % 3) * 26, (i / 10) * h);
        ctx.lineTo(s * w, h);
        ctx.fill();
      }
      halftone(ctx, 0, h * 0.45, w, h * 0.55, "rgba(255,122,26,0.28)", 0, 1, 18);
      break;
    }
    case "capivara":
      ctx.fillStyle = "#3B3835";
      ctx.fillRect(0, 0, w, h);
      break;
    case "goleiro": {
      // The stands, the board, the grass.
      ctx.fillStyle = ["#6FC7F2", "#2B2E63", "#F2A65A"][scene] as string;
      ctx.fillRect(0, 0, w, h);
      const inks = [YELLOW, GREEN, WHITE, BLUE, RED, PINK];
      for (let j = 0; j < 7; j++) {
        for (let i = 0; i < 38; i++) {
          ctx.fillStyle = inks[(i * 7 + j * 5 + scene) % 6] as string;
          ctx.globalAlpha = 0.55;
          ctx.beginPath();
          ctx.arc(i * 30 + (j % 2) * 15, 80 + j * 34, 14, 0, 7);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, 312, w, 60);
      ctx.fillStyle = "#1A9A4E";
      ctx.fillRect(0, 372, w, h - 372);
      ctx.fillStyle = "#22AD5B";
      for (let i = 0; i < 4; i++) ctx.fillRect(0, 372 + i * 90, w, 45);
      break;
    }
  }
}
