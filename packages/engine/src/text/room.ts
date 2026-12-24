import { type GoalKind, type GoalView, ROOM_EVENT_INFO, ROOM_MARKS, type RoomView } from "@tik-live/shared";
import { Spring, SPRINGS } from "../anim/spring";
import type { Gl } from "../gl/gl";
import {
  BLACK,
  BLEED,
  columnWidth,
  diamond,
  fat,
  formatClock,
  formatCount,
  goalFraction,
  goalLeft,
  goalNear,
  goldLeaf,
  heart,
  HUD,
  type Mark,
  paintPanel,
  paper,
  PINK,
  place,
  RED,
  setLine,
  shrinkToFit,
  slim,
  splitFountain,
  stageY,
  WHITE,
  YELLOW,
  type Canvas2D,
} from "./kit";
import { drawEvent, EVENT_INKS } from "./room-art";
import { measureWith, TextSprite } from "./sprites";

/**
 * What the room is unlocking (ADR-0058), in three places. The card right of
 * the character, always up: the event's picture and name, and the two bars
 * that open it. The banner on the moment stage while there's something to
 * type: the event's word, or the vote for the next. And the poster over the
 * middle of the stage when the room gets there.
 */

const BAR: Record<GoalKind, { color: string; mark: Mark }> = {
  likes: { color: PINK, mark: heart },
  gifts: { color: "#FFC52E", mark: diamond },
};
/** The card never grows past this at rest: the support line and a name card still fit under it. */
const CARD = { rest: 218, game: 110, head: 72, row: 69 };
/** In a game the two bars take turns this long. */
const TURN_S = 6;
const FRAME_S = 1 / 20;
const STEP = 0.02;
const BLINK_S = 0.7;

/** "3 MIN", "45 S": how long something opens the event for. */
export function lasting(ms: number): string {
  return ms >= 60_000 && ms % 60_000 === 0 ? `${ms / 60_000} MIN` : `${Math.round(ms / 1000)} S`;
}

/** "ANA, BIA, CAIO E +12". */
export function thanksLine(room: Pick<RoomView, "thanks" | "others">): string {
  const names = room.thanks.join(", ").toUpperCase();
  return room.others > 0 ? `${names} E +${room.others}` : names;
}

/** What likes open while the bar fills. Kept with the server's TASTE_MS by a test there. */
export const TASTE_LABEL = "45 S";

/** A bar with its marks: small cuts where something happens on the way. */
function bar(ctx: Canvas2D, x: number, y: number, w: number, h: number, fraction: number, color: string, marks: boolean): void {
  ctx.fillStyle = "#3A332D";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, fraction)), h);
  if (!marks) return;
  for (const mark of ROOM_MARKS) {
    ctx.fillStyle = fraction >= mark ? WHITE : BLACK;
    ctx.fillRect(x + w * mark - 3, y - 4, 6, h + 8);
    if (fraction < mark) {
      ctx.fillStyle = WHITE;
      ctx.fillRect(x + w * mark - 1.5, y - 4, 3, h + 8);
    }
  }
}

/** One line at the biggest size that fits from x to x + w. Returns its width. */
function line(ctx: Canvas2D, text: string, x: number, base: number, w: number, size: number, ink: string, right = false): number {
  const shown = shrinkToFit(text, slim, size, 28, w);
  ctx.font = shown.font;
  ctx.fillStyle = ink;
  const width = measureWith(shown.font)(shown.text);
  ctx.fillText(shown.text, right ? x + w - width : x, base);
  return width;
}

export class RoomCard {
  readonly sprite: TextSprite;
  private room: RoomView | null = null;
  private goals: GoalView[] = [];
  private until = 0;
  private readonly fill: Record<GoalKind, Spring> = { likes: new Spring(0, SPRINGS.gentle), gifts: new Spring(0, SPRINGS.gentle) };
  private readonly painted: Record<GoalKind, number> = { likes: -1, gifts: -1 };
  private paintedAt = 0;
  private second = -1;
  private blink = false;
  private compact = false;
  private turn = 0;

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  get view(): RoomView | null {
    return this.room;
  }

