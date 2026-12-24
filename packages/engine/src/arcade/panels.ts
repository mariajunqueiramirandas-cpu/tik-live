import { ARCADE_INFO, BOT_MODE_LABELS, GIFT_LADDER, type ArcadeKind, type ArcadeState, type BotMode, type Side } from "@tik-live/shared";
import { BLACK, diamond, DIAMOND, fat, fit, formatCount, heart, HELP, HURT, outlined, paper, RED, setLine, shrinkToFit, sideSlip, slim, splitFountain, star, WHITE, YELLOW, type Canvas2D } from "../text/kit";
import { drawIcon, giftIcon } from "../text/icons";
import { MODE_INK } from "./art";

/** Everything printed around the robot's game (ADR-0053). Each draws from its own top-left corner. */

export const TITLE = { w: 640, h: 50 } as const;
export const SCORE = { w: 400, h: 96 } as const;
export const MENU = { w: 1080, h: 124 } as const;
/** The room's like goal, across the top of the game; and each person's, by the host. */
export const RACE = { w: 1080, h: 58 } as const;
export const EACH = { w: 372, h: 94 } as const;
export const SLIP = { w: 520, h: 112 } as const;
export const POSTER = { w: 800, h: 380 } as const;

/** Which game this is, and how the robot feels like playing. */
export function paintTitle(ctx: Canvas2D, s: Pick<ArcadeState, "kind" | "mode" | "run">): void {
  const title = shrinkToFit(ARCADE_INFO[s.kind].title.toUpperCase(), fat, 32, 22, TITLE.w - 230);
  ctx.font = title.font;
  const w = Math.min(TITLE.w - 200, ctx.measureText(title.text).width + 30);
  paper(ctx, 0, 0, w, 48, WHITE, { seed: 5, flat: true });
  ctx.fillStyle = BLACK;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = title.font;
  ctx.fillText(title.text, 15, 24 + title.size * 0.38);
  const mood = `ROBÔ ${BOT_MODE_LABELS[s.mode].toUpperCase()}`;
  ctx.font = slim(32);
  const mw = ctx.measureText(mood).width + 24;
  paper(ctx, w - 6, 6, mw, 40, MODE_INK[s.mode], { seed: 9, flat: true, lift: 3 });
  ctx.fillStyle = BLACK;
  ctx.fillText(mood, w + 6, 38);
}

/** The score, big, and the mark to beat under it. */
export function paintScore(ctx: Canvas2D, kind: ArcadeKind, score: number, best: number): void {
  const beaten = best > 0 && score > best;
  const text = formatCount(score);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "right";
  ctx.font = fat(78);
  const w = ctx.measureText(text).width;
  outlined(ctx, text, SCORE.w - 8, 72, beaten ? YELLOW : WHITE, BLACK, 14);
  const unit = ARCADE_INFO[kind].unit[score === 1 ? 0 : 1].toUpperCase();
  ctx.font = slim(34);
  const x = SCORE.w - 8 - w - 18;
  outlined(ctx, unit, x, 36, WHITE, BLACK, 9);
  const mark = beaten ? "NOVO RECORDE!" : best > 0 ? `RECORDE ${formatCount(best)}` : "SEM RECORDE";
  ctx.font = slim(32);
  outlined(ctx, mark, x, 74, beaten ? YELLOW : "#E8E2D2", BLACK, 8);
  ctx.textAlign = "left";
}

/** How many steps of the ladder fit at a size that reads on a phone, and so how many pages it has. */
export const MENU_STEPS = 5;
export const MENU_PAGES = Math.ceil(GIFT_LADDER.length / MENU_STEPS);

