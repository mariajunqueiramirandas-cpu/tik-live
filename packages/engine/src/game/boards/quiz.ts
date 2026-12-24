import { OPTION_LETTERS } from "@tik-live/shared";
import { BLACK, burstPath, type Canvas2D, fat, GREEN, halftone, paper, PINK, RED, setLine, SKY, slim, WHITE, YELLOW } from "../../text/kit";
import { measureWith } from "../../text/sprites";
import { blockHeight, Board, BOTTOM, CENTER, isCut, LEFT, noun, RIGHT, setLines, TOP, WIDTH } from "../board";
import { type FittedText, formatCount, leader, letterList, percentages, type RoundScene, shares } from "../model";
import { foot, footer, howTo, loop, pen, stamp, winner } from "./common";

type Of<K extends RoundScene["kind"]> = Extract<RoundScene, { kind: K }>;

// ---- trivia: an exam sheet ---------------------------------------------------------

const PENCIL = "#8E8A83";

/** The national exam: a printed question, bubbles to fill in, and the teacher's pen at the end. */
export function trivia(b: Board, scene: Of<"trivia">): void {
  const n = scene.options.length;
  const reveal = scene.phase === "reveal";
  const top = TOP;
  const inner = WIDTH - 72;
  const avail = BOTTOM - top;
  let q = b.fit(scene.question, inner, 2, [74, 68, 62]);
  let opts = scene.options.map((o) => b.fit(o, inner - 236, 1, [58, 54, 50]));
  let gap = 20;
  const rowH = (o: FittedText) => Math.max(blockHeight(o, 1.18), 62) + gap;
  const total = () => 76 + blockHeight(q, 1.2) + 20 + opts.reduce((sum, o) => sum + rowH(o), 0) + 18;
  // Smaller type and more lines before anything is cut: Portuguese questions run long.
  const steps: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [2, 66, 2, 52, 16],
    [2, 62, 2, 48, 16],
    [3, 62, 2, 48, 14],
    [3, 56, 2, 44, 12],
    [3, 52, 2, 40, 10],
    [4, 48, 2, 38, 8],
    [4, 44, 2, 36, 6],
    [4, 42, 2, 34, 4],
    [5, 38, 2, 32, 4],
    [5, 36, 2, 30, 2],
    [5, 36, 1, 34, 2],
  ];
  for (const [ql, qs, ol, os, g] of steps) {
    if (total() <= avail && !isCut(q, scene.question) && !opts.some((o, i) => isCut(o, scene.options[i] as string))) break;
    q = b.fit(scene.question, inner, ql, [qs]);
    opts = scene.options.map((o) => b.fit(o, inner - 236, ol, [os]));
    gap = g;
  }
  // Loose sheets open up to fill the board.
  const spare = Math.max(0, Math.min(26, (avail - total()) / (n + 1)));
  gap += spare;
  const h = Math.min(avail, total());
  b.print1(LEFT + 6, top + 6, WIDTH, h, (ctx) => paper(ctx, 0, 0, WIDTH, h, "#D9D4C8", { seed: 4 }), { rot: 0.018, enter: "unroll" });
  b.print1(
    LEFT,
    top,
    WIDTH,
    h,
    (ctx) => {
      paper(ctx, 0, 0, WIDTH, h, WHITE, { seed: 21 });
      const title = `QUESTÃO ${String(scene.round).padStart(2, "0")}`;
      ctx.font = fat(34);
      ctx.fillStyle = BLACK;
      ctx.fillText(title, 36, 48);
      const tw = measureWith(fat(34))(title);
      ctx.fillStyle = "#1238C9";
      ctx.fillRect(36 + tw + 18, 24, WIDTH - 72 - tw - 18, 22);
      ctx.fillStyle = BLACK;
      ctx.fillRect(36, 58, WIDTH - 72, 4);
      setLines(ctx, q, 36, 72, BLACK, { align: 0, lineHeight: 1.2 });
    },
    { at: 0.06, enter: "unroll" },
  );
  let y = top + 76 + blockHeight(q, 1.2) + 14 + spare * 0.5;
  const pct = scene.tally ? percentages(scene.tally) : null;
  const since = reveal ? b.since("reveal") : 0;
  opts.forEach((o, i) => {
    const rh = rowH(o) - gap;
    const right = reveal && scene.correct === i;
    const wrong = reveal && !right;
    const removed = scene.phase === "open" && (scene.removed?.includes(i) ?? false);
    const x = LEFT + 36;
    const rowY = y;
    if (reveal && pct) {
      // How the chat answered: a swipe of highlighter.
      const share = b.value(`share${i}`, 0, 60, 13);
      b.field(right ? "#5FE79B" : "#E4DFD3", x + 40, rowY - 4, inner - 40, rh + 8, {
        since: b.since("reveal"),
        move: (p) => void (p.x1 = 0.02 + 0.98 * Math.max(0, share.value)),
      });
    }
    b.print1(
      x,
      rowY,
      inner,
      rh,
      (ctx) => {
        const cy = rh / 2;
        ctx.lineWidth = 5;
        ctx.strokeStyle = BLACK;
        ctx.fillStyle = right ? BLACK : WHITE;
        ctx.beginPath();
        ctx.ellipse(38, cy, 34, 29, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = fat(36);
        ctx.fillStyle = right ? WHITE : BLACK;
        const letter = OPTION_LETTERS[i] as string;
        ctx.fillText(letter, 38 - measureWith(fat(36))(letter) / 2, cy + 14.5);
        setLines(ctx, o, 90, (rh - blockHeight(o, 1.18)) / 2, BLACK, { align: 0, lineHeight: 1.18 });
        if (reveal && pct) {
          const text = `${pct[i] ?? 0}%`;
          ctx.font = fat(right ? 58 : 44);
          ctx.fillText(text, inner - 12 - measureWith(fat(right ? 58 : 44))(text), cy + (right ? 23 : 18));
        }
      },
      {
        at: 0.32 + i * 0.09,
        enter: "pop",
        move: (p, t) => {
          if (wrong) p.alpha *= 1 - 0.62 * Math.min(1, Math.max(0, (t - since - 0.15 - i * 0.12) / 0.2));
          if (removed) p.alpha *= 0.3;
        },
      },
    );
    if (removed) {
      const w = Math.max(...o.widths) + 110;
      b.print1(x, rowY + rh / 2 - 10, w, 20, (ctx) => pen(ctx, RED, 9, () => {
        ctx.moveTo(4, 14);
        ctx.quadraticCurveTo(w * 0.4, 2, w - 4, 10);
      }), { since: b.since("removed"), at: i * 0.1, move: (p, _t, age) => void (p.x1 = Math.min(1, age / 0.25)) });
    }
    if (right) {
      // The teacher's pen goes round the answer.
      const w = Math.min(inner - 170, Math.max(...o.widths) + 178);
      b.print1(x - 14, rowY - 14, w, rh + 28, (ctx) => loop(ctx, w / 2, rh / 2 + 14, w / 2 - 18, rh / 2 + 9, RED, 9), {
        since: b.since("reveal"),
        at: 0.55,
        move: (p, _t, age) => void (p.x1 = Math.min(1, age / 0.3)),
      }, 20);
    }
    y += rh + gap;
  });
  if (reveal) winner(b, scene.winners[0] ?? null, scene.winners.length > 1 ? `e mais ${scene.winners.length - 1}` : "acertou!");
  else foot(b);
}

