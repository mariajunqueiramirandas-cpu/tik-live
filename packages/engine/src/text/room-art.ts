import type { RoomEvent } from "@tik-live/shared";
import { BLACK, BLUE, GREEN, ORANGE, PINK, RED, setLine, SKY, WHITE, YELLOW, type Canvas2D } from "./kit";
import { print } from "./outfits";

/**
 * The picture of each of the room's events (ADR-0058), and the things chat
 * throws in them: flat inks with a black line, like the host's clothes.
 * Every one is drawn in a box of 200 around 0, 0, so the same drawing works
 * on the bar, on the poster and flying across the stage.
 */
const TAU = Math.PI * 2;
const LEAF = "#0E9A4E";
const WOOD = "#A85A1E";
const DARK = "#2B2530";

/** The sheet each event is printed on: what tells one from another before anything is read. */
export const EVENT_INKS: Record<RoomEvent, string> = {
  tomatada: "#7BE04B",
  copa: YELLOW,
  assombrada: "#B48CFF",
  tribunal: "#F2C48A",
  baile: PINK,
  obedece: SKY,
  pane: "#48E5D0",
  novela: "#FF9CC4",
  apocalipse: ORANGE,
  anjo: SKY,
  enxame: "#C6E24A",
  cabo: YELLOW,
};

/** What chat's word throws or drops on the host. "stamp0" and "stamp1" are the jury's. */
export type Thing = "tomato" | "splat" | "ball" | "ghost" | "stamp0" | "stamp1" | "speaker" | "hand" | "bolt" | "rose";