/** Which side something is on, for whoever can't tell red from green: a heart, or a warning sign. */
function sideMark(ctx: Canvas2D, side: Side, x: number, y: number, size: number): void {
  if (side === "help") return heart(ctx, x, y, size, WHITE);
  ctx.fillStyle = YELLOW;
  ctx.beginPath();
  ctx.moveTo(x, y - size * 0.5);
  ctx.lineTo(x + size * 0.56, y + size * 0.48);
  ctx.lineTo(x - size * 0.56, y + size * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = BLACK;
  ctx.fillRect(x - size * 0.07, y - size * 0.2, size * 0.14, size * 0.36);
  ctx.fillRect(x - size * 0.07, y + size * 0.24, size * 0.14, size * 0.14);
}

/** Part of the gift ladder: each price with a gift people know, and what it does to this game. Red wrecks, green helps. `lit` is the step someone just sent. */
export function paintMenu(ctx: Canvas2D, kind: ArcadeKind, page: number, lit: number): void {
  const info = ARCADE_INFO[kind];
  const cell = MENU.w / MENU_STEPS;
  const top = 70;
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 0, MENU.w, MENU.h);
  ctx.textBaseline = "alphabetic";
  for (let i = 0; i < MENU_STEPS; i++) {
    const n = page * MENU_STEPS + i;
    const step = GIFT_LADDER[n];
    if (!step) break;
    const x = i * cell;
    const w = cell - 4;
    const hot = n === lit;
    ctx.fillStyle = hot ? YELLOW : step.side === "hurt" ? "#4A1512" : "#0C3A24";
    ctx.fillRect(x + 2, 0, w, top);
    ctx.fillStyle = step.side === "hurt" ? HURT : HELP;
    ctx.fillRect(x + 2, top, w, MENU.h - top);
    drawIcon(ctx, giftIcon(step.gift), x + 40, top / 2, 58);
    ctx.textAlign = "left";
    const price = `${step.price}${n === GIFT_LADDER.length - 1 ? "+" : ""}`;
    ctx.font = shrinkToFit(price, fat, 34, 24, w - 104).font;
    ctx.fillStyle = hot ? BLACK : YELLOW;
    ctx.fillText(price, x + 76, 36);
    diamond(ctx, x + 76 + ctx.measureText(price).width + 16, 24, 20, hot ? BLACK : DIAMOND);
    const gift = shrinkToFit(step.gift.toUpperCase(), slim, 28, 22, w - 80);
    ctx.font = gift.font;
    ctx.fillStyle = hot ? BLACK : WHITE;
    ctx.fillText(gift.text, x + 76, 64);
    const effect = shrinkToFit(((step.side === "hurt" ? info.hurt : info.help)[step.tier] as string).toUpperCase(), slim, 38, 26, w - 54);
    ctx.font = effect.font;
    const half = (ctx.measureText(effect.text).width + 36) / 2;
    const middle = x + 2 + w / 2;
    sideMark(ctx, step.side, middle - half + 13, top + 27, 26);
    ctx.fillStyle = WHITE;
    ctx.fillText(effect.text, middle - half + 34, top + 27 + effect.size * 0.39);
  }
}

/** What the room's likes are about to do. The bar behind it is the layer's: it moves every frame. */
export function paintRace(ctx: Canvas2D, kind: ArcadeKind, room: { value: number; target: number; tier: number }, close: boolean): void {
  const left = Math.max(0, room.target - room.value);
  const what = (ARCADE_INFO[kind].hurt[room.tier] ?? "").toUpperCase();
  heart(ctx, 46, RACE.h / 2, 38, WHITE);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = fat(40);
  const count = left ? `${close ? "SÓ " : ""}${formatCount(left)}` : "JÁ ERA";
  outlined(ctx, count, 76, 43, YELLOW, BLACK, 9);
  const x = 76 + ctx.measureText(count).width + 14;
  const rest = shrinkToFit(left ? `CURTIDAS DA SALA PRA CAIR ${what}` : what, slim, 38, 26, RACE.w - x - 24);
  ctx.font = rest.font;
  outlined(ctx, rest.text, x, 28 + rest.size * 0.39, WHITE, BLACK, 8);
}

/** Everyone's own goal, or whoever is closest to theirs. */
export function paintEach(ctx: Canvas2D, each: { goal: number; name: string; value: number; target: number }): void {
  const { w, h } = EACH;
  paper(ctx, 0, 0, w, h, BLACK, { seed: 3, flat: true, lift: 4 });
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const who = shrinkToFit(each.name ? each.name.toUpperCase() : "TUA META DE CURTIDAS", slim, 38, 26, w - 36);
  ctx.font = who.font;
  ctx.fillStyle = WHITE;
  ctx.fillText(who.text, 18, 40);
  if (each.name) {
    ctx.fillStyle = "#4A1512";
    ctx.fillRect(8, 49, w - 16, h - 57);
    ctx.fillStyle = HURT;
    ctx.fillRect(8, 49, (w - 16) * Math.min(1, each.value / each.target), h - 57);
  }
  heart(ctx, 34, 68, 30, WHITE);
  ctx.font = fat(32);
  outlined(ctx, each.name ? `${formatCount(each.value)} DE ${formatCount(each.target)}` : formatCount(each.goal), 58, 80, YELLOW, BLACK, 7);
}

/** "ANA mandou GATO NO TOPO", torn red or clean green. */
export function paintSlip(ctx: Canvas2D, kind: ArcadeKind, side: Side, tier: number, by: string, likes?: number): void {
  sideSlip(ctx, 0, 0, SLIP.w, SLIP.h, side, tier * 7 + by.length);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const name = shrinkToFit(by.toUpperCase(), fat, 38, 24, SLIP.w - 40);
  ctx.font = name.font;
  ctx.fillStyle = WHITE;
  ctx.fillText(name.text, 20, 41);
  const effect = (side === "hurt" ? ARCADE_INFO[kind].hurt : ARCADE_INFO[kind].help)[tier]?.toUpperCase() ?? "";
  const what = shrinkToFit(likes ? `${effect}: ${formatCount(likes)} CURTIDAS` : effect, slim, 32, 24, SLIP.w - 40);
  ctx.font = what.font;
  ctx.fillStyle = side === "hurt" ? YELLOW : WHITE;
  ctx.fillText(what.text, 20, 75);
}

