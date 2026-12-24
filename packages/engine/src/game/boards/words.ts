import { BLACK, BLUE, type Canvas2D, fat, KRAFT, paper, RED, setLine, slim, WHITE, YELLOW } from "../../text/kit";
import { makeCanvas, measureWith } from "../../text/sprites";
import { Board, BOTTOM, CENTER, LEFT, TOP, WIDTH } from "../board";
import { easeOutBack, formatSeconds, type RoundScene, tileGrid } from "../model";
import { foot, footer, hintTag, howTo, winner } from "./common";

type Of<K extends RoundScene["kind"]> = Extract<RoundScene, { kind: K }>;

// ---- scramble: wood type ------------------------------------------------------------

const BLOCK_INKS = [RED, BLUE, BLACK, "#00713E", "#B0125A"] as const;

/** Where each letter of the word came from in the shuffled ones, so the blocks can walk home. */
export function matchLetters(shuffled: readonly string[], word: readonly string[]): number[] {
  const used = shuffled.map(() => false);
  return word.map((letter, i) => {
    let from = shuffled.findIndex((s, k) => !used[k] && s === letter);
    if (from < 0) from = shuffled.findIndex((_, k) => !used[k]);
    if (from < 0) return i;
    used[from] = true;
    return from;
  });
}

/** Printer's blocks thrown on the bench. At the reveal they walk into order. */
export function scramble(b: Board, scene: Of<"scramble">): void {
  const reveal = scene.phase === "reveal" && scene.word !== null;
  const shuffled = [...scene.letters];
  const letters = reveal ? [...(scene.word as string).toUpperCase()] : shuffled;
  const from = reveal ? matchLetters(shuffled, letters) : letters.map((_, i) => i);
  const count = Math.max(letters.length, shuffled.length);
  const grid = tileGrid(count, WIDTH - 70, 168, 12);
  const tall = grid.rows > 1 ? 1.08 : 1.36;
  // Long words take more rows: smaller blocks, so the hint still fits under the tray.
  const bh = Math.min(Math.round(grid.size * tall), Math.floor(306 / grid.rows) - 14);
  const bw = Math.min(grid.size, Math.round(bh * 1.05));
  const trayH = grid.rows * (bh + 14) + 58;
  const area = BOTTOM - TOP;
  const trayY = TOP + 84 + Math.max(0, (area - 84 - 150 - trayH) * 0.45);
  // The bench: a dark tray with a wooden lip.
  b.print1(LEFT - 14, trayY, WIDTH + 28, trayH, (ctx) => {
    paper(ctx, 0, 0, WIDTH + 28, trayH, "#A9672C", { flat: true, seed: 3, lift: 9 });
    ctx.fillStyle = "#7C4517";
    ctx.fillRect(0, trayH - 12, WIDTH + 28, 12);
    ctx.fillStyle = "#2A1A0E";
    ctx.fillRect(16, 16, WIDTH - 4, trayH - 40);
  }, { enter: "drop", weight: 1 });
  b.print1(LEFT, TOP - 2, 560, 72, (ctx) => {
    paper(ctx, 0, 0, 560, 72, YELLOW, { seed: 9 });
    setLine(ctx, reveal ? "A PALAVRA ERA" : "QUE PALAVRA É ESSA?", 26, 18, 508, 38, BLACK, "fat");
  }, { enter: "left", at: 0.05, rot: -0.012 });
  const spot = (i: number, total: number): [number, number] => {
    const row = Math.floor(i / grid.perRow);
    const inRow = Math.min(grid.perRow, total - row * grid.perRow);
    const x = CENTER - (inRow * bw + (inRow - 1) * grid.gap) / 2 + (i - row * grid.perRow) * (bw + grid.gap);
    return [x, trayY + 24 + row * (bh + 14)];
  };
  letters.forEach((letter, i) => {
    const [x, y] = spot(i, letters.length);
    const k = from[i] as number;
    const [ox, oy] = spot(k, shuffled.length);
    // Each block landed its own way.
    const lean = Math.sin(k * 4.7 + 1) * 0.13;
    const off = Math.cos(k * 2.9) * (grid.rows > 1 ? 7 : 20);
    const ink = BLOCK_INKS[k % BLOCK_INKS.length] as string;
    const since = reveal ? b.since("reveal") : 0;
    b.print1(x, y, bw, bh, (ctx) => block(ctx, bw, bh, letter, reveal ? "#C9F7D6" : "#F0D3A2", reveal ? "#00713E" : ink), {
      at: 0.14 + k * 0.06,
      enter: "drop",
      weight: 0.5,
      move: (p, t, age) => {
        let home = 0;
        if (reveal) {
          const q = Math.max(0, Math.min(1, (t - since - 0.12 - i * 0.05) / 0.4));
          home = easeOutBack(q);
          p.dy -= Math.sin(Math.PI * q) * 90;
          p.flash = q > 0 && q < 1 ? 0 : Math.exp(-Math.max(0, t - since - 0.55 - i * 0.05) * 9) * 0.8 * (q >= 1 ? 1 : 0);
          // A wave once the word is up.
          const wave = Math.max(0, Math.sin((t - since - 1.2) * 5 - i * 0.55));
          if (t - since > 1.2) p.dy -= wave * wave * 14;
        }
        p.dx += (ox - x) * (1 - home);
        p.dy += (oy - y + off) * (1 - home) + Math.sin(age * 1.9 + k) * 3 * (1 - home);
        p.turn += lean * (1 - home) + Math.sin(age * 1.6 + k * 2) * 0.018 * (1 - home);
      },
    });
  });
  const tagY = trayY + trayH + 26;
  if (scene.hint) hintTag(b, scene.hint, CENTER, tagY);
  else if (!reveal)
    b.print1(CENTER - 260, tagY + 8, 520, 58, (ctx) => {
      paper(ctx, 0, 0, 520, 58, BLACK, { flat: true });
      setLine(ctx, "A DICA SAI NO MEIO DO TEMPO", 24, 16, 472, 28, KRAFT, "slim");
    }, { at: 0.6, enter: "pop" });
  if (reveal) winner(b, scene.winner, "acertou!", 1.15);
  else foot(b);
}

