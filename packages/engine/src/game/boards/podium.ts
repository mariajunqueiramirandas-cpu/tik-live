import type { GameScene } from "@tik-live/shared";
import { BLACK, burstPath, type Canvas2D, crown, fat, halftone, MEDALS, ORANGE, paper, PINK, RED, setLine, SKY, slim, WHITE, YELLOW } from "../../text/kit";
import { measureWith } from "../../text/sprites";
import { blockHeight, Board, CENTER, FOOT, LEFT, setLines, WIDTH } from "../board";
import { ellipsize, formatCount } from "../model";
import { foot, footer } from "./common";

type Scoreboard = Extract<GameScene, { kind: "scoreboard" }>;
type Podium = Extract<GameScene, { kind: "podium" }>;
interface Place {
  name: string;
  points: number;
}

/**
 * The best players as stickers on an album page (ADR-0052): three numbered
 * slots, first place in the middle and higher, each player's sticker slapped
 * onto theirs. Ink, not foil: shine is for gifts.
 */
const PAGE_Y = 548;
const SLOT_W = 300;
const SLOTS = [
  { x: CENTER - 158, y: PAGE_Y + 92, w: 316, h: 372 },
  { x: LEFT + 14, y: PAGE_Y + 166, w: SLOT_W, h: 330 },
  { x: LEFT + WIDTH - 14 - SLOT_W, y: PAGE_Y + 196, w: SLOT_W, h: 330 },
] as const;
const BACKS = [
  [YELLOW, ORANGE],
  [SKY, "#1F7BFF"],
  ["#FFA8C9", PINK],
] as const;

function page(b: Board, title: string, h: number): void {
  b.print1(LEFT - 12, PAGE_Y, WIDTH + 24, h, (ctx) => {
    paper(ctx, 0, 0, WIDTH + 24, h, "#F6EFDD", { seed: 44, lift: 9 });
    halftone(ctx, 6, 6, WIDTH + 12, h - 12, "rgba(31,75,255,0.16)", 1.1, -0.4, 16);
    // The middle fold.
    ctx.fillStyle = "rgba(0,0,0,0.07)";
    ctx.fillRect(WIDTH / 2 + 2, 0, 20, h);
  }, { enter: "unroll" });
  const f = b.fit(title.toUpperCase(), 800, 1, [76, 70, 64, 58, 52, 46, 40, 34], "fat");
  const w = Math.max(...f.widths) + 80;
  b.print1(CENTER - w / 2, PAGE_Y - 82, w, 104, (ctx) => {
    paper(ctx, 0, 0, w, 104, RED, { torn: true, seed: 27, lift: 7 });
    setLines(ctx, f, w / 2, 52 - blockHeight(f) / 2, WHITE, { face: "fat" });
  }, { at: 0.15, enter: "slam", rot: -0.02, weight: 1 });
}

/** An empty slot: the number that belongs there. */
function slot(b: Board, place: number, at: number, waiting: boolean): void {
  const s = SLOTS[place] as (typeof SLOTS)[number];
  b.print1(s.x, s.y, s.w, s.h, (ctx) => {
    ctx.fillStyle = "#E4DAC2";
    ctx.fillRect(0, 0, s.w, s.h);
    ctx.strokeStyle = "#A9997A";
    ctx.lineWidth = 5;
    ctx.setLineDash([18, 12]);
    ctx.strokeRect(4, 4, s.w - 8, s.h - 8);
    ctx.setLineDash([]);
    ctx.fillStyle = waiting ? RED : "#A9997A";
    const size = s.h * 0.56;
    ctx.font = fat(size);
    ctx.fillText("?", (s.w - measureWith(fat(size))("?")) / 2, s.h * 0.62);
    setLine(ctx, `${place + 1}º LUGAR`, 60, s.h - 66, s.w - 120, 36, waiting ? RED : "#8A7B5E", "slim");
  }, { at, enter: "pop", move: waiting
      ? (p, t) => {
          // The drumroll: the slot can't keep still.
          p.dx = Math.sin(t * 38) * 5;
          p.turn = Math.sin(t * 29) * 0.012;
          const s2 = 1.03 + 0.03 * Math.sin(t * 7);
          p.sx *= s2;
          p.sy *= s2;
        }
      : undefined as never }, 6);
}

function sticker(b: Board, place: number, row: Place, since: number, at: number): void {
  const s = SLOTS[place] as (typeof SLOTS)[number];
  b.print1(s.x, s.y, s.w, s.h, (ctx) => player(ctx, s.w, s.h, place, row), { since, at, enter: "slam", rot: [0.012, -0.03, 0.028][place] as number, weight: place === 0 ? 2.6 : 1.4 }, 20);
  if (place === 0)
    b.print1(CENTER - 62, s.y - 66, 124, 96, (ctx) => {
      ctx.lineJoin = "round";
      crown(ctx, 62, 50, 104, BLACK);
      crown(ctx, 62, 48, 80, MEDALS[0]);
    }, { since, at: at + 0.3, enter: "drop", weight: 0.4, rot: 0.06 });
}

/** Rays behind first place, under everyone's stickers. */
function rays(b: Board, since: number, at: number): void {
  b.print1(CENTER - 260, SLOTS[0].y - 60, 520, 480, (ctx) => {
    ctx.fillStyle = YELLOW;
    burstPath(ctx, 260, 240, 268, 262, 16, 0.24, 6);
    ctx.fill();
  }, { since, at, enter: "pop", move: (p, _t, age) => void (p.turn = age * 0.12) });
}