  goal(kind: GoalKind): GoalView | undefined {
    for (let i = 0; i < this.goals.length; i++) if ((this.goals[i] as GoalView).kind === kind) return this.goals[i];
    return undefined;
  }

  /** The bar is nearly there (80% and up). Runs every frame: no closures. */
  near(kind: GoalKind): boolean {
    const goal = this.room?.phase === "fill" && !this.room.waiting ? this.goal(kind) : undefined;
    return goal !== undefined && goalNear(goal);
  }

  setGoals(goals: readonly GoalView[], now: number, scale: number): void {
    for (const goal of goals) {
      const before = this.goal(goal.kind);
      const spring = this.fill[goal.kind];
      const fraction = goalFraction(goal);
      if (!before || goal.level !== before.level || Math.abs(fraction - spring.value) < STEP) spring.snap(fraction);
      else spring.target = fraction;
    }
    this.goals = goals.slice(0, 2);
    this.refresh(now, scale);
  }

  set(room: RoomView | null, now: number, scale: number): void {
    const before = this.room;
    this.room = room;
    this.until = room ? now + room.leftMs / 1000 : 0;
    this.refresh(now, scale);
    if (room && before && (room.phase !== before.phase || room.event !== before.event)) this.sprite.pop(1.12);
  }

  private get up(): boolean {
    return this.room !== null && this.goals.length > 0;
  }

  private refresh(now: number, scale: number): void {
    if (!this.up) {
      this.sprite.opacity.target = 0;
      return;
    }
    this.paint(now, scale);
    if (this.sprite.opacity.target === 0) {
      this.sprite.opacity.target = 1;
      this.sprite.offsetX.snap(60);
      this.sprite.offsetX.target = 0;
    }
  }