/** The bill before a run. */
export function paintReady(ctx: Canvas2D, s: Pick<ArcadeState, "kind" | "mode" | "run" | "best">): void {
  const { w, h } = POSTER;
  const info = ARCADE_INFO[s.kind];
  paper(ctx, 0, 0, w, h, YELLOW, { seed: 21, torn: true, lift: 12 });
  const words = info.title.toUpperCase().split(" ");
  const half = Math.ceil(words.length / 2);
  setLine(ctx, words.slice(0, half).join(" "), 40, 34, w - 80, 86, BLACK);
  setLine(ctx, words.slice(half).join(" "), 40, 140, w - 80, 86, BLACK);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const goal = shrinkToFit(info.goal, slim, 36, 26, w - 90);
  ctx.font = goal.font;
  ctx.fillStyle = BLACK;
  ctx.fillText(goal.text, w / 2, 280);
  const best = s.best[s.kind] ?? 0;
  const line = `TENTATIVA ${s.run} · ROBÔ ${BOT_MODE_LABELS[s.mode].toUpperCase()}${best ? ` · RECORDE ${formatCount(best)}` : ""}`;
  const small = shrinkToFit(line, slim, 32, 24, w - 110);
  ctx.font = small.font;
  const lw = ctx.measureText(small.text).width + 40;
  ctx.fillStyle = BLACK;
  ctx.fillRect((w - lw) / 2, 302, lw, 48);
  ctx.fillStyle = MODE_INK[s.mode as BotMode];
  ctx.fillText(small.text, w / 2, 338);
  ctx.textAlign = "left";
}

const WRECK: Record<ArcadeKind, string> = { garcom: "QUEBROU TUDO", pinguim: "GLUB GLUB", lava: "VIROU CARVÃO", capivara: "ATROPELADA", goleiro: "TRÊS GOLS!" };

/** The bill after it: what happened, whose fault it was, and how far it got. */
export function paintOver(ctx: Canvas2D, s: Pick<ArcadeState, "kind" | "score" | "end" | "best">): void {
  const { w, h } = POSTER;
  const by = s.end?.by ?? null;
  const record = s.end?.record === true;
  paper(ctx, 0, 0, w, h, record ? splitFountain(ctx, 0, 0, w, h) : by ? HURT : WHITE, { seed: 33, torn: true, lift: 12 });
  const ink = by && !record ? WHITE : BLACK;
  setLine(ctx, WRECK[s.kind], 40, 34, w - 80, 104, ink);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  if (by) {
    ctx.font = slim(34);
    ctx.fillStyle = ink;
    ctx.fillText("CULPA DE", w / 2, 188);
    const name = shrinkToFit(by.toUpperCase(), fat, 64, 30, w - 100);
    ctx.font = name.font;
    ctx.fillStyle = record ? BLACK : YELLOW;
    ctx.fillText(name.text, w / 2, 250);
  } else {
    ctx.font = fat(48);
    ctx.fillStyle = ink;
    ctx.fillText("ERROU SOZINHO", w / 2, 228);
  }
  const unit = ARCADE_INFO[s.kind].unit[s.score === 1 ? 0 : 1].toUpperCase();
  const line = record ? `NOVO RECORDE: ${formatCount(s.score)} ${unit}` : `${formatCount(s.score)} ${unit} · RECORDE ${formatCount(s.best[s.kind] ?? s.score)}`;
  const score = shrinkToFit(line, slim, 40, 28, w - 150);
  ctx.font = score.font;
  const lw = ctx.measureText(score.text).width + 50;
  ctx.fillStyle = BLACK;
  ctx.fillRect((w - lw) / 2, 284, lw, 62);
  ctx.fillStyle = record ? YELLOW : WHITE;
  ctx.fillText(score.text, w / 2, 329);
  if (record) for (const x of [70, w - 70]) star(ctx, x, 315, 60, BLACK);
  ctx.textAlign = "left";
}

/** A name on a car, a ball, a meteor. */
export function paintTag(ctx: Canvas2D, name: string, w: number, h: number): void {
  const text = fit(name, slim(28), w - 28);
  ctx.font = slim(28);
  const tw = ctx.measureText(text).width + 22;
  ctx.fillStyle = BLACK;
  ctx.fillRect((w - tw) / 2, 2, tw, h - 4);
  ctx.fillStyle = YELLOW;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, w / 2, h - 11);
  ctx.textAlign = "left";
}