export function triviaLive(b: Board, scene: Of<"trivia">): void {
  shares(scene.tally ?? []).forEach((value, i) => (b.value(`share${i}`).target = value));
  if (scene.phase === "open") howTo(b, `DIGITE ${letterList(OPTION_LETTERS.slice(0, scene.options.length))}`, scene.answers, "resposta");
}

// ---- true or false: a headline and two colors -------------------------------------

const TRUE_INK = GREEN;
const FALSE_INK = "#FF3B2F";

/** A tabloid headline over two fields of ink. At the reveal the border moves to how the chat split. */
export function trueFalse(b: Board, scene: Of<"truefalse">): void {
  const reveal = scene.phase === "reveal";
  // The two answers keep at least a third of the board, however long the headline runs.
  let st = b.fit(scene.statement, WIDTH - 72, 2, [92, 84, 76]);
  for (const [lines, size] of [[3, 80], [3, 72], [3, 66], [4, 60], [4, 54], [5, 48], [5, 44], [6, 40], [6, 36]] as const) {
    if (blockHeight(st, 1.16) <= 256 && !isCut(st, scene.statement)) break;
    st = b.fit(scene.statement, WIDTH - 72, lines, [size]);
  }
  const mast = 52;
  const cardH = mast + blockHeight(st, 1.16) + 34;
  const fy = TOP + cardH - 34;
  const fh = BOTTOM + 14 - fy;
  const split = b.value("split", 0.5, 70, 11);
  const answer = scene.correct === null ? -1 : scene.correct ? 0 : 1;
  const edge = () => 1080 * split.value;
  const lit = (i: number, t: number) => (answer >= 0 && i !== answer ? 1 - 0.66 * Math.min(1, Math.max(0, (t - b.since("reveal") - 0.9) / 0.25)) : 1);
  const fields = [TRUE_INK, FALSE_INK] as const;
  fields.forEach((ink, i) => {
    b.print1(
      0,
      fy,
      1080,
      fh,
      (ctx) => {
        ctx.fillStyle = ink;
        ctx.fillRect(0, 0, 1080, fh);
        halftone(ctx, 0, 0, 1080, fh, "rgba(0,0,0,0.22)", 0.35, 1.15, 15);
      },
      {
        at: 0.05,
        enter: i === 0 ? "left" : "right",
        move: (p, t) => {
          const x = split.value;
          if (i === 0) p.x1 = x;
          else p.x0 = x;
          p.light = lit(i, t);
        },
      },
      0,
    );
  });
  // The torn edge between them.
  b.print1(526, fy - 6, 28, fh + 12, (ctx) => paper(ctx, 0, 0, 28, fh + 12, WHITE, { torn: true, seed: 17, flat: true }), { at: 0.45, enter: "drop", weight: 0, move: (p) => void (p.dx = edge() - 540) });
  const size = Math.min(250, fh * (reveal ? 0.42 : 0.62));
  ["VERDADE", "MENTIRA"].forEach((word, i) => {
    const letter = i === 0 ? "V" : "F";
    const h = size + 60;
    const room = fh - 34;
    const y = fy + 34 + (reveal ? room - h - 56 : (room - h) / 2);
    b.print1(
      CENTER - 200,
      y,
      400,
      h,
      (ctx) => {
        ctx.font = fat(size * 1.18);
        const w = measureWith(fat(size * 1.18))(letter);
        ctx.fillStyle = BLACK;
        ctx.fillText(letter, 200 - w / 2 + 9, size * 0.96 + 9);
        ctx.fillStyle = WHITE;
        ctx.fillText(letter, 200 - w / 2, size * 0.96);
        if (!reveal) {
          ctx.font = slim(46);
          ctx.fillStyle = BLACK;
          ctx.fillText(word, 200 - measureWith(slim(46))(word) / 2, h - 4);
        }
      },
      {
        at: 0.3 + i * 0.12,
        enter: "slam",
        weight: 0.8,
        move: (p, t, age) => {
          const middle = i === 0 ? edge() / 2 : (1080 + edge()) / 2;
          p.dx = middle - CENTER;
          if (!reveal) p.turn += Math.sin(age * 2.4 + i * 2) * 0.03;
          p.light = lit(i, t);
        },
      },
    );
    if (reveal && scene.tally)
      b.live(`pct${i}`, CENTER, y + h - 8, 0.5, {
        since: b.since("reveal"),
        at: 0.2,
        enter: "pop",
        move: (p, t) => {
          p.dx = (i === 0 ? edge() / 2 : (1080 + edge()) / 2) - CENTER;
          p.light = lit(i, t);
        },
      });
  });
  b.print1(
    LEFT,
    TOP,
    WIDTH,
    cardH,
    (ctx) => {
      paper(ctx, 0, 0, WIDTH, cardH, WHITE, { seed: 6, lift: 8 });
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, 0, WIDTH, mast);
      setLine(ctx, "SERÁ QUE É VERDADE?", 36, 13, 420, 27, YELLOW, "fat");
      ctx.fillStyle = RED;
      ctx.fillRect(WIDTH - 210, 0, 210, mast);
      setLine(ctx, "URGENTE", WIDTH - 184, 13, 158, 27, WHITE, "slim");
      setLines(ctx, st, WIDTH / 2, mast + 14, BLACK, { lineHeight: 1.16 });
    },
    { at: 0.12, enter: "unroll", rot: -0.008 },
  );
  if (reveal && answer >= 0) {
    const yes = answer === 0;
    // Over the losing side, so the answer it leaves standing stays clean.
    stamp(b, yes ? "É VERDADE!" : "É MENTIRA!", yes ? 1080 - 256 : 256, fy + 34 + (fh - 84) * 0.46, 480, 156, yes ? "#00713E" : "#A8120A", 0.9, yes ? -0.07 : 0.07, 2);
    winner(b, scene.winners[0] ?? null, scene.winners.length > 1 ? `e mais ${scene.winners.length - 1}` : "acertou!", 1.5);
  } else foot(b);
}