  update(dt: number, now: number, compact: boolean, scale: number): void {
    const { room } = this;
    let dirty = false;
    let crossfade = false;
    const turn = compact && this.goals.length > 1 ? (this.near("gifts") ? 1 : this.near("likes") ? 0 : Math.floor(now / TURN_S) % 2) : 0;
    if (compact !== this.compact || turn !== this.turn) {
      this.compact = compact;
      this.turn = turn;
      dirty = crossfade = true;
    }
    for (let i = 0; i < this.goals.length; i++) {
      const kind = (this.goals[i] as GoalView).kind;
      this.fill[kind].step(dt);
      if (Math.abs(this.fill[kind].value - this.painted[kind]) > 0.003 && now - this.paintedAt >= FRAME_S) dirty = true;
    }
    if (room && room.phase !== "fill" && Math.ceil(this.until - now) !== this.second) dirty = true;
    const blink = (this.near("gifts") || this.near("likes")) && now % BLINK_S < BLINK_S / 2;
    if (blink !== this.blink) {
      this.blink = blink;
      dirty = true;
    }
    if (dirty && this.up) this.paint(now, scale, crossfade);
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.up) this.paint(this.paintedAt, scale);
  }

  /** Where the card ends (stage px), or just above where it would start when there's none. */
  bottom(): number {
    return this.up ? HUD.sideTop + (this.compact ? CARD.game : CARD.rest) : HUD.sideTop - HUD.gap;
  }

  private paint(now: number, scale: number, crossfade = false): void {
    const room = this.room as RoomView;
    const width = columnWidth(this.compact);
    const height = this.compact ? CARD.game : CARD.rest;
    this.paintedAt = now;
    this.second = Math.ceil(this.until - now);
    for (const goal of this.goals) this.painted[goal.kind] = this.fill[goal.kind].value;
    place(this.sprite, HUD.right - width, HUD.sideTop);
    paintPanel(
      this.sprite,
      width,
      height,
      scale,
      (ctx) => {
        paper(ctx, 0, 0, width, height, BLACK, { seed: 51, flat: true });
        if (room.phase === "vote") this.vote(ctx, room, width, height, now);
        else if (this.compact) this.small(ctx, room, width, height, now);
        else this.full(ctx, room, width, now);
      },
      crossfade,
      now,
    );
  }

  /** The event's picture and name on its own sheet. */
  private head(ctx: Canvas2D, room: RoomView, width: number): void {
    paper(ctx, 5, 5, width - 10, CARD.head - 8, EVENT_INKS[room.event], { seed: 53, flat: true, lift: 0 });
    drawEvent(ctx, room.event, 38, CARD.head / 2 + 1, 56);
    const name = ROOM_EVENT_INFO[room.event].name.toUpperCase();
    const face = shrinkToFit(name, slim, 46, 30, width - 86);
    ctx.font = face.font;
    ctx.fillStyle = BLACK;
    ctx.fillText(face.text, 70, CARD.head / 2 + face.size * 0.4);
  }

  private full(ctx: Canvas2D, room: RoomView, width: number, now: number): void {
    this.head(ctx, room, width);
    if (room.phase === "fill" && !room.waiting) {
      // Diamonds first: they open the real thing.
      ([["gifts", lasting(room.lastsMs)], ["likes", TASTE_LABEL]] as const).forEach(([kind, prize], i) => this.row(ctx, kind, prize, CARD.head + 1 + i * CARD.row, width));
      return;
    }
    if (room.phase !== "on") {
      const [top, under] = room.phase === "land" ? ["LIBERADO!", "É AGORA"] : ["LIBERADO!", "LOGO DEPOIS DO JOGO"];
      setLine(ctx, top as string, 16, 90, width - 32, 58, YELLOW);
      setLine(ctx, under as string, 16, 166, width - 32, 34, WHITE, "slim");
      return;
    }
    const left = Math.max(0, this.until - now);
    ctx.font = fat(62);
    ctx.fillStyle = left <= 10 ? RED : YELLOW;
    ctx.fillText(formatClock(left), 14, 138);
    // What likes do meanwhile.
    const likes = this.goal("likes");
    if (likes) {
      heart(ctx, 196, 108, 34, PINK);
      line(ctx, "+30 S", 218, 122, width - 218 - 12, 38, WHITE);
      bar(ctx, 180, 132, width - 180 - 14, 12, this.fill.likes.value, PINK, false);
    }
    this.words(ctx, room, 12, 158, width - 24, 46);
  }

  /** What's typed so far, or what the event does when there's nothing to type. */
  private words(ctx: Canvas2D, room: RoomView, x: number, y: number, w: number, h: number): void {
    const { words } = ROOM_EVENT_INFO[room.event];
    if (!words.length) return setLine(ctx, "A GALERA LIBEROU", x, y + 6, w, h - 12, WHITE, "slim");
    if (words.length === 1) {
      const count = formatCount(room.counts[0] ?? 0);
      const countW = line(ctx, count, x, y + h - 4, w, 46, YELLOW, true);
      line(ctx, words[0] as string, x, y + h - 4, w - countW - 16, 46, WHITE);
      return;
    }
    const cell = w / words.length;
    words.forEach((word, i) => {
      const text = words.length === 2 ? `${word === "CULPADA" ? "CULP." : "INOC."} ${formatCount(room.counts[i] ?? 0)}` : `${word}`;
      line(ctx, text, x + cell * i, y + h - 6, cell - 10, 36, i % 2 ? YELLOW : WHITE);
    });
  }

  /** "◆ FALTAM 30", what that opens, and the bar with its marks. */
  private row(ctx: Canvas2D, kind: GoalKind, prize: string, top: number, width: number): void {
    const goal = this.goal(kind);
    if (!goal) return;
    const look = BAR[kind];
    const near = goalNear(goal);
    look.mark(ctx, 29, top + 25, 32, look.color);
    const prizeW = line(ctx, prize, 14, top + 38, width - 28, 38, look.color, true);
    line(ctx, goalLeft(goal), 52, top + 38, width - 52 - 14 - prizeW - 12, 38, near && this.blink ? look.color : WHITE);
    bar(ctx, 14, top + 47, width - 28, 14, this.fill[kind].value, look.color, kind === "gifts");
  }

  private small(ctx: Canvas2D, room: RoomView, width: number, height: number, now: number): void {
    paper(ctx, 5, 5, 98, height - 10, EVENT_INKS[room.event], { seed: 53, flat: true, lift: 0 });
    drawEvent(ctx, room.event, 54, height / 2, 86);
    const x = 114;
    const w = width - x - 12;
    const info = ROOM_EVENT_INFO[room.event];
    const name = info.name.toUpperCase();
    if (room.phase === "on") {
      const clock = formatClock(Math.max(0, this.until - now));
      line(ctx, name, x, 47, w, 42, WHITE);
      const clockW = line(ctx, clock, x, 96, w, 48, YELLOW, true);
      line(ctx, info.words.length ? info.words.join(" ") : "NO AR", x, 95, w - clockW - 12, 40, WHITE);
      return;
    }
    line(ctx, name, x, 45, w, 42, WHITE);
    if (room.phase !== "fill" || room.waiting) {
      line(ctx, room.waiting ? "JÁ VEM!" : "LIBERADO!", x, 95, w, 42, YELLOW);
      return;
    }
    const kind = (this.goals[this.turn] ?? this.goals[0])?.kind as GoalKind;
    const goal = this.goal(kind) as GoalView;
    const look = BAR[kind];
    look.mark(ctx, x + 15, 70, 28, look.color);
    const left = formatCount(Math.max(0, goal.target - goal.value));
    line(ctx, `${goal.target - goal.value === 1 ? "FALTA" : "FALTAM"} ${left}`, x + 38, 82, w - 38, 34, goalNear(goal) && this.blink ? look.color : WHITE);
    bar(ctx, x, 89, w, 11, this.fill[kind].value, look.color, kind === "gifts");
  }

  /** The two that chat is choosing between, and how it's going. */
  private vote(ctx: Canvas2D, room: RoomView, width: number, height: number, now: number): void {
    const head = this.compact ? 0 : 58;
    if (head) {
      const clock = formatClock(Math.max(0, this.until - now));
      const clockW = line(ctx, clock, 14, 46, width - 28, 42, YELLOW, true);
      line(ctx, "QUAL VEM AGORA?", 14, 46, width - 28 - clockW - 12, 42, WHITE);
    }
    const total = Math.max(1, room.options.reduce((sum, option) => sum + option.votes, 0));
    const h = (height - head - 8) / 2;
    room.options.forEach((option, i) => {
      const y = head + 4 + i * h;
      const ink = EVENT_INKS[option.event];
      ctx.fillStyle = "#3A332D";
      ctx.fillRect(8, y, width - 16, h - 5);
      ctx.fillStyle = ink;
      ctx.fillRect(8, y, (width - 16) * Math.max(0.24, option.votes / total), h - 5);
      drawEvent(ctx, option.event, 8 + h / 2 + 2, y + h / 2 - 2, h * 0.86);
      const base = y + h / 2 + 13;
      const votes = shrinkToFit(formatCount(option.votes), slim, 42, 30, 80);
      const word = shrinkToFit(ROOM_EVENT_INFO[option.event].vote, slim, 42, 30, width - h - 110);
      ctx.lineJoin = "round";
      for (const [text, font, x] of [[word.text, word.font, h + 18], [votes.text, votes.font, width - 18 - measureWith(votes.font)(votes.text)]] as const) {
        ctx.font = font;
        ctx.lineWidth = 9;
        ctx.strokeStyle = BLACK;
        ctx.strokeText(text, x, base);
        ctx.fillStyle = WHITE;
        ctx.fillText(text, x, base);
      }
    });
  }
}