/** A player's sticker: their initial as the portrait, their place, their name, their points. */
function player(ctx: Canvas2D, w: number, h: number, place: number, row: Place): void {
  paper(ctx, 0, 0, w, h, WHITE, { seed: 80 + place, flat: true, lift: 8 });
  const [from, to] = BACKS[place] as readonly [string, string];
  const m = 13;
  const photo = h - 118;
  ctx.save();
  ctx.beginPath();
  ctx.rect(m, m, w - m * 2, photo);
  ctx.clip();
  ctx.fillStyle = from;
  ctx.fillRect(m, m, w - m * 2, photo);
  halftone(ctx, m, m, w - m * 2, photo, to, 0.1, 1, 15);
  const initial = [...row.name.replace(/^[^\p{L}\p{N}]+/u, "")][0]?.toUpperCase() ?? "?";
  const size = photo * 1.02;
  const iw = measureWith(fat(size))(initial);
  ctx.font = fat(size);
  ctx.fillStyle = BLACK;
  ctx.fillText(initial, w / 2 - iw / 2 + 9, m + photo * 0.9 + 9);
  ctx.fillStyle = WHITE;
  ctx.fillText(initial, w / 2 - iw / 2, m + photo * 0.9);
  ctx.restore();
  // Place, in the corner.
  ctx.fillStyle = BLACK;
  ctx.beginPath();
  ctx.arc(m + 40, m + 40, 38, 0, Math.PI * 2);
  ctx.fill();
  setLine(ctx, String(place + 1), m + 18, m + 20, 44, 40, MEDALS[place] as string, "fat");
  ctx.fillStyle = BLACK;
  const name = row.name.toUpperCase();
  let ns = 50;
  while (ns > 30 && measureWith(fat(ns))(name) > w - 30) ns--;
  const text = ellipsize(name, w - 30, measureWith(fat(ns)));
  ctx.font = fat(ns);
  ctx.fillText(text, (w - measureWith(fat(ns))(text)) / 2, m + photo + 28 + ns * 0.4);
  const pts = `${formatCount(row.points)} pts`;
  ctx.font = slim(38);
  ctx.fillStyle = RED;
  ctx.fillText(pts, (w - measureWith(slim(38))(pts)) / 2, h - 14);
}

/** A game's result: the top three as stickers, fourth and fifth on slips. */
export function scoreboard(b: Board, scene: Scoreboard): void {
  page(b, scene.title, 556);
  if (scene.rows.length === 0) {
    for (let i = 0; i < 3; i++) slot(b, i, 0.25 + i * 0.08, false);
    footer(b, "NINGUÉM PONTUOU", "");
    foot(b);
    return;
  }
  const order = [1.0, 0.65, 0.35]; // first place lands last
  for (let i = 0; i < 3; i++) slot(b, i, 0.2, false);
  rays(b, b.since("enter"), 1.12);
  for (let i = 0; i < 3; i++) {
    const row = scene.rows[i];
    if (row) sticker(b, i, row, b.since("enter"), order[i] as number);
  }
  scene.rows.slice(3, 5).forEach((row, k) => {
    const w = (WIDTH - 16) / 2;
    const h = 72;
    b.print1(LEFT + k * (w + 16), FOOT - 30, w, h, (ctx) => {
      paper(ctx, 0, 0, w, h, WHITE, { seed: 90 + k });
      ctx.font = fat(38);
      ctx.fillStyle = RED;
      ctx.fillText(String(k + 4), 20, 51);
      const pts = formatCount(row.points);
      const pw = measureWith(fat(38))(pts);
      ctx.fillText(pts, w - 20 - pw, 51);
      ctx.font = slim(40);
      ctx.fillStyle = BLACK;
      ctx.fillText(ellipsize(row.name, w - pw - 100, measureWith(slim(40))), 62, 53);
    }, { at: 1.25 + k * 0.1, enter: "up", rot: k ? 0.012 : -0.012 });
  });
}

/**
 * The loop's podium (ADR-0028): empty slots, the one the drumroll is for
 * shaking, and each player's sticker slammed on the moment it's revealed.
 */
export function podium(b: Board, scene: Podium): void {
  page(b, scene.title, 556);
  for (let i = 0; i < scene.places.length; i++) slot(b, i, 0.25 + i * 0.08, scene.suspense === i + 1 && !scene.places[i]);
  if (scene.places[0]) rays(b, b.since("place0"), 0.17);
  // First place is drawn last: it overlaps the other two.
  for (let i = scene.places.length - 1; i >= 0; i--) {
    const row = scene.places[i];
    if (row) sticker(b, i, row, b.since(`place${i}`), 0.05);
  }
  foot(b);
}

export function podiumLive(b: Board, scene: Podium): void {
  const shown = scene.places.filter((place) => place !== null).length;
  if (scene.suspense !== null) footer(b, `QUEM É O ${scene.suspense}º LUGAR?`, "");
  else if (shown === scene.places.length) footer(b, "PARABÉNS!", "   o placar geral começa do zero");
  else footer(b, "", "somando os pontos de todos os jogos");
}