const DRAW: Record<Exclude<Thing, "stamp0" | "stamp1"> | "gavel" | "skull" | "angel" | "bug" | "rope", (ctx: Canvas2D) => void> = {
  tomato(ctx) {
    print(ctx, RED, () => ctx.ellipse(0, 12, 82, 72, 0, 0, TAU));
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.beginPath();
    ctx.ellipse(-34, -8, 20, 13, -0.6, 0, TAU);
    ctx.fill();
    print(ctx, LEAF, () => {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU - Math.PI / 2;
        const r = i % 2 ? 16 : 48;
        ctx.lineTo(Math.cos(a) * r, -52 + Math.sin(a) * r * 0.62);
      }
      ctx.closePath();
    });
    print(ctx, LEAF, () => ctx.rect(-6, -86, 13, 28));
  },
  splat(ctx) {
    // Blobs flung out from the middle, one outline around them all.
    const blobs = [[0, 0, 48], [58, -18, 22], [-52, -34, 20], [-60, 26, 24], [30, 56, 23], [-14, 74, 15], [4, -62, 19], [82, 24, 12], [-88, -8, 10], [50, -66, 9]] as const;
    for (const pass of [0, 1]) {
      for (const [x, y, r] of blobs) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(x, y);
        ctx.lineCap = "round";
        ctx.lineWidth = r * 0.9 + (pass ? 0 : 14);
        ctx.strokeStyle = pass ? RED : BLACK;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, r + (pass ? 0 : 7), 0, TAU);
        ctx.fillStyle = pass ? RED : BLACK;
        ctx.fill();
      }
    }
    ctx.fillStyle = "#FF7A5C";
    ctx.beginPath();
    ctx.ellipse(-8, -8, 34, 26, 0.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = YELLOW;
    for (const [x, y] of [[-18, -10], [6, -16], [8, 8], [-10, 10]] as const) {
      ctx.beginPath();
      ctx.ellipse(x, y, 5, 3.4, x, 0, TAU);
      ctx.fill();
    }
  },
  ball(ctx) {
    print(ctx, WHITE, () => ctx.arc(0, 0, 84, 0, TAU));
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 82, 0, TAU);
    ctx.clip();
    const pentagon = (x: number, y: number, r: number, turn: number) => {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) ctx.lineTo(x + Math.cos(turn + (i / 5) * TAU) * r, y + Math.sin(turn + (i / 5) * TAU) * r);
      ctx.closePath();
      ctx.fill();
    };
    ctx.fillStyle = BLACK;
    pentagon(0, 0, 32, -Math.PI / 2);
    ctx.lineWidth = 6;
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i / 5) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 32, Math.sin(a) * 32);
      ctx.lineTo(Math.cos(a) * 62, Math.sin(a) * 62);
      ctx.stroke();
      pentagon(Math.cos(a) * 84, Math.sin(a) * 84, 28, a + Math.PI);
    }
    ctx.restore();
  },
  ghost(ctx) {
    print(ctx, WHITE, () => {
      ctx.moveTo(-66, 88);
      ctx.lineTo(-66, -14);
      ctx.bezierCurveTo(-66, -112, 66, -112, 66, -14);
      ctx.lineTo(66, 88);
      ctx.lineTo(40, 64);
      ctx.lineTo(20, 88);
      ctx.lineTo(0, 64);
      ctx.lineTo(-22, 88);
      ctx.lineTo(-42, 64);
      ctx.closePath();
    });
    ctx.fillStyle = BLACK;
    for (const x of [-24, 24]) {
      ctx.beginPath();
      ctx.ellipse(x, -24, 12, 18, 0, 0, TAU);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(0, 20, 16, 22, 0, 0, TAU);
    ctx.fill();
  },
  gavel(ctx) {
    ctx.save();
    ctx.rotate(-0.6);
    print(ctx, WOOD, () => ctx.rect(-9, -20, 20, 112));
    print(ctx, "#C4722B", () => ctx.rect(-62, -62, 124, 54));
    print(ctx, YELLOW, () => ctx.rect(-46, -62, 14, 54));
    print(ctx, YELLOW, () => ctx.rect(32, -62, 14, 54));
    ctx.restore();
    print(ctx, WOOD, () => ctx.rect(-88, 66, 104, 24));
  },
  speaker(ctx) {
    print(ctx, DARK, () => ctx.rect(-62, -92, 124, 184));
    print(ctx, YELLOW, () => ctx.arc(0, -48, 28, 0, TAU));
    print(ctx, DARK, () => ctx.arc(0, -48, 10, 0, TAU));
    print(ctx, YELLOW, () => ctx.arc(0, 32, 48, 0, TAU));
    print(ctx, PINK, () => ctx.arc(0, 32, 31, 0, TAU));
    print(ctx, DARK, () => ctx.arc(0, 32, 13, 0, TAU));
  },
  hand(ctx) {
    // Pointing down at the host: do it, now.
    print(ctx, BLUE, () => ctx.rect(-46, -96, 92, 46));
    print(ctx, YELLOW, () => {
      ctx.moveTo(-48, -50);
      ctx.lineTo(48, -50);
      ctx.lineTo(54, 10);
      ctx.quadraticCurveTo(54, 34, 36, 34);
      ctx.lineTo(6, 34);
      ctx.lineTo(6, 82);
      ctx.quadraticCurveTo(-8, 100, -24, 82);
      ctx.lineTo(-24, 24);
      ctx.lineTo(-48, 20);
      ctx.quadraticCurveTo(-62, -14, -48, -50);
      ctx.closePath();
    });
    ctx.lineWidth = 6;
    for (const x of [18, 36]) {
      ctx.beginPath();
      ctx.moveTo(x, 8);
      ctx.lineTo(x, 32);
      ctx.stroke();
    }
  },
  bolt(ctx) {
    print(ctx, YELLOW, () => {
      ctx.moveTo(26, -98);
      ctx.lineTo(-58, 14);
      ctx.lineTo(-8, 14);
      ctx.lineTo(-30, 98);
      ctx.lineTo(60, -24);
      ctx.lineTo(10, -24);
      ctx.closePath();
    });
  },
  rose(ctx) {
    ctx.save();
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.moveTo(6, -10);
    ctx.quadraticCurveTo(22, 40, -4, 96);
    ctx.stroke();
    ctx.strokeStyle = LEAF;
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.restore();
    print(ctx, LEAF, () => {
      ctx.moveTo(12, 44);
      ctx.quadraticCurveTo(54, 10, 72, 40);
      ctx.quadraticCurveTo(48, 66, 12, 44);
    });
    print(ctx, RED, () => {
      ctx.moveTo(-46, -66);
      ctx.quadraticCurveTo(-20, -56, 0, -88);
      ctx.quadraticCurveTo(22, -56, 48, -66);
      ctx.bezierCurveTo(62, 0, 24, 16, 2, 16);
      ctx.bezierCurveTo(-24, 16, -60, 0, -46, -66);
      ctx.closePath();
    });
    print(ctx, "#C4121C", () => {
      ctx.moveTo(-24, -44);
      ctx.quadraticCurveTo(0, -20, 26, -46);
      ctx.quadraticCurveTo(24, -4, 0, 0);
      ctx.quadraticCurveTo(-24, -6, -24, -44);
    });
  },
  skull(ctx) {
    print(ctx, RED, () => {
      ctx.moveTo(-84, 74);
      ctx.quadraticCurveTo(-104, -10, -62, -52);
      ctx.quadraticCurveTo(-54, -28, -40, -34);
      ctx.quadraticCurveTo(-38, -80, 6, -98);
      ctx.quadraticCurveTo(4, -66, 30, -44);
      ctx.quadraticCurveTo(44, -48, 46, -72);
      ctx.quadraticCurveTo(100, -20, 84, 74);
      ctx.closePath();
    });
    print(ctx, WHITE, () => {
      ctx.moveTo(-32, 84);
      ctx.lineTo(-32, 58);
      ctx.bezierCurveTo(-92, 34, -60, -40, 0, -40);
      ctx.bezierCurveTo(60, -40, 92, 34, 32, 58);
      ctx.lineTo(32, 84);
      ctx.closePath();
    });
    ctx.fillStyle = BLACK;
    for (const x of [-25, 25]) {
      ctx.beginPath();
      ctx.arc(x, 14, 16, 0, TAU);
      ctx.fill();
    }
    ctx.fillRect(-5, 36, 10, 14);
    for (const x of [-14, 0, 14]) ctx.fillRect(x - 2, 64, 4, 20);
  },
  angel(ctx) {
    for (const side of [-1, 1])
      print(ctx, WHITE, () => {
        ctx.moveTo(side * 14, 20);
        ctx.quadraticCurveTo(side * 50, -78, side * 96, -50);
        ctx.quadraticCurveTo(side * 100, -8, side * 76, 4);
        ctx.quadraticCurveTo(side * 80, 30, side * 56, 32);
        ctx.quadraticCurveTo(side * 52, 58, side * 14, 50);
        ctx.closePath();
      });
    print(ctx, PINK, () => {
      ctx.moveTo(0, 84);
      ctx.bezierCurveTo(-72, 30, -36, -26, 0, 8);
      ctx.bezierCurveTo(36, -26, 72, 30, 0, 84);
    });
    ctx.save();
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.ellipse(0, -66, 38, 13, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = YELLOW;
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.restore();
  },
  bug(ctx) {
    const fly = (x: number, y: number, k: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(k, k);
      ctx.lineWidth = 8 / k;
      for (const side of [-1, 1]) print(ctx, WHITE, () => ctx.ellipse(side * 34, -22, 34, 18, side * -0.5, 0, TAU));
      print(ctx, DARK, () => ctx.ellipse(0, 8, 26, 36, 0, 0, TAU));
      for (const side of [-1, 1]) print(ctx, RED, () => ctx.arc(side * 13, -28, 13, 0, TAU));
      ctx.restore();
    };
    fly(-40, -36, 0.8);
    fly(48, -12, 0.7);
    fly(-10, 50, 1);
  },
  rope(ctx) {
    print(ctx, "#D9A866", () => ctx.rect(-98, -13, 196, 26));
    ctx.lineWidth = 5;
    for (let x = -88; x < 96; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 13);
      ctx.lineTo(x + 13, -13);
      ctx.stroke();
    }
    ctx.lineWidth = 8;
    print(ctx, RED, () => {
      ctx.moveTo(-12, 8);
      ctx.lineTo(18, 8);
      ctx.lineTo(18, 74);
      ctx.lineTo(3, 58);
      ctx.lineTo(-12, 74);
      ctx.closePath();
    });
    for (const [side, ink] of [[-1, GREEN], [1, RED]] as const)
      print(ctx, ink, () => {
        ctx.moveTo(side * 96, -56);
        ctx.lineTo(side * 40, -56);
        ctx.lineTo(side * 40, -78);
        ctx.lineTo(side * 10, -45);
        ctx.lineTo(side * 40, -14);
        ctx.lineTo(side * 40, -34);
        ctx.lineTo(side * 96, -34);
        ctx.closePath();
      });
  },
};