// ---- the moment stage -----------------------------------------------------------------

const WIDE = HUD.right - HUD.margin;
const BANNER_H = HUD.stageHeight;

/** "VEM AÍ" with what it is and what's left: a goal's turn on the moment stage. Never a number without its why. */
export function paintComing(ctx: Canvas2D, room: RoomView, gifts: GoalView | undefined, likes: GoalView | undefined, near: GoalKind | null, blink: boolean): void {
  const info = ROOM_EVENT_INFO[room.event];
  paper(ctx, 0, 0, WIDE, BANNER_H, EVENT_INKS[room.event], { seed: 131, flat: true });
  drawEvent(ctx, room.event, 96, BANNER_H / 2, 164);
  const x = 190;
  const w = WIDE - x - 18;
  setLine(ctx, near ? `QUASE! ${info.name.toUpperCase()}` : `VEM AÍ: ${info.name.toUpperCase()}`, x, 14, w, 54, BLACK, "slim");
  line(ctx, info.about, x, 112, w, 42, BLACK);
  ctx.fillStyle = BLACK;
  ctx.fillRect(x - 6, 124, w + 12, 50);
  const kinds: GoalKind[] = near ? [near] : gifts && likes ? ["gifts", "likes"] : gifts ? ["gifts"] : ["likes"];
  const cell = w / kinds.length;
  kinds.forEach((kind, i) => {
    const goal = kind === "gifts" ? gifts : likes;
    if (!goal) return;
    const look = BAR[kind];
    const left = goalLeft(goal);
    look.mark(ctx, x + cell * i + 18, 149, 32, look.color);
    const what = kind === "gifts" ? `${left} PRA ABRIR` : `${left} PRA PALINHA`;
    line(ctx, what, x + cell * i + 42, 163, cell - 50, 38, blink && near ? look.color : WHITE);
  });
}