export function trueFalseLive(b: Board, scene: Of<"truefalse">): void {
  if (scene.phase === "open") {
    howTo(b, "DIGITE V OU F", scene.answers, "resposta");
    return;
  }
  const share = shares(scene.tally ?? []);
  const pct = percentages(scene.tally ?? []);
  // Neither side ever leaves the stage.
  b.value("split", 0.5, 70, 11).target = (share[0] ?? 0) + (share[1] ?? 0) > 0 ? Math.max(0.27, Math.min(0.73, share[0] ?? 0.5)) : 0.5;
  for (let i = 0; i < 2; i++) b.say(`pct${i}`, `${pct[i] ?? 0}%`, "", { size: 76, face: "fat", ink: WHITE, edge: 14 });
}

// ---- this or that: two posters --------------------------------------------------------

const POLL_INKS = [PINK, SKY, YELLOW, "#7BE07F"] as const;

export function poll(b: Board, scene: Of<"poll">): void {
  const reveal = scene.phase === "reveal";
  const lead = reveal ? leader(scene.tally) : -1;
  const n = scene.options.length;
  // One line if it's still big; the posters need the height.
  const one = b.fit(scene.question, WIDTH - 60, 1, [84, 78, 72, 66, 60, 56]);
  const two = isCut(one, scene.question) ? b.fit(scene.question, WIDTH - 60, 2, [64, 58, 52, 46, 42]) : one;
  const q = isCut(two, scene.question) ? b.fit(scene.question, WIDTH - 60, 4, [40, 36, 33]) : two;
  const qh = blockHeight(q, 1.18) + 30;
  b.print1(LEFT, TOP - 2, WIDTH, qh, (ctx) => {
    paper(ctx, 0, 0, WIDTH, qh, BLACK, { seed: 13 });
    setLines(ctx, q, WIDTH / 2, 15, WHITE, { lineHeight: 1.18 });
  }, { enter: "unroll" });
  const y = TOP + qh + 14;
  if (n === 2) duel(b, scene, y, lead);
  else race(b, scene, y, lead);
  foot(b);
}

