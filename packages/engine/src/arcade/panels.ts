import { ARCADE_INFO, BOT_MODE_LABELS, TIER_DIAMONDS, type ArcadeKind, type ArcadeState, type BotMode, type Side } from "@tik-live/shared";
import { BLACK, diamond, DIAMOND, fat, fit, formatCount, heart, HELP, HURT, outlined, paper, RED, setLine, shrinkToFit, sideSlip, slim, splitFountain, star, WHITE, YELLOW, type Canvas2D } from "../text/kit";
import { MODE_INK } from "./art";

/** Everything printed around the robot's game (ADR-0053). Each draws from its own top-left corner. */

export const TITLE = { w: 640, h: 50 } as const;
export const SCORE = { w: 400, h: 96 } as const;
export const MENU = { w: 1080, h: 124 } as const;
/** The room's like goal, across the top of the game; and each person's, by the host. */
export const RACE = { w: 1080, h: 52 } as const;
export const EACH = { w: 372, h: 48 } as const;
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
  ctx.font = slim(28);
  const mw = ctx.measureText(mood).width + 24;
  paper(ctx, w - 6, 6, mw, 40, MODE_INK[s.mode], { seed: 9, flat: true, lift: 3 });
  ctx.fillStyle = BLACK;
  ctx.fillText(mood, w + 6, 37);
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
  ctx.font = slim(30);
  const x = SCORE.w - 8 - w - 18;
  outlined(ctx, unit, x, 36, WHITE, BLACK, 9);
  const mark = beaten ? "NOVO RECORDE!" : best > 0 ? `RECORDE ${formatCount(best)}` : "SEM RECORDE AINDA";
  ctx.font = slim(26);
  outlined(ctx, mark, x, 70, beaten ? YELLOW : "#E8E2D2", BLACK, 8);
  ctx.textAlign = "left";
}

/** What every gift does right now: the price on top, what hurts in red, what a heart does in green, dearer to the right. */
export function paintMenu(ctx: Canvas2D, kind: ArcadeKind): void {
  const info = ARCADE_INFO[kind];
  const label = 212;
  const cell = (MENU.w - label) / TIER_DIAMONDS.length;
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 0, MENU.w, MENU.h);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = slim(26);
  ctx.fillStyle = WHITE;
  ctx.fillText("PRESENTE DE", 20, 27);
  TIER_DIAMONDS.forEach((price, i) => {
    const text = String(price) + (i === TIER_DIAMONDS.length - 1 ? "+" : "");
    ctx.font = fat(25);
    const x = label + cell * (i + 0.5) - (ctx.measureText(text).width + 30) / 2;
    diamond(ctx, x + 11, 18, 22, DIAMOND);
    ctx.fillStyle = YELLOW;
    ctx.fillText(text, x + 30, 27);
  });
  const row = (y: number, side: Side, name: string, items: readonly string[]) => {
    const h = 43;
    ctx.fillStyle = side === "hurt" ? HURT : HELP;
    ctx.fillRect(0, y, label - 2, h);
    if (side === "help") heart(ctx, 34, y + h / 2, 32, WHITE);
    else {
      ctx.fillStyle = YELLOW;
      ctx.beginPath();
      ctx.moveTo(34, y + 5);
      ctx.lineTo(53, y + 38);
      ctx.lineTo(15, y + 38);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = BLACK;
      ctx.fillRect(31.5, y + 15, 5, 12);
      ctx.fillRect(31.5, y + 30, 5, 5);
    }
    const who = shrinkToFit(name, slim, 29, 20, label - 74);
    ctx.font = who.font;
    ctx.fillStyle = WHITE;
    ctx.fillText(who.text, 62, y + 33);
    ctx.textAlign = "center";
    items.forEach((item, i) => {
      const x = label + i * cell;
      ctx.fillStyle = (side === "hurt" ? HURTS : HELPS)[i] as string;
      ctx.fillRect(x, y, cell - 2, h);
      const what = shrinkToFit(item.toUpperCase(), slim, 30, 19, cell - 14);
      ctx.font = what.font;
      ctx.fillStyle = WHITE;
      ctx.fillText(what.text, x + cell / 2 - 1, y + h / 2 + what.size * 0.4);
    });
    ctx.textAlign = "left";
  };
  row(36, "hurt", "QUALQUER UM", info.hurt);
  row(81, "help", "DE CORAÇÃO", info.help);
}

const HURTS = ["#4A1512", "#631813", "#861C15", "#AE2118", RED];
const HELPS = ["#0C3A24", "#0A5231", "#077040", "#05804A", "#00894B"];

/** What the room's likes are about to do. The bar behind it is the layer's: it moves every frame. */
export function paintRace(ctx: Canvas2D, kind: ArcadeKind, room: { value: number; target: number; tier: number }, close: boolean): void {
  const left = Math.max(0, room.target - room.value);
  const what = (ARCADE_INFO[kind].hurt[room.tier] ?? "").toUpperCase();
  heart(ctx, 46, RACE.h / 2, 38, WHITE);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = fat(34);
  const count = left ? `${close ? "SÓ " : ""}${formatCount(left)}` : "JÁ ERA";
  outlined(ctx, count, 76, 39, YELLOW, BLACK, 9);
  const x = 76 + ctx.measureText(count).width + 14;
  const rest = shrinkToFit(left ? `CURTIDAS DA SALA PRA CAIR: ${what}` : what, slim, 34, 22, RACE.w - x - 24);
  ctx.font = rest.font;
  outlined(ctx, rest.text, x, 26 + rest.size * 0.39, WHITE, BLACK, 8);
}

/** Everyone's own goal, or whoever is closest to theirs. */
export function paintEach(ctx: Canvas2D, each: { goal: number; name: string; value: number; target: number }): void {
  const { w, h } = EACH;
  paper(ctx, 0, 0, w, h, BLACK, { seed: 3, flat: true, lift: 3 });
  if (each.name) {
    ctx.fillStyle = HURT;
    ctx.fillRect(5, 5, (w - 10) * Math.min(1, each.value / each.target), h - 10);
  }
  heart(ctx, 28, h / 2, 26, WHITE);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "right";
  const count = each.name ? `${formatCount(each.value)}/${formatCount(each.target)}` : formatCount(each.goal);
  ctx.font = fat(24);
  const cw = ctx.measureText(count).width;
  ctx.fillStyle = YELLOW;
  ctx.fillText(count, w - 14, 33);
  ctx.textAlign = "left";
  const who = shrinkToFit(each.name ? each.name.toUpperCase() : "TUA META DE CURTIDAS", slim, 28, 18, w - 50 - cw - 26);
  ctx.font = who.font;
  ctx.fillStyle = WHITE;
  ctx.fillText(who.text, 48, 34);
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
