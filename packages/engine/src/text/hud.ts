import type { AlertKind, GoalKind, GoalView, LeaderBoard, LeaderRow, Ticker, UpNextItem } from "@tik-live/shared";
import { Spring, SPRINGS } from "../anim/spring";
import type { Gl } from "../gl/gl";
import {
  BLACK,
  BLEED,
  BLUE,
  columnWidth,
  crown,
  diamond,
  fat,
  fit,
  formatClock,
  formatCount,
  formatCountdown,
  goalFraction,
  goalLeft,
  goalNear,
  goldLeaf,
  GREEN,
  heart,
  HUD,
  KRAFT,
  lineOrTwo,
  type Mark,
  meter,
  ORANGE,
  paintPanel,
  paper,
  pickHeader,
  PINK,
  place,
  play,
  plus,
  RED,
  ringFraction,
  setLine,
  share,
  shrinkToFit,
  slim,
  sparkle,
  splitFountain,
  stageY,
  star,
  WAY_COLORS,
  WAY_MARKS,
  WHITE,
  YELLOW,
  type Canvas2D,
} from "./kit";
import { measureWith, TextSprite, truncate } from "./sprites";
import { PLAQUE_LEFT } from "./powers";

/**
 * The stage's calm edges (ADR-0049): what stays on screen, small and
 * still, around the character, so the center can do the talking.
 *
 * - The title row, and a row of chips under it: the AI badge (a legal
 *   requirement, never hidden) and, from the effects layer, now playing.
 * - Left of the character, the kings: who gives the most and who taps the
 *   most, both at once (or a vote, or one viewer's pick), with the "dono da
 *   live" under them.
 * - Right of the character, the goals as two bars that say what's left,
 *   the always-on support line, and alerts as name cards.
 * - Up next rests in the moment stage under the character (`spotlight.ts`)
 *   and moves to the top of the left column during a game.
 *
 * During a game the side cards fold to one line per row and end above the
 * board. Painted when content changes; anything that counts or fills
 * repaints at most 20 to 30 times a second while it moves.
 */