/** While the event is on, or chat is choosing the next: what to type, big, under the character. */
export class RoomBanner {
  readonly sprite: TextSprite;
  private room: RoomView | null = null;
  private shown = "";
  private paintedAt = -1;
  private key = "";

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  set(room: RoomView | null): void {
    this.room = room;
  }

  /** There's something for chat to type. */
  get active(): boolean {
    const { room } = this;
    return room !== null && (room.phase === "vote" || (room.phase === "on" && ROOM_EVENT_INFO[room.event].words.length > 0));
  }

  update(dt: number, now: number, free: boolean, scale: number): void {
    const { room } = this;
    if (room && this.active && free) {
      const show = `${room.phase}/${room.phase === "vote" ? room.options.map((option) => option.event).join() : room.event}`;
      const key = `${show}/${room.counts.join()}`;
      const entering = show !== this.shown || this.sprite.opacity.target === 0;
      if (entering || (key !== this.key && now - this.paintedAt > 0.2)) {
        const grew = key !== this.key;
        this.shown = show;
        this.key = key;
        this.paintedAt = now;
        this.paint(room, scale);
        if (entering) {
          this.sprite.opacity.target = 1;
          this.sprite.offsetY.snap(40);
          this.sprite.offsetY.target = 0;
        } else if (grew) this.sprite.pop(1.03);
      }
    } else this.sprite.opacity.target = 0;
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.room && this.active) this.paint(this.room, scale);
  }

  private paint(room: RoomView, scale: number): void {
    this.sprite.x = 540 - WIDE / 2 - BLEED;
    this.sprite.y = stageY(BANNER_H) - BLEED;
    paintPanel(this.sprite, WIDE, BANNER_H, scale, (ctx) => (room.phase === "vote" ? this.paintVote(ctx, room) : this.paintWords(ctx, room)));
  }

  private paintWords(ctx: Canvas2D, room: RoomView): void {
    const info = ROOM_EVENT_INFO[room.event];
    paper(ctx, 0, 0, WIDE, BANNER_H, EVENT_INKS[room.event], { seed: 132, torn: true });
    drawEvent(ctx, room.event, 92, BANNER_H / 2, 146);
    const x = 184;
    const w = WIDE - x - 24;
    line(ctx, (info.act ?? info.about).toUpperCase(), x, 52, w, 42, BLACK);
    const cell = w / info.words.length;
    info.words.forEach((word, i) => {
      ctx.fillStyle = BLACK;
      ctx.fillRect(x + cell * i, 68, cell - 10, 98);
      setLine(ctx, word, x + cell * i + 16, 84, cell - 42, 66, i % 2 ? WHITE : YELLOW);
    });
  }

  private paintVote(ctx: Canvas2D, room: RoomView): void {
    paper(ctx, 0, 0, WIDE, BANNER_H, BLACK, { seed: 133, flat: true });
    const w = (WIDE - 24) / 2;
    room.options.forEach((option, i) => {
      const info = ROOM_EVENT_INFO[option.event];
      const x = 8 + i * (w + 8);
      ctx.fillStyle = EVENT_INKS[option.event];
      ctx.fillRect(x, 8, w, 124);
      drawEvent(ctx, option.event, x + 62, 70, 106);
      line(ctx, "DIGITA", x + 126, 46, w - 136, 36, BLACK);
      setLine(ctx, info.vote, x + 126, 60, w - 142, 58, BLACK);
    });
    line(ctx, VOTE_LINE, 20, 171, WIDE - 40, 36, WHITE);
  }
}