const PICTURES: Record<RoomEvent, keyof typeof DRAW> = {
  tomatada: "tomato",
  copa: "ball",
  assombrada: "ghost",
  tribunal: "gavel",
  baile: "speaker",
  obedece: "hand",
  pane: "bolt",
  novela: "rose",
  apocalipse: "skull",
  anjo: "angel",
  enxame: "bug",
  cabo: "rope",
};

function inBox(ctx: Canvas2D, x: number, y: number, size: number, draw: () => void): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 200, size / 200);
  ctx.lineWidth = 8;
  ctx.lineJoin = "round";
  ctx.strokeStyle = BLACK;
  draw();
  ctx.restore();
}

/** An event's picture, `size` wide and tall around x, y. */
export function drawEvent(ctx: Canvas2D, event: RoomEvent, x: number, y: number, size: number): void {
  inBox(ctx, x, y, size, () => DRAW[PICTURES[event]](ctx));
}

export function drawThing(ctx: Canvas2D, thing: Thing, x: number, y: number, size: number): void {
  inBox(ctx, x, y, size, () => {
    if (thing !== "stamp0" && thing !== "stamp1") return DRAW[thing](ctx);
    // A rubber stamp, crooked, the way an angry jury hits it.
    const guilty = thing === "stamp0";
    ctx.rotate(guilty ? -0.2 : 0.16);
    ctx.fillStyle = WHITE;
    ctx.fillRect(-94, -36, 188, 72);
    ctx.strokeStyle = guilty ? RED : LEAF;
    ctx.lineWidth = 9;
    ctx.strokeRect(-90, -32, 180, 64);
    setLine(ctx, guilty ? "CULPADA" : "INOCENTE", -78, -20, 156, 41, guilty ? RED : LEAF, "slim");
  });
}