const LEFT = HUD.margin;
const PAD = 14;
/** Anything that moves repaints at most this often. */
const FRAME_S = 1 / 30;
/** Turns what's painted next a touch, around a sheet's center: pasted by hand, never quite level. */
function askew(ctx: Canvas2D, w: number, h: number, degrees: number): void {
  ctx.translate(w / 2, h / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.translate(-w / 2, -h / 2);
}

function enter(sprite: TextSprite, wasHidden: boolean): void {
  if (wasHidden) {
    sprite.opacity.snap(0);
    sprite.offsetY.snap(-16);
  }
  sprite.opacity.target = 1;
  sprite.offsetY.target = 0;
}

/** Where the right column starts, at rest or in a game. */
function rightX(compact: boolean): number {
  return HUD.right - columnWidth(compact);
}

// ---- the title and its chips ---------------------------------------------------

const TITLE = { size: 42, minSize: 28, maxWidth: HUD.right - HUD.margin - 48, height: 56 };

/** The segment's title, and the AI-disclosure badge under it (a legal requirement: always on). */
export class Chrome {
  readonly title: TextSprite;
  readonly badge: TextSprite;
  /** The segment's title, and what goes over it while a gift has the show's name (ADR-0054), on gold. */
  private titleText = "";
  private takenBy: string | null = null;
  private narrow = false;
  private badgeText = "";
  constructor(gl: Gl) {
    this.title = new TextSprite(gl);
    this.badge = new TextSprite(gl);
    this.badge.opacity.snap(1);
  }

  /** Where the badge ends (stage px): the now-playing chip sits right of it. */
  get badgeRight(): number {
    return this.badge.width > 0 ? this.badge.x + this.badge.width - BLEED : LEFT + 240;
  }

  setTitle(text: string, scale: number): void {
    if (text === this.titleText) return;
    this.titleText = text;
    if (this.takenBy === null) this.slide(scale);
  }

  /** The show carries a gifter's name (or null: the segment's title again). `narrow` leaves room for the legends' plaque. */
  takeTitle(text: string | null, narrow: boolean, scale: number): void {
    if (text === this.takenBy && narrow === this.narrow) return;
    const changed = text !== this.takenBy;
    this.takenBy = text;
    this.narrow = narrow;
    if (changed) this.slide(scale);
    else if (this.titleText) this.paintTitle(scale);
  }

  private slide(scale: number): void {
    if (!this.takenBy && !this.titleText) return;
    this.paintTitle(scale);
    this.title.opacity.snap(0);
    this.title.opacity.target = 1;
    this.title.offsetX.snap(-40);
    this.title.offsetX.target = 0;
  }

  setBadge(text: string, scale: number): void {
    this.badgeText = text;
    this.paintBadge(scale);
  }

  repaint(scale: number): void {
    if (this.titleText || this.takenBy) this.paintTitle(scale);
    if (this.badgeText) this.paintBadge(scale);
  }

  update(dt: number, now: number): void {
    this.title.update(dt, now);
    this.badge.update(dt, now);
  }

  private paintTitle(scale: number): void {
    const text = shrinkToFit(this.takenBy ?? this.titleText, fat, TITLE.size, TITLE.minSize, this.narrow ? PLAQUE_LEFT - LEFT - 52 : TITLE.maxWidth);
    const width = measureWith(text.font)(text.text) + 44;
    const height = TITLE.height;
    place(this.title, LEFT - 6, HUD.titleTop - 2);
    paintPanel(this.title, width, height, scale, (ctx) => {
      askew(ctx, width, height, -0.7);
      paper(ctx, 0, 0, width, height, this.takenBy ? goldLeaf(ctx, 0, 0, width, height) : WHITE, { seed: 11 });
      ctx.font = text.font;
      ctx.fillStyle = BLACK;
      ctx.fillText(text.text, 22, height / 2 + text.size * 0.38);
    });
  }

  /** The AI badge: white on black tape, plain and always there. */
  private paintBadge(scale: number): void {
    const f = slim(26);
    const text = this.badgeText;
    const height = 42;
    const width = measureWith(f)(text) + 32;
    place(this.badge, LEFT, HUD.chipsTop);
    paintPanel(this.badge, width, height, scale, (ctx) => {
      paper(ctx, 0, 0, width, height, BLACK, { seed: 5, flat: true, lift: 3 });
      ctx.font = f;
      ctx.fillStyle = WHITE;
      ctx.fillText(text, 16, height / 2 + 10);
    });
  }
}

// ---- up next ---------------------------------------------------------------------

/** Where up next is drawn: big in the moment stage, as a pill atop the left column in a game, or not at all. */
export type NextPlacement = "stage" | "column" | "hidden";

const NEXT_STAGE = { width: 700, height: 124, ring: 116, radius: 50, line: 14 };
const NEXT_PILL = { height: 72, ring: 64, radius: 25, line: 7 };
/** Under a minute the ring turns gold, in the last seconds it turns hot and pulses every second. */
const NEXT_SOON_S = 60;
const NEXT_FINAL_S = 10;

type NextMood = "calm" | "soon" | "final" | "due";

/** How urgent the countdown looks, from the seconds left. */
export function nextMood(left: number): NextMood {
  if (left <= 0) return "due";
  if (left <= NEXT_FINAL_S) return "final";
  return left <= NEXT_SOON_S ? "soon" : "calm";
}

/** What the card calls the thing up next. */
export function nextLabel(kind: UpNextItem["kind"], due: boolean): string {
  if (due) return "COMEÇA JÁ JÁ";
  if (kind === "game") return "PRÓXIMO JOGO";
  return kind === "podium" ? "PÓDIO DA RODADA" : "A SEGUIR";
}

/**
 * What's next on the show, on a ring that drains as it gets close: calm in
 * the host's color, gold under a minute, hot and pulsing every second at
 * the end. The open loop that keeps people a few minutes more, so at rest
 * it's the moment stage's resting card, right under the character.
 */
export class UpNext {
  readonly card: TextSprite;
  readonly ring: TextSprite;
  private item: UpNextItem | null = null;
  /** When it's due, on the stage clock (seconds), and how long the ring had when it was set. */
  private deadline = 0;
  private total = 1;
  private mood: NextMood = "calm";
  private ringPaintedAt = -1;
  private second = Number.NaN;
  /** Where it's drawn now, and where it's going (it fades out, moves, and fades back in). */
  private shown: NextPlacement = "hidden";
  private wanted: NextPlacement = "hidden";

  constructor(gl: Gl) {
    this.card = new TextSprite(gl);
    this.ring = new TextSprite(gl);
  }

  /** Something is up next. */
  get active(): boolean {
    return this.item !== null;
  }

  /** The last seconds, or due: it outranks the stage's other moments. */
  get urgent(): boolean {
    return this.item !== null && (this.mood === "final" || this.mood === "due");
  }

  /** The room it takes atop the left column (0 unless it's a pill there). */
  get columnHeight(): number {
    return this.item && this.wanted === "column" ? NEXT_PILL.height + HUD.gap : 0;
  }

  set(items: readonly UpNextItem[], now: number, scale: number): void {
    const next = items[0] ?? null;
    const before = this.item;
    this.item = next;
    if (!next) {
      this.wanted = "hidden";
      return;
    }
    const fresh = !before || before.kind !== next.kind || before.title !== next.title;
    const left = next.inMs / 1000;
    this.deadline = now + left;
    if (fresh || left > this.total) this.total = Math.max(1, left);
    this.mood = nextMood(left);
    if (this.shown !== "hidden") {
      this.paintCard(scale, fresh, now);
      this.paintRing(now, scale);
      if (fresh) this.card.pop(1.06);
    }
  }

  update(dt: number, now: number, placement: NextPlacement, scale: number): void {
    this.wanted = this.item ? placement : "hidden";
    if (this.wanted !== this.shown) {
      // Out where it is, then in where it's going.
      this.card.opacity.target = 0;
      this.ring.opacity.target = 0;
      if (this.shown === "hidden" || this.card.opacity.value < 0.05) {
        this.shown = this.wanted;
        if (this.shown !== "hidden") {
          this.mood = nextMood(this.deadline - now);
          this.paintCard(scale, false, now);
          this.paintRing(now, scale);
          enter(this.card, true);
          enter(this.ring, true);
          this.card.pop(0.92);
        }
      }
    }
    if (this.item && this.shown !== "hidden") {
      const left = this.deadline - now;
      const mood = nextMood(left);
      if (mood !== this.mood) {
        this.mood = mood;
        this.paintCard(scale, true, now);
      }
      const second = Math.ceil(left);
      if (second !== this.second) {
        // A beat on every second at the end, and a slow one while it's due.
        if (mood === "final") this.ring.pop(1.16);
        else if (mood === "due" && second % 2 === 0) this.ring.pop(1.07);
      }
      // The ring drains smoothly at the end; before that a step a second is enough.
      if (second !== this.second || (mood === "final" && now - this.ringPaintedAt >= FRAME_S)) this.paintRing(now, scale);
    }
    this.card.update(dt, now);
    this.ring.update(dt, now);
  }

  repaint(scale: number): void {
    if (!this.item || this.shown === "hidden") return;
    this.paintCard(scale, false, 0);
    this.second = Number.NaN;
  }

  /** The poster's ink: yellow, orange under a minute, red at the end. */
  private color(): string {
    switch (this.mood) {
      case "calm":
        return YELLOW;
      case "soon":
        return ORANGE;
      default:
        return RED;
    }
  }

  private paintCard(scale: number, crossfade: boolean, now: number): void {
    const item = this.item as UpNextItem;
    const color = this.color();
    const ink = color === RED ? WHITE : BLACK;
    if (this.shown === "column") {
      // A strip atop the left column: the clock, then the title.
      const width = HUD.gameColumn;
      const height = NEXT_PILL.height;
      const textX = NEXT_PILL.ring + 20;
      const title = lineOrTwo(item.title, slim, 34, 28, 27, 22, width - textX - PAD);
      place(this.card, LEFT, HUD.sideTop);
      paintPanel(
        this.card,
        width,
        height,
        scale,
        (ctx) => {
          paper(ctx, 0, 0, width, height, color, { seed: 21 });
          ctx.font = title.font;
          ctx.fillStyle = ink;
          const lineH = title.size * 1.08;
          title.lines.forEach((line, i) => ctx.fillText(line, textX, height / 2 + title.size * 0.4 + (i - (title.lines.length - 1) / 2) * lineH));
        },
        crossfade,
        now,
      );
      return;
    }
    const { width, height, ring } = NEXT_STAGE;
    const textX = ring + 26;
    const room = width - textX - 24;
    const label = shrinkToFit(nextLabel(item.kind, this.mood === "due"), slim, 32, 24, room);
    place(this.card, 540 - width / 2, stageY(height));
    paintPanel(
      this.card,
      width,
      height,
      scale,
      (ctx) => {
        askew(ctx, width, height, 0.6);
        paper(ctx, 0, 0, width, height, color, { seed: 22 });
        ctx.font = label.font;
        ctx.fillStyle = ink;
        ctx.fillText(label.text, textX, 42);
        setLine(ctx, item.title.toUpperCase(), textX, 56, room, 48, ink);
      },
      crossfade,
      now,
    );
  }

  /** The clock: a black disc with the time left cut out of it as a wedge. */
  private paintRing(now: number, scale: number): void {
    const item = this.item as UpNextItem;
    const left = Math.max(0, this.deadline - now);
    this.second = Math.ceil(this.deadline - now);
    this.ringPaintedAt = now;
    const pill = this.shown === "column";
    const { ring: size, radius, line } = pill ? NEXT_PILL : NEXT_STAGE;
    const color = this.color();
    const c = size / 2;
    const fraction = this.mood === "due" ? 1 : ringFraction(left, this.total);
    if (pill) place(this.ring, LEFT + 6, HUD.sideTop + (NEXT_PILL.height - size) / 2);
    else place(this.ring, 540 - NEXT_STAGE.width / 2 + 10, stageY(NEXT_STAGE.height) + (NEXT_STAGE.height - size) / 2);
    paintPanel(this.ring, size, size, scale, (ctx) => {
      ctx.fillStyle = BLACK;
      ctx.beginPath();
      ctx.arc(c, c, radius + line * 0.45, 0, Math.PI * 2);
      ctx.fill();
      if (fraction > 0.002) {
        ctx.lineWidth = line * 0.62;
        ctx.strokeStyle = color === RED ? WHITE : color;
        ctx.beginPath();
        ctx.arc(c, c, radius - line * 0.05, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
        ctx.stroke();
      }
      ctx.textAlign = "center";
      if (this.mood === "due") {
        (item.kind === "podium" ? crown : play)(ctx, c + (item.kind === "podium" ? 0 : 3), c, radius * 0.85, WHITE);
        return;
      }
      // Under a minute, just the seconds, bigger.
      const s = Math.ceil(left);
      const text = s < 60 ? String(s) : formatCountdown(s);
      const shown = shrinkToFit(text, s < 60 ? fat : slim, pill ? 30 : 50, 14, radius * 2 - line - 8);
      ctx.font = shown.font;
      ctx.fillStyle = WHITE;
      ctx.fillText(shown.text, c, c + shown.size * 0.38);
    });
  }
}

// ---- the kings ------------------------------------------------------------------

/** A chat vote shown in the kings' place while it's open (ADR-0029), or one viewer's pick (`by`, ADR-0039). */
export interface HudVote {
  title: string;
  options: string[];
  tally: number[];
  by?: string;
}

/** Whether a gift just came in for the gifters shown: their diamonds grew. Gifts aging out of the window only shrink them. */
export function giftCameIn(before: readonly LeaderRow[], after: readonly LeaderRow[]): boolean {
  const total = (rows: readonly LeaderRow[]) => rows.reduce((sum, row) => sum + row.value, 0);
  return total(after) > total(before);
}

/** The vote's tab: what to type. */
export function voteTab(options: number): string {
  return options <= 2 ? "VOTE: DIGITE 1 OU 2" : `VOTE: DIGITE 1 A ${options}`;
}

/** The two sheets' heights and the gap between them, at rest and in a game. */
const KINGS = { rest: { owner: 128, likes: 62 }, game: { owner: 66, likes: 52 }, overlap: 6 };

/**
 * Who's on top, left of the character. The top gifter owns the paredão: its
 * name goes up in gold, the way every real one is named after somebody
 * ("PAREDÃO DE DUDA"), until someone outgives them. Under it, on pink, the
 * top liker. Whoever isn't there yet is an invitation. The full top three
 * take the moment stage when they change (`spotlight.ts`). A vote or one
 * viewer's pick takes this card's place while it's open.
 */
export class LeaderCard {
  readonly sprite: TextSprite;
  private readonly boards: Record<LeaderBoard, { rows: LeaderRow[]; windowMin: number }> = { likes: { rows: [], windowMin: 15 }, gifts: { rows: [], windowMin: 60 } };
  private vote: HudVote | null = null;
  private visible = false;
  private compact = false;
  private body = 0;
  private readonly top = new Spring(HUD.sideTop, SPRINGS.snappy);

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  /** A ranking's rows (top three), for the moment stage. */
  rows(board: LeaderBoard): readonly LeaderRow[] {
    return this.boards[board].rows;
  }

  /** A ranking's window in minutes. */
  windowMin(board: LeaderBoard): number {
    return this.boards[board].windowMin;
  }

  set(board: LeaderBoard, rows: readonly LeaderRow[], windowMin: number, now: number, scale: number): void {
    const before = this.boards[board].rows;
    this.boards[board] = { rows: rows.slice(0, 3), windowMin };
    const gift = board === "gifts" && giftCameIn(before, this.boards.gifts.rows);
    if (this.vote) return;
    const newKing = (before[0]?.name ?? "") !== (rows[0]?.name ?? "");
    if (newKing || (before[0]?.value ?? 0) !== (rows[0]?.value ?? 0) || !this.visible) this.paint(scale, this.visible && newKing, now);
    if (gift || newKing) this.sprite.pop(newKing ? 1.14 : 1.05);
  }

  /** Shows a vote instead of the kings (null: back to the kings). */
  setVote(vote: HudVote | null, now: number, scale: number): void {
    const crossfade = this.visible;
    const opened = vote !== null && this.vote === null;
    this.vote = vote;
    this.paint(scale, crossfade, now);
    if (opened && crossfade) this.sprite.pop(1.06);
  }

  /** Where the card ends (stage px), or where it would start when hidden. */
  bottom(above: number): number {
    return this.visible ? this.top.target + this.body : HUD.sideTop + above - HUD.gap;
  }

  /** `above` is the room up next takes atop the column; `compact` folds the card for a game. */
  update(dt: number, now: number, above: number, compact: boolean, scale: number): void {
    if (compact !== this.compact) {
      this.compact = compact;
      if (this.visible) this.paint(scale, true, now);
    }
    this.top.target = HUD.sideTop + above;
    this.top.step(dt);
    place(this.sprite, LEFT, this.top.value);
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    this.paint(scale, false, 0);
  }

  private paint(scale: number, crossfade: boolean, now: number): void {
    const wasHidden = !this.visible;
    const vote = this.vote;
    if (!vote && !this.boards.gifts.rows.length && !this.boards.likes.rows.length) {
      this.visible = false;
      this.sprite.opacity.target = 0;
      return;
    }
    this.visible = true;
    const fade = crossfade && !wasHidden;
    if (vote?.by) this.paintPick(vote as HudVote & { by: string }, scale, fade, now);
    else if (vote) this.paintVote(vote, scale, fade, now);
    else this.paintKings(scale, fade, now);
    if (wasHidden) this.top.snap(this.top.target);
    enter(this.sprite, wasHidden);
  }

  private draw(height: number, scale: number, paint: (ctx: Canvas2D) => void, crossfade: boolean, now: number): void {
    this.body = height;
    paintPanel(this.sprite, columnWidth(this.compact), height, scale, paint, crossfade, now);
  }

  private paintKings(scale: number, crossfade: boolean, now: number): void {
    const width = columnWidth(this.compact);
    const { owner: ownerH, likes: likesH } = this.compact ? KINGS.game : KINGS.rest;
    const height = ownerH + likesH - KINGS.overlap;
    const owner = this.boards.gifts.rows[0];
    const liker = this.boards.likes.rows[0];
    this.draw(
      height,
      scale,
      (ctx) => {
        // The top liker's strip goes up first, the owner's sheet overlaps it.
        ctx.save();
        ctx.translate(0, ownerH - KINGS.overlap);
        askew(ctx, width, likesH, 0.8);
        paper(ctx, 0, 0, width, likesH, PINK, { seed: 31, lift: 4 });
        heart(ctx, 32, likesH / 2 + 1, 30, BLACK);
        const count = liker ? formatCount(liker.value) : "";
        const countFont = fat(this.compact ? 24 : 27);
        const countW = count ? measureWith(countFont)(count) + 12 : 0;
        const name = shrinkToFit(liker ? liker.name : "Toque na tela!", slim, this.compact ? 30 : 33, 20, width - 56 - 16 - countW);
        ctx.font = name.font;
        ctx.fillStyle = BLACK;
        ctx.fillText(name.text, 56, likesH / 2 + name.size * 0.4);
        ctx.font = countFont;
        ctx.textAlign = "right";
        ctx.fillText(count, width - 14, likesH / 2 + 10);
        ctx.restore();
        ctx.save();
        askew(ctx, width, ownerH, -0.8);
        // Gold only once somebody paid for it.
        paper(ctx, 0, 0, width, ownerH, owner ? goldLeaf(ctx, 0, 0, width, ownerH) : KRAFT, { seed: 30 });
        const price = owner ? formatCount(owner.value) : "";
        if (this.compact) {
          const w = price ? measureWith(fat(24))(price) + 34 : 0;
          setLine(ctx, owner ? owner.name.toUpperCase() : "PAREDÃO SEM DONO", 16, 15, width - 32 - w - (w ? 10 : 0), ownerH - 30, BLACK);
          if (price) this.price(ctx, price, width - 14, ownerH / 2, 24);
        } else {
          ctx.font = slim(26);
          ctx.fillStyle = BLACK;
          ctx.fillText(owner ? "PAREDÃO DE" : "PAREDÃO", 18, 36);
          if (price) this.price(ctx, price, width - 16, 26, 25);
          setLine(ctx, owner ? owner.name.toUpperCase() : "SEM DONO", 18, 52, width - 36, ownerH - 72, BLACK);
        }
        ctx.restore();
      },
      crossfade,
      now,
    );
  }

  /** What it took: a diamond and the count, ending at `right`. */
  private price(ctx: Canvas2D, text: string, right: number, cy: number, size: number): void {
    const f = fat(size);
    const w = measureWith(f)(text);
    ctx.font = f;
    ctx.fillStyle = BLACK;
    ctx.textAlign = "right";
    ctx.fillText(text, right, cy + size * 0.38);
    ctx.textAlign = "left";
    diamond(ctx, right - w - size * 0.62, cy + 1, size * 0.85, BLACK);
  }

  /** One viewer chooses (a gift power or the raffle's prize): their name on the tab, the options numbered, no tally. */
  private paintPick(vote: HudVote & { by: string }, scale: number, crossfade: boolean, now: number): void {
    const width = columnWidth(this.compact);
    const options = this.compact ? [] : vote.options.slice(0, 3);
    const head = 58;
    const rowH = 52;
    const foot = this.compact ? 46 : 44;
    const height = head + options.length * rowH + foot;
    this.draw(
      height,
      scale,
      (ctx) => {
        paper(ctx, 0, 0, width, height, goldLeaf(ctx, 0, 0, width, height), { seed: 41 });
        setLine(ctx, pickHeader(vote.by), PAD, 16, width - PAD * 2, 30, BLACK, "slim");
        options.forEach((option, i) => this.option(ctx, i, option, head + i * rowH, width, rowH, "", 0, false));
        const hint = shrinkToFit(`${vote.by}, manda o número no chat`, slim, 25, 18, width - PAD * 2);
        ctx.font = hint.font;
        ctx.fillStyle = BLACK;
        ctx.fillText(hint.text, PAD, height - 14);
      },
      crossfade,
      now,
    );
  }

  /** One numbered option on black: the number is what people type, so it's the biggest thing in the row. */
  private option(ctx: Canvas2D, index: number, text: string, y: number, width: number, rowH: number, end: string, share: number, leading: boolean): void {
    const x = PAD - 4;
    const w = width - x * 2;
    ctx.fillStyle = BLACK;
    ctx.fillRect(x, y + 3, w, rowH - 6);
    if (share > 0) {
      ctx.fillStyle = leading ? PINK : "#6B2A45";
      ctx.fillRect(x, y + 3, w * share, rowH - 6);
    }
    ctx.font = fat(34);
    ctx.fillStyle = YELLOW;
    ctx.fillText(String(index + 1), x + 12, y + rowH / 2 + 13);
    const endW = end ? measureWith(fat(26))(end) + 14 : 0;
    const label = shrinkToFit(text, slim, 29, 20, w - 54 - endW - 8);
    ctx.font = label.font;
    ctx.fillStyle = WHITE;
    ctx.fillText(label.text, x + 48, y + rowH / 2 + label.size * 0.4);
    if (end) {
      ctx.font = fat(26);
      ctx.textAlign = "right";
      ctx.fillText(end, x + w - 10, y + rowH / 2 + 10);
      ctx.textAlign = "left";
    }
  }

  /** Chat's vote: what to type on the tab, a bar per option, the leader in gold. In a game, only the leader. */
  private paintVote(vote: HudVote, scale: number, crossfade: boolean, now: number): void {
    const width = columnWidth(this.compact);
    const all = vote.options.slice(0, 3);
    const total = vote.tally.reduce((sum, n) => sum + n, 0);
    const lead = total ? vote.tally.indexOf(Math.max(...vote.tally)) : -1;
    const shown = this.compact ? [Math.max(0, lead)] : all.map((_, i) => i);
    const head = this.compact ? 54 : 92;
    const rowH = 54;
    const height = head + shown.length * rowH + 10;
    this.draw(
      height,
      scale,
      (ctx) => {
        paper(ctx, 0, 0, width, height, YELLOW, { seed: 42 });
        setLine(ctx, voteTab(all.length), PAD, 16, width - PAD * 2, 28, BLACK, "slim");
        if (!this.compact) {
          const title = shrinkToFit(vote.title, slim, 28, 20, width - PAD * 2);
          ctx.font = title.font;
          ctx.fillStyle = BLACK;
          ctx.fillText(title.text, PAD, 80);
        }
        shown.forEach((index, row) => {
          const portion = total ? (vote.tally[index] ?? 0) / total : 0;
          this.option(ctx, index, all[index] ?? "", head + row * rowH, width, rowH, total ? `${Math.round(portion * 100)}%` : "", portion, index === lead);
        });
      },
      crossfade,
      now,
    );
  }
}

// ---- the stream's goals ----------------------------------------------------------

/** How long a goal just reached shows "META BATIDA!" before the next goal. */
const CELEBRATE_S = 4;
/** Near a goal, a light runs along its bar this often, lasting this long. */
const NEAR_SWEEP_EVERY_S = 1.8;
const NEAR_SWEEP_S = 0.7;
/**
 * The goal panel repaints at most this often while a bar fills or a light
 * runs along it. Likes arrive a few times a second in a storm, so small
 * steps jump instead of animating: the cloud broadcaster paints in software.
 */
const GOAL_FRAME_S = 1 / 20;
const GOAL_STEP = 0.02;
const GOAL_LOOK: Record<GoalKind, { color: string; mark: Mark }> = {
  likes: { color: PINK, mark: heart },
  gifts: { color: "#FFC52E", mark: diamond },
};
const GOAL_ROW = { rest: 62, game: 54 };

/**
 * The like and gift goals (ADR-0036), right of the character: the
 * paredão's level meters. A row of lamps each, lit as they come in, under
 * what's left ("FALTAM 1.760"). Near the goal the last lamps blink (and
 * the moment stage says "QUASE LÁ!" big); reaching it lights the whole
 * panel yellow with a pop.
 */
export class GoalPanel {
  readonly sprite: TextSprite;
  private goals: GoalView[] = [];
  /** Until when (stage clock, seconds) each goal just reached shows its celebration. */
  private readonly celebrating = new Map<GoalKind, number>();
  private readonly fill: Record<GoalKind, Spring> = { likes: new Spring(0, SPRINGS.gentle), gifts: new Spring(0, SPRINGS.gentle) };
  private readonly painted: Record<GoalKind, number> = { likes: -1, gifts: -1 };
  private paintedAt = 0;
  private sweepPainted = false;
  private compact = false;
  private body = 0;

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  /** A goal as last sent, for the moment stage. */
  goal(kind: GoalKind): GoalView | undefined {
    for (let i = 0; i < this.goals.length; i++) if ((this.goals[i] as GoalView).kind === kind) return this.goals[i];
    return undefined;
  }

  /** The goal is close (80% and up) and not celebrating. Runs every frame: no closures. */
  near(kind: GoalKind): boolean {
    const goal = this.goal(kind);
    return goal !== undefined && goalNear(goal) && !this.celebrating.has(kind);
  }

  set(goals: readonly GoalView[], now: number, scale: number): void {
    const wasHidden = this.goals.length === 0;
    let reached = false;
    for (const goal of goals) {
      const before = this.goals.find((old) => old.kind === goal.kind);
      if (before && goal.level > before.level) {
        this.celebrating.set(goal.kind, now + CELEBRATE_S);
        reached = true;
      }
      const spring = this.fill[goal.kind];
      const fraction = goalFraction(goal);
      if (!before || Math.abs(fraction - spring.value) < GOAL_STEP) spring.snap(fraction);
      else if (!this.celebrating.has(goal.kind)) spring.target = fraction;
    }
    this.goals = goals.slice(0, 2);
    if (this.goals.length === 0) {
      this.celebrating.clear();
      this.sprite.opacity.target = 0;
      return;
    }
    this.paint(now, scale);
    if (wasHidden) enter(this.sprite, true);
    else if (reached) this.sprite.pop(1.12);
  }

  update(dt: number, now: number, compact: boolean, scale: number): void {
    let dirty = false;
    let crossfade = false;
    if (compact !== this.compact) {
      this.compact = compact;
      dirty = crossfade = true;
    }
    // Only while a goal celebrates (the map is empty otherwise).
    if (this.celebrating.size)
      for (const [kind, until] of this.celebrating) {
        if (until > now) continue;
        this.celebrating.delete(kind);
        // The next goal starts where its count already is.
        const goal = this.goal(kind);
        if (goal) this.fill[kind].snap(goalFraction(goal));
        dirty = crossfade = true;
      }
    let moving = false;
    for (let i = 0; i < this.goals.length; i++) {
      const kind = (this.goals[i] as GoalView).kind;
      const spring = this.fill[kind];
      spring.step(dt);
      if (Math.abs(spring.value - this.painted[kind]) > 0.003) moving = true;
    }
    const sweeping = this.sweepAt(now) !== null;
    if (this.goals.length) {
      if (dirty) this.paint(now, scale, crossfade);
      else if ((moving || sweeping || this.sweepPainted) && now - this.paintedAt >= GOAL_FRAME_S) this.paint(now, scale);
    }
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.goals.length) this.paint(this.paintedAt, scale);
  }

  /** Where the panel ends (stage px), or just above where it would start when there are no goals. */
  bottom(): number {
    return this.goals.length ? HUD.sideTop + this.body : HUD.sideTop - HUD.gap;
  }

  /** The light along a near goal's bar, 0 to 1, or null between sweeps (or when no goal is near). */
  private sweepAt(now: number): number | null {
    let any = false;
    for (let i = 0; i < this.goals.length; i++) if (this.near((this.goals[i] as GoalView).kind)) any = true;
    if (!any) return null;
    const p = (now % NEAR_SWEEP_EVERY_S) / NEAR_SWEEP_S;
    return p <= 1 ? p : null;
  }

  private paint(now: number, scale: number, crossfade = false): void {
    const goals = this.goals;
    const width = columnWidth(this.compact);
    const shine = this.sweepAt(now);
    this.sweepPainted = shine !== null;
    this.paintedAt = now;
    for (const goal of goals) this.painted[goal.kind] = this.fill[goal.kind].value;
    const party = goals.some((goal) => this.celebrating.has(goal.kind));
    const row = this.compact ? GOAL_ROW.game : GOAL_ROW.rest;
    const pad = 9;
    const height = pad * 2 + goals.length * row;
    this.body = height;
    place(this.sprite, rightX(this.compact), HUD.sideTop);
    paintPanel(
      this.sprite,
      width,
      height,
      scale,
      (ctx) => {
        paper(ctx, 0, 0, width, height, party ? YELLOW : BLACK, { seed: 51, flat: true });
        goals.forEach((goal, i) => {
          const top = pad + i * row;
          const look = GOAL_LOOK[goal.kind];
          const done = this.celebrating.has(goal.kind);
          const near = !done && goalNear(goal);
          const lamps = 16;
          const fraction = done ? 1 : this.fill[goal.kind].value;
          const text = done ? "META BATIDA!" : near ? `${goalLeft(goal)}!` : goalLeft(goal);
          const size = this.compact ? 26 : 30;
          look.mark(ctx, 28, top + size * 0.62, size * 0.92, party ? BLACK : look.color);
          const shown = shrinkToFit(text, slim, size, 20, width - 60);
          ctx.font = shown.font;
          ctx.fillStyle = party ? BLACK : WHITE;
          ctx.fillText(shown.text, 50, top + size * 0.98);
          // The next lamp blinks when it's nearly there.
          const blink = near && shine !== null ? 1 / lamps : 0;
          meter(ctx, 14, top + row - 20, width - 28, 14, fraction + blink, done ? "#FFC52E" : look.color, lamps, near ? WHITE : look.color);
        });
      },
      crossfade,
      now,
    );
  }
}

// ---- the support line ---------------------------------------------------------------

/** How long each line stays up before the next. */
const TICKER_TURN_S = 4.5;
const TICKER_H = 88;
const TICKER_COMPACT_H = 70;

/**
 * Always on (ADR-0041), under the goals: one line at a time, taking turns
 * between what gifts pay for, what each gift gets on the show (a gift power
 * with its price) and the free ways to help. Lines wrap to two rows instead
 * of being cut; each new one slides in. In a game it shares its spot with
 * a name card, which goes first.
 */
export class SupportTicker {
  readonly sprite: TextSprite;
  private ticker: Ticker | null = null;
  private index = 0;
  private turnedAt = 0;
  private compact = false;
  private readonly top = new Spring(HUD.sideTop, SPRINGS.snappy);

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  set(ticker: Ticker | null, now: number, scale: number): void {
    const wasHidden = !this.ticker;
    this.ticker = ticker;
    if (!ticker) {
      this.sprite.opacity.target = 0;
      return;
    }
    this.index = 0;
    this.turnedAt = now;
    this.paint(scale, !wasHidden, now);
    if (wasHidden) enter(this.sprite, true);
  }

  /** Where the line ends (stage px), or `fallback` when it's off. */
  bottom(fallback: number): number {
    return this.ticker ? this.top.target + (this.compact ? TICKER_COMPACT_H : TICKER_H) : fallback;
  }

  /** `above` is where the goals end; `yieldTo` is true while a name card has its spot. */
  update(dt: number, now: number, above: number, compact: boolean, yieldTo: boolean, scale: number): void {
    const ticker = this.ticker;
    if (ticker && compact !== this.compact) {
      this.compact = compact;
      this.paint(scale, true, now);
    } else this.compact = compact;
    if (ticker && ticker.lines.length > 1 && now - this.turnedAt >= TICKER_TURN_S) {
      this.index = (this.index + 1) % ticker.lines.length;
      this.turnedAt = now;
      this.paint(scale, true, now);
      this.sprite.offsetX.snap(18);
      this.sprite.offsetX.target = 0;
    }
    if (ticker) this.sprite.opacity.target = yieldTo ? 0 : 1;
    const top = above + HUD.gap;
    if (this.top.target !== top && !this.sprite.visible()) this.top.snap(top);
    this.top.target = top;
    this.top.step(dt);
    place(this.sprite, rightX(this.compact), this.top.value);
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.ticker) this.paint(scale, false, 0);
  }

  private paint(scale: number, crossfade: boolean, now: number): void {
    const ticker = this.ticker as Ticker;
    const line = ticker.lines[this.index % ticker.lines.length] as Ticker["lines"][number];
    const width = columnWidth(this.compact);
    const height = this.compact ? TICKER_COMPACT_H : TICKER_H;
    const priced = line.diamonds ? formatCount(line.diamonds) : "";
    const priceFont = fat(this.compact ? 34 : 40);
    const priceW = priced ? Math.max(70, measureWith(priceFont)(priced) + 58) : 58;
    paintPanel(
      this.sprite,
      width,
      height,
      scale,
      (ctx) => {
        askew(ctx, width, height, 0.7);
        // A shop's price sign: the price in white on red, what it buys in black on yellow.
        paper(ctx, 0, 0, width, height, priced ? YELLOW : WHITE, { seed: 61 });
        ctx.fillStyle = priced ? RED : WAY_COLORS[line.way];
        ctx.fillRect(6, 6, priceW, height - 12);
        if (priced) {
          diamond(ctx, 28, height / 2 + 1, 26, WHITE);
          ctx.font = priceFont;
          ctx.fillStyle = WHITE;
          ctx.fillText(priced, 46, height / 2 + (this.compact ? 13 : 15));
        } else WAY_MARKS[line.way](ctx, 6 + priceW / 2, height / 2, 32, line.way === "follow" ? WHITE : BLACK);
        const x = priceW + 18;
        const text = lineOrTwo(line.text, slim, 30, 27, 29, 21, width - x - 12);
        ctx.font = text.font;
        ctx.fillStyle = BLACK;
        const lineH = text.size * 1.12;
        const first = height / 2 - ((text.lines.length - 1) * lineH) / 2 + text.size * 0.4;
        text.lines.forEach((row, i) => ctx.fillText(row, x, first + i * lineH));
      },
      crossfade,
      now,
    );
  }
}