/** Two candidates' posters: votes fill each with ink. The loser hangs by a corner. */
function duel(b: Board, scene: Of<"poll">, y: number, lead: number): void {
  const w = (WIDTH - 20) / 2;
  const h = BOTTOM - y;
  scene.options.forEach((option, i) => {
    const x = i === 0 ? LEFT : LEFT + w + 20;
    const ink = POLL_INKS[i] as string;
    const share = b.value(`share${i}`);
    const lost = lead >= 0 && lead !== i;
    const rot = i === 0 ? -0.014 : 0.014;
    const hang = (p: { turn: number; dy: number; dx: number; light: number }, t: number) => {
      if (!lost) return;
      const k = Math.max(0, t - b.since("reveal") - 0.55);
      const swing = Math.min(1, k * 4) * (1 + 0.5 * Math.exp(-k * 3) * Math.sin(k * 11));
      p.turn += 0.075 * swing;
      p.dy += 34 * swing;
      p.light = 1 - 0.5 * Math.min(1, k * 4);
    };
    const enter = i === 0 ? "left" : "right";
    b.print1(x, y, w, h, (ctx) => {
      paper(ctx, 0, 0, w, h, "#F3EEE2", { seed: 40 + i });
      halftone(ctx, 6, 6, w - 12, h - 12, ink, -0.6, 2.2, 14);
    }, { at: 0.12, enter, rot, move: hang });
    // The ink, and its wet edge.
    b.print1(x + 5, y + 5, w - 10, h - 10, (ctx) => {
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, w - 10, h - 10);
    }, {
      at: 0.12,
      enter,
      rot,
      move: (p, t) => {
        p.y0 = 1 - (0.06 + 0.94 * Math.max(0, Math.min(1, share.value)));
        hang(p, t);
      },
    }, 0);
    // The slogan, as big as the sheet above the count lets it.
    const head = lead === i ? 52 : 0;
    const room = h - 176 - head;
    let text = b.fit(option.toUpperCase(), w - 92, 2, [92, 84, 76], "fat");
    for (const [lines, size] of [[3, 76], [3, 68], [3, 62], [4, 56], [4, 50], [4, 44], [5, 40], [5, 36], [6, 32]] as const) {
      if (blockHeight(text, 1.06) <= room && !isCut(text, option)) break;
      text = b.fit(option.toUpperCase(), w - 92, lines, [size], "fat");
    }
    const letter = OPTION_LETTERS[i] as string;
    b.print1(x, y, w, h, (ctx) => {
      const top = 20 + head;
      setLines(ctx, text, w / 2, top + Math.max(0, (room - blockHeight(text, 1.06)) / 2), BLACK, { face: "fat", lineHeight: 1.06 });
      disc(ctx, 62, h - 76, 46, letter);
    }, { at: 0.2, enter, rot, move: hang });
    const count = b.label(`pct${i}`);
    b.live(`pct${i}`, x + w - 26, y + h - 78, 1, {
      at: 0.5,
      enter: "pop",
      move: (p, t) => {
        const hit = Math.exp(-(t - count.changedAt) * 9);
        p.sx = p.sy = p.sx * (1 + 0.16 * hit);
        hang(p, t);
      },
    });
  });
  b.print1(CENTER - 64, y + h * 0.36, 128, 128, (ctx) => {
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = YELLOW;
    burstPath(ctx, 64, 64, 64, 64, 11, 0.24, 3);
    ctx.fill();
    ctx.shadowColor = "transparent";
    setLine(ctx, "OU", 34, 47, 60, 34, BLACK, "fat");
  }, { at: 0.42, enter: "slam", rot: -0.12, move: (p, _t, age) => void (p.turn += Math.sin(age * 2) * 0.05) }, 22);
  if (lead >= 0) stamp(b, "GANHOU!", lead === 0 ? LEFT + w / 2 : LEFT + w * 1.5 + 20, y + 14, 380, 116, RED, 0.7, -0.07, 1.8);
}