/** Free, and honest about what weighs more (ADR-0057). */
export const VOTE_LINE = "Votar é de graça. Voto de quem deu presente vale 2, 99+ vale 3, rei 5";

// ---- the poster -------------------------------------------------------------------------

const POSTER = { width: 984, height: 500, rest: 690, robot: 560 };
/** Up at least this long, and never waiting longer than this for a gift's sticker to leave the middle. */
const POSTER_S = 5;
const POSTER_WAIT_S = 6;

/**
 * The room got there: the stage stops for a poster with the event, what it
 * is and who took it there. A big gift's own sticker goes first.
 */
export class RoomPoster {
  readonly sprite: TextSprite;
  private room: RoomView | null = null;
  private landed = "";
  private due = -1;
  private shownAt = -1;

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  set(room: RoomView | null, now: number, fresh: boolean): void {
    if (!room) {
      this.landed = "";
      this.due = this.shownAt = -1;
      return;
    }
    if (room.phase !== "land") {
      this.landed = "";
      return;
    }
    const key = `${room.event}/${room.taste}`;
    if (this.landed === key) return;
    this.landed = key;
    if (!fresh) return;
    this.room = room;
    this.due = now;
    this.shownAt = -1;
  }

  /** It has the middle of the stage. */
  get active(): boolean {
    return this.shownAt >= 0;
  }

  /** `busy`: a gift's sticker is still in the middle. Returns true on the frame it lands. */
  update(dt: number, now: number, busy: boolean, robot: boolean, scale: number): boolean {
    let hit = false;
    if (this.due >= 0 && (!busy || now - this.due > POSTER_WAIT_S)) {
      this.due = -1;
      this.shownAt = now;
      this.sprite.x = 540 - POSTER.width / 2 - BLEED;
      this.sprite.y = (robot ? POSTER.robot : POSTER.rest) - BLEED;
      this.paint(scale);
      this.sprite.opacity.snap(1);
      this.sprite.opacity.target = 1;
      this.sprite.pop(2);
      hit = true;
    }
    if (this.shownAt >= 0 && now - this.shownAt > POSTER_S) this.shownAt = -1;
    if (this.shownAt < 0) this.sprite.opacity.target = 0;
    this.sprite.update(dt, now);
    return hit;
  }

  repaint(scale: number): void {
    if (this.active) this.paint(scale);
  }

  private paint(scale: number): void {
    const room = this.room as RoomView;
    const info = ROOM_EVENT_INFO[room.event];
    const { width, height } = POSTER;
    paintPanel(this.sprite, width, height, scale, (ctx) => {
      ctx.translate(width / 2, height / 2);
      ctx.rotate(-0.012);
      ctx.translate(-width / 2, -height / 2);
      paper(ctx, 0, 0, width, height, splitFountain(ctx, 0, 0, width, height, [YELLOW, EVENT_INKS[room.event]]), { seed: 151, torn: true });
      ctx.fillStyle = BLACK;
      ctx.fillRect(16, 18, width - 32, 72);
      setLine(ctx, room.taste ? "CURTIDAS LIBERARAM UMA PALINHA!" : "A GALERA LIBEROU!", 36, 32, width - 72, 44, YELLOW, "slim");
      drawEvent(ctx, room.event, 158, 226, 236);
      const x = 292;
      const w = width - x - 34;
      setLine(ctx, info.name.toUpperCase(), x, 116, w, 122, BLACK);
      line(ctx, info.about, x, 296, w, 48, BLACK);
      ctx.fillStyle = BLACK;
      ctx.fillRect(16, 352, 262, 126);
      setLine(ctx, lasting(room.lastsMs), 34, 376, 226, 78, YELLOW);
      ctx.fillStyle = room.taste ? PINK : goldLeaf(ctx, x, 352, w, 126);
      ctx.fillRect(x - 6, 352, width - x - 10, 126);
      line(ctx, "VALEU!", x + 12, 396, 300, 40, BLACK);
      const names = thanksLine(room);
      if (names) setLine(ctx, names, x + 12, 410, width - x - 52, 50, BLACK, "slim");
    });
  }
}