// ---- alerts ------------------------------------------------------------------------

const TOAST = { minWidth: 220, height: 84, gap: 8, life: 6, loudLife: 7.5 };

/** What goes between the name and the highlighted end: "duda enviou Rose", "duda ativou Fura-fila!". */
export function alertVerb(kind: AlertKind): string {
  return kind === "gift" ? " enviou " : kind === "perk" ? " ativou " : " ";
}

/** The name card's second line: what they did ("enviou Rose ×5", "começou a seguir"). */
export function toastLine(kind: AlertKind, detail: string): string {
  return `${alertVerb(kind)}${detail}`.trim();
}

/** How many name cards fit between `top` and `floor` (at most three; none when there's no room). */
export function toastSlots(top: number, floor: number): number {
  return Math.max(0, Math.min(3, Math.floor((floor - top + TOAST.gap) / (TOAST.height + TOAST.gap))));
}

const TOAST_MARKS: Record<AlertKind, Mark> = { gift: diamond, follow: plus, share, level: star, crown, perk: diamond, raffle: sparkle, back: star };

/**
 * Alerts as name cards, right of the character, newest on top: the
 * viewer's name big and what they did under it. Each slides in from the edge with a
 * pop; the paid ones (a gift, a new top gifter, a gift power) are gold leaf.
 */