function disc(ctx: Canvas2D, x: number, y: number, r: number, letter: string): void {
  ctx.fillStyle = BLACK;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  const f = fat(r * 1.15);
  ctx.font = f;
  ctx.fillStyle = WHITE;
  ctx.fillText(letter, x - measureWith(f)(letter) / 2, y + r * 0.46);
}

/** Three or four: strips of colored paper pulled out from the edge of the stage. */
function race(b: Board, scene: Of<"poll">, y: number, lead: number): void {
  const n = scene.options.length;
  const gap = 14;
  const h = Math.min(116, (BOTTOM - y - gap * (n - 1)) / n);
  let top = y + (BOTTOM - y - h * n - gap * (n - 1)) / 2;
  scene.options.forEach((option, i) => {
    const row = top;
    const ink = POLL_INKS[i] as string;
    const pull = b.value(`pull${i}`);
    const dark = (t: number) => (lead >= 0 && lead !== i ? 1 - 0.55 * Math.min(1, Math.max(0, (t - b.since("reveal") - 0.4) / 0.3)) : 1);
    b.print1(LEFT, row + 5, WIDTH, h - 10, (ctx) => paper(ctx, 0, 0, WIDTH, h - 10, BLACK, { seed: 50 + i, flat: true }), { at: 0.1 + i * 0.07, enter: "right", move: (p, t) => void (p.light = dark(t)) });
    b.print1(-20, row, 1060, h, (ctx) => {
      paper(ctx, 0, 0, 1060, h, ink, { torn: true, seed: 60 + i, lift: 6 });
    }, {
      at: 0.3 + i * 0.07,
      enter: "left",
      move: (p, t) => {
        p.dx += -(WIDTH - 118) * (1 - Math.max(0, Math.min(1, pull.value)));
        p.light = dark(t);
      },
    });
    const text = b.fit(option, WIDTH - 110 - 190, 2, h > 100 ? [54, 50, 46, 42, 38, 34] : [44, 40, 36, 32]);
    b.print1(LEFT, row, WIDTH, h, (ctx) => {
      disc(ctx, 54, h / 2, Math.min(40, h * 0.38), OPTION_LETTERS[i] as string);
      const lh = 1.12;
      let ty = (h - blockHeight(text, lh)) / 2;
      ctx.font = slim(text.size);
      for (const line of text.lines) {
        const base = ty + text.size * lh * 0.5 + text.size * 0.43;
        ctx.lineWidth = 13;
        ctx.lineJoin = "round";
        ctx.strokeStyle = BLACK;
        ctx.strokeText(line, 112, base);
        ctx.fillStyle = WHITE;
        ctx.fillText(line, 112, base);
        ty += text.size * lh;
      }
    }, { at: 0.34 + i * 0.07, enter: "pop", move: (p, t) => void (p.light = dark(t)) });
    b.live(`pct${i}`, RIGHT - 22, row + h / 2, 1, {
      at: 0.5 + i * 0.07,
      enter: "pop",
      move: (p, t) => {
        const k = lead === i ? 1 + 0.1 * Math.sin(t * 6) : 1;
        p.sx *= k;
        p.sy *= k;
        p.light = dark(t);
      },
    });
    top += h + gap;
  });
}

export function pollLive(b: Board, scene: Of<"poll">): void {
  const total = scene.tally.reduce((sum, n) => sum + n, 0);
  const pct = percentages(scene.tally);
  const share = shares(scene.tally);
  const most = Math.max(0.5, ...share);
  const duo = scene.options.length === 2;
  const lead = leader(scene.tally);
  scene.options.forEach((_, i) => {
    b.value(`share${i}`).target = share[i] ?? 0;
    b.value(`pull${i}`).target = (share[i] ?? 0) / most;
    b.say(`pct${i}`, `${pct[i] ?? 0}%`, "", { size: duo ? 104 : 58, face: "fat", ink: WHITE, edge: duo ? 20 : 14, maxWidth: 340 });
  });
  const letters = letterList(OPTION_LETTERS.slice(0, scene.options.length));
  if (scene.phase === "reveal") footer(b, lead >= 0 ? `DEU ${OPTION_LETTERS[lead]}!` : "NINGUÉM VOTOU", lead >= 0 ? `   ${formatCount(total)} ${noun(total, "voto")}` : "");
  else howTo(b, `DIGITE ${letters}`, total, "voto");
}