/** One block of wood type: a lip of shade under it, the letter cut and inked. */
function block(ctx: Canvas2D, w: number, h: number, letter: string, wood: string, ink: string): void {
  const lip = Math.max(7, h * 0.07);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = "#5E3512";
  ctx.fillRect(0, lip, w, h - lip);
  ctx.restore();
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, w, h - lip);
  // Grain.
  ctx.strokeStyle = "rgba(94,53,18,0.22)";
  ctx.lineWidth = 2.5;
  for (let i = 1; i < 5; i++) {
    const y = ((h - lip) * i) / 5 + Math.sin(i * 7 + w) * 6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(w / 2, y + Math.sin(i * 3) * 9, w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, w - 4, h - lip - 4);
  if (letter.trim()) setLine(ctx, letter, w * 0.1, (h - lip) * 0.17, w * 0.8, (h - lip) * 0.66, ink, "fat");
}

export function scrambleLive(b: Board, scene: Of<"scramble">): void {
  if (scene.phase === "open") howTo(b, "DIGITE A PALAVRA", scene.guesses, "palpite");
}

// ---- fastest finger: a city bus ------------------------------------------------------------

const AMBER = "#FFE45C";

/** Text as lamps on a destination sign: rendered tiny, then one dot per pixel. */
export function lamps(ctx: Canvas2D, text: string, x: number, y: number, w: number, h: number, rows: number, color: string): void {
  const pitch = h / rows;
  const cols = Math.floor(w / pitch);
  let size = rows * 0.9;
  // Lamps need a dark column between letters.
  const chars = [...text];
  const wide = measureWith(slim(100))(text) / 100 + (1.3 / size) * chars.length;
  let squeeze = 1;
  if (wide * size > cols - 2) {
    squeeze = Math.max(0.72, (cols - 2) / (wide * size));
    size = Math.min(size, (cols - 2) / (wide * squeeze));
  }
  const small = makeCanvas(cols, rows).ctx;
  small.font = slim(size);
  small.fillStyle = "#fff";
  small.textBaseline = "alphabetic";
  small.translate((cols - wide * size * squeeze) / 2, rows * 0.6 + size * 0.42);
  small.scale(squeeze, 1);
  let pen = 0;
  for (const char of chars) {
    small.fillText(char, pen, 0);
    pen += small.measureText(char).width + 1.3;
  }
  const bits = small.getImageData(0, 0, cols, rows).data;
  for (const lit of [false, true]) {
    // Lit lamps burn into each other, so a stroke reads as one bright line from a phone's distance.
    ctx.fillStyle = lit ? color : "#1E1812";
    const r = pitch * (lit ? 0.62 : 0.2);
    for (let j = 0; j < rows; j++) {
      // A path per row: one path with every lamp would freeze the stage.
      ctx.beginPath();
      for (let i = 0; i < cols; i++) {
        if ((bits[(j * cols + i) * 4 + 3] as number) > 120 !== lit) continue;
        const cx = x + (i + 0.5) * pitch;
        const cy = y + (j + 0.5) * pitch;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }
}

/** The bus is pulling in and the word is on its sign: whoever types it first gets on. */
export function fastest(b: Board, scene: Of<"fastest">): void {
  const reveal = scene.phase === "reveal";
  const w = 1000;
  const h = BOTTOM + 60 - TOP;
  const signH = 236;
  const engine = (p: { dy: number; turn: number }, t: number) => {
    p.dy += Math.sin(t * 47) * 1.4;
    p.turn += Math.sin(t * 31) * 0.0009;
  };
  b.print1(CENTER - w / 2, TOP, w, h, (ctx) => bus(ctx, w, h, signH), { enter: "drop", weight: 2.2, move: engine }, 24);
  const sign = (text: string, y: number, sh: number, rows: number, color: string, options: Parameters<Board["print1"]>[5]) =>
    b.print1(CENTER - 452, y, 904, sh, (ctx) => {
      ctx.fillStyle = "#0C0A08";
      ctx.fillRect(0, 0, 904, sh);
      lamps(ctx, text, 10, 8, 884, sh - 16, rows, color);
    }, options, 0);
  // The word comes on with a flicker, then holds steady: everyone gets the same start.
  sign(scene.word, TOP + 38, signH - 52, scene.word.length > 10 ? 33 : 26, AMBER, {
    at: 0.3,
    move: (p, t, age) => {
      engine(p, t);
      if (age < 0.22) p.light = Math.sin(age * 90) > 0 ? 1 : 0.15;
      p.flash = Math.exp(-Math.max(0, age - 0.2) * 8) * 0.3;
      if (reveal) p.light = 0.7 + 0.3 * Math.exp(-(t - b.since("reveal")) * 3);
    },
  });
  if (reveal && scene.winner && scene.winnerMs !== null) {
    const time = formatSeconds(scene.winnerMs).toUpperCase();
    b.print1(CENTER - 300, TOP + signH + 60, 600, 190, (ctx) => {
      paper(ctx, 0, 0, 600, 190, WHITE, { seed: 12, lift: 9 });
      ctx.fillStyle = RED;
      ctx.fillRect(0, 0, 600, 48);
      setLine(ctx, "TEMPO DO MAIS RÁPIDO", 90, 11, 420, 27, WHITE, "slim");
      setLine(ctx, time, 40, 66, 520, 104, BLACK, "fat");
    }, { since: b.since("reveal"), at: 0.35, enter: "slam", rot: -0.05, weight: 1.6 });
  }
  if (reveal) winner(b, scene.winner, "chegou primeiro!", 0.8, "PERDERAM O ÔNIBUS");
  else foot(b);
}

function bus(ctx: Canvas2D, w: number, h: number, signH: number): void {
  const line = (width: number) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = BLACK;
    ctx.stroke();
  };
  const slab = (x: number, y: number, ww: number, hh: number, r: number, ink: string, stroke = 9) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + ww, y, x + ww, y + hh, r);
    ctx.arcTo(x + ww, y + hh, x, y + hh, r);
    ctx.arcTo(x, y + hh, x, y, r);
    ctx.arcTo(x, y, x + ww, y, r);
    ctx.closePath();
    ctx.fillStyle = ink;
    ctx.fill();
    if (stroke) line(stroke);
  };
  // Body.
  slab(0, 0, w, h + 60, 54, YELLOW, 11);
  ctx.fillStyle = "#E8B500";
  ctx.fillRect(8, h * 0.82, w - 16, 16);
  // The sign.
  slab(30, 22, w - 60, signH - 20, 20, BLACK, 0);
  // Windshield: two panes of evening sky.
  const wy = signH + 22;
  const wh = h * 0.8 - wy;
  for (const side of [0, 1]) {
    const x = side ? w / 2 + 6 : 44;
    const ww = w / 2 - 50;
    slab(x, wy, ww, wh, 26, "#123A63");
    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#1F5C96";
    ctx.fillRect(x, wy, ww, wh * 0.42);
    ctx.fillStyle = "rgba(255,255,255,0.20)";
    ctx.beginPath();
    ctx.moveTo(x + ww * 0.12, wy + wh);
    ctx.lineTo(x + ww * 0.42, wy);
    ctx.lineTo(x + ww * 0.62, wy);
    ctx.lineTo(x + ww * 0.32, wy + wh);
    ctx.fill();
    ctx.restore();
    // Wiper.
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x + ww * (side ? 0.86 : 0.14), wy + wh + 6);
    ctx.lineTo(x + ww * (side ? 0.4 : 0.6), wy + wh * 0.36);
    line(12);
  }
  // Route number card, lights and grille.
  slab(74, wy + wh - 92, 150, 78, 8, WHITE, 6);
  setLine(ctx, "177", 92, wy + wh - 76, 114, 46, RED, "fat");
  const ly = h * 0.9;
  for (const x of [92, w - 92]) {
    ctx.beginPath();
    ctx.arc(x, ly, 38, 0, Math.PI * 2);
    ctx.fillStyle = WHITE;
    ctx.fill();
    line(9);
    ctx.beginPath();
    ctx.arc(x, ly, 20, 0, Math.PI * 2);
    ctx.fillStyle = "#FFF1A8";
    ctx.fill();
  }
  slab(210, ly - 26, w - 420, 60, 14, BLACK, 0);
  ctx.fillStyle = "#4A443E";
  for (let x = 232; x < w - 240; x += 30) ctx.fillRect(x, ly - 14, 14, 36);
}

export function fastestLive(b: Board, scene: Of<"fastest">): void {
  if (scene.phase === "open") footer(b, "DIGITE IGUALZINHO", "   quem for primeiro ganha");
}