export class Alerts {
  private readonly items: Array<{ sprite: TextSprite; bornAt: number; slot: Spring; kind: AlertKind; parts: [string, string]; width: number }> = [];
  private readonly pool: TextSprite[] = [];
  private compact = false;

  constructor(private readonly gl: Gl) {}

  /** A name card is up (or coming in). Runs every frame: no closures. */
  get showing(): boolean {
    for (let i = 0; i < this.items.length; i++) if ((this.items[i] as { sprite: TextSprite }).sprite.opacity.target > 0) return true;
    return false;
  }

  push(kind: AlertKind, name: string, detail: string, now: number, scale: number): void {
    const sprite = this.pool.pop() ?? new TextSprite(this.gl);
    const parts: [string, string] = [truncate(name, 24), toastLine(kind, detail)];
    const width = this.paint(sprite, kind, parts, scale);
    sprite.opacity.snap(0);
    sprite.opacity.target = 1;
    sprite.offsetX.snap(70);
    sprite.offsetX.target = 0;
    sprite.offsetY.snap(0);
    sprite.offsetY.target = 0;
    sprite.pop(0.86);
    for (const item of this.items) item.slot.target += 1;
    this.items.unshift({ sprite, bornAt: now, slot: new Spring(0, SPRINGS.snappy), kind, parts, width });
    while (this.items.length > 4) this.retire(this.items.length - 1);
  }

  /** `top` is where the stack starts; only `slots` name cards stay up at once; `compact` sizes them for a game. */
  update(dt: number, now: number, top: number, slots: number, compact: boolean, scale: number): void {
    if (compact !== this.compact) {
      this.compact = compact;
      this.repaint(scale);
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!;
      const life = item.kind === "crown" || item.kind === "perk" ? TOAST.loudLife : TOAST.life;
      if (now - item.bornAt > life || item.slot.target >= slots) {
        item.sprite.opacity.target = 0;
        item.sprite.offsetX.target = 50;
      }
      item.slot.step(dt);
      item.sprite.update(dt, now);
      place(item.sprite, HUD.right - item.width, top + item.slot.value * (TOAST.height + TOAST.gap));
      if (now - item.bornAt > life + 1) this.retire(i);
    }
  }

  repaint(scale: number): void {
    for (const item of this.items) item.width = this.paint(item.sprite, item.kind, item.parts, scale);
  }

  sprites(): TextSprite[] {
    return this.items.map((item) => item.sprite);
  }

  /** Visits each live alert sprite without allocating (frame loop). */
  forEachSprite(visit: (sprite: TextSprite) => void): void {
    for (let i = 0; i < this.items.length; i++) visit((this.items[i] as { sprite: TextSprite }).sprite);
  }

  private retire(index: number): void {
    const [item] = this.items.splice(index, 1);
    if (item) this.pool.push(item.sprite);
  }

  /** Paints one slip and returns its width. */
  private paint(sprite: TextSprite, kind: AlertKind, parts: [string, string], scale: number): number {
    const { height } = TOAST;
    const max = columnWidth(this.compact);
    const paid = kind === "gift" || kind === "crown" || kind === "perk";
    const [ink, letters] = TOAST_INKS[kind];
    const textX = 62;
    const room = max - textX - 16;
    const name = shrinkToFit(parts[0], slim, 37, 22, room);
    const line = shrinkToFit(parts[1], slim, 26, 19, room);
    const natural = Math.max(measureWith(name.font)(name.text), measureWith(line.font)(line.text));
    const width = Math.max(TOAST.minWidth, Math.min(max, Math.ceil(textX + natural + 20)));
    paintPanel(sprite, width, height, scale, (ctx) => {
      askew(ctx, width, height, parts[0].length % 2 ? 1.1 : -1.1);
      paper(ctx, 0, 0, width, height, paid ? goldLeaf(ctx, 0, 0, width, height) : ink, { seed: 70 + parts[0].length });
      TOAST_MARKS[kind](ctx, 32, height / 2 + 1, 34, letters);
      ctx.font = name.font;
      ctx.fillStyle = letters;
      ctx.fillText(name.text, textX, 42);
      ctx.font = line.font;
      ctx.fillText(line.text, textX, 71);
    });
    return width;
  }
}

/** A slip's paper and letters. What was paid for is gold. */
const TOAST_INKS: Record<AlertKind, readonly [string, string]> = {
  gift: [YELLOW, BLACK],
  crown: [YELLOW, BLACK],
  perk: [YELLOW, BLACK],
  follow: [BLUE, WHITE],
  share: [GREEN, BLACK],
  level: [ORANGE, BLACK],
  raffle: [GREEN, BLACK],
  back: [ORANGE, BLACK],
};

// ---- the "dono da live" ------------------------------------------------------------

/**
 * Where the "dono da live" badge sits (ADR-0039): left of the character,
 * under the kings card (it follows the card's bottom), above the moment
 * stage. A game board covers that spot, so the badge gives way to it.
 */
const BOSS = { gap: 10, height: 100 };

/** Gold on black: "DONO DA LIVE", the name, and how long the reign has left. */
export class BossBadge {
  readonly sprite: TextSprite;
  private name: string | null = null;
  /** When the reign ends, on the stage clock (seconds). */
  private endsAt = 0;
  private second = Number.NaN;
  private shownAt = 0;
  private now = 0;
  private below: number = HUD.sideTop;
  private readonly top = new Spring(HUD.sideTop, SPRINGS.snappy);

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  set(boss: { name: string; leftMs: number } | null, now: number, scale: number): void {
    if (!boss || boss.leftMs <= 0) {
      this.name = null;
      this.sprite.opacity.target = 0;
      return;
    }
    const wasHidden = this.name === null;
    const changed = boss.name !== this.name;
    this.now = now;
    this.name = boss.name;
    this.endsAt = now + boss.leftMs / 1000;
    this.second = Number.NaN;
    this.paint(now, scale);
    if (wasHidden) this.top.snap(this.topFor(this.below));
    if (wasHidden || changed) {
      // A new reign (or the crown changing hands) drops in.
      this.shownAt = now;
      this.sprite.opacity.snap(0);
      this.sprite.offsetY.snap(-22);
      this.sprite.offsetY.target = 0;
      this.sprite.pop(0.88);
    }
  }

  /** `below` is where the kings card ends; `away` (0 to 1) how far a game board has come in. */
  update(dt: number, now: number, below: number, away: number, scale: number): void {
    this.below = below;
    this.now = now;
    if (this.name) {
      if (now >= this.endsAt) {
        this.name = null;
        this.sprite.opacity.target = 0;
      } else {
        this.paint(now, scale);
        this.sprite.opacity.target = away > 0.05 ? 0 : 1;
        if (now - this.shownAt > 0.6) this.sprite.offsetY.target = Math.sin((now - this.shownAt) * 2.4) * 3;
      }
    }
    this.top.target = this.topFor(below);
    this.top.step(dt);
    place(this.sprite, LEFT, this.top.value);
    this.sprite.update(dt, now);
  }

  /** Where the badge ends, or `below` itself while nobody reigns. */
  bottom(below: number): number {
    return this.name ? this.topFor(below) + BOSS.height : below;
  }

  repaint(scale: number): void {
    this.second = Number.NaN;
    if (this.name) this.paint(this.now, scale);
  }

  private topFor(below: number): number {
    return below + BOSS.gap;
  }

  /** Repaints when the second on the countdown changes. */
  private paint(now: number, scale: number): void {
    const left = Math.max(0, Math.ceil(this.endsAt - now - 1e-6));
    if (left === this.second || !this.name) return;
    this.second = left;
    const name = this.name;
    const { height } = BOSS;
    const width = HUD.column;
    const ending = left <= 30;
    paintPanel(this.sprite, width, height, scale, (ctx) => {
      askew(ctx, width, height, 1);
      paper(ctx, 0, 0, width, height, BLACK, { seed: 81 });
      const leaf = goldLeaf(ctx, 0, 0, width, height);
      ctx.font = slim(25);
      ctx.fillStyle = leaf;
      ctx.fillText("DONO DA LIVE", 16, 33);
      // How long the reign has left, white on red in its last half minute.
      const clock = formatClock(left);
      const clockFont = fat(24);
      const clockW = measureWith(clockFont)(clock) + 18;
      ctx.fillStyle = ending ? RED : "#3A332C";
      ctx.fillRect(width - clockW - 10, 10, clockW, 32);
      ctx.font = clockFont;
      ctx.fillStyle = WHITE;
      ctx.fillText(clock, width - clockW - 1, 35);
      setLine(ctx, name.toUpperCase(), 16, 48, width - 32, 38, leaf);
    });
  }
}
