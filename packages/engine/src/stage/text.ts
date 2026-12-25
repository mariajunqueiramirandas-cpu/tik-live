import type { GiftPowers, LeaderBoard, LeaderRow, RoomView } from "@tik-live/shared";
import { Alerts, Chrome, giftCameIn, LeaderCard, LikersCard, SupportTicker, toastSlots, UpNext, type NextPlacement } from "../text/hud";
import { HUD } from "../text/kit";
import { ChallengeBanner, GiftShowcase, HookBanner, MomentStage, SupportBanner } from "../text/spotlight";
import { LegendPlaque, PowerCard, poweredTitle } from "../text/powers";
import { RoomBanner, RoomCard, RoomPoster } from "../text/room";
import { Caption } from "../text/sprites";
import type { Frame, Layer, StageContext } from "./layer";

/** Name cards end just above the moment stage. */
const ALERTS_FLOOR = HUD.stageTop - 8;

/** The names in a ranking's top three, in order, as one comparable string. */
function podiumKey(rows: readonly LeaderRow[]): string {
  return rows
    .slice(0, 3)
    .map((row) => row.name)
    .join("\n");
}

/**
 * The HUD (ADR-0049), always on top. Calm edges: the title and the AI
 * badge, the kings left of the character, what the room is
 * unlocking, the support line and the name cards right of it. A busy center: the
 * moment stage under the character, where a challenge, a call to
 * passers-by, how to support the show, the gift showcase, a goal almost
 * reached or a ranking's top three take turns, and up next rests when
 * nothing else is up; then the caption. During a game the side cards fold,
 * up next moves atop the left column, and the stage gives way to the board.
 * Beside TikTok's comments, always, the top five likers (ADR-0068).
 */
export class TextLayer implements Layer {
  readonly caption: Caption;
  readonly alerts: Alerts;
  readonly chrome: Chrome;
  readonly upNext: UpNext;
  readonly card: LeaderCard;
  /** The top five likers, right of TikTok's comments (ADR-0068). */
  readonly likers: LikersCard;
  /** What the room is unlocking (ADR-0058): the card, what to type, and the poster when it gets there. */
  readonly room: RoomCard;
  readonly roomBanner: RoomBanner;
  readonly poster: RoomPoster;
  readonly hook: HookBanner;
  readonly challenge: ChallengeBanner;
  readonly ticker: SupportTicker;
  readonly showcase: GiftShowcase;
  readonly support: SupportBanner;
  readonly moments: MomentStage;
  readonly powers: PowerCard;
  readonly plaque: LegendPlaque;

  /** The poster just hit the wall. */
  onPoster: (() => void) | null = null;

  constructor(private readonly ctx: StageContext) {
    this.caption = new Caption(ctx.gl);
    this.alerts = new Alerts(ctx.gl);
    this.chrome = new Chrome(ctx.gl);
    this.upNext = new UpNext(ctx.gl);
    this.card = new LeaderCard(ctx.gl);
    this.likers = new LikersCard(ctx.gl);
    this.room = new RoomCard(ctx.gl);
    this.roomBanner = new RoomBanner(ctx.gl);
    this.poster = new RoomPoster(ctx.gl);
    this.hook = new HookBanner(ctx.gl);
    this.challenge = new ChallengeBanner(ctx.gl);
    this.ticker = new SupportTicker(ctx.gl);
    this.showcase = new GiftShowcase(ctx.gl);
    this.support = new SupportBanner(ctx.gl);
    this.powers = new PowerCard(ctx.gl);
    this.plaque = new LegendPlaque(ctx.gl);
    const { card, room } = this;
    this.moments = new MomentStage(ctx.gl, {
      rows: (board) => card.rows(board),
      windowMin: (board) => card.windowMin(board),
      room: () => room.view,
      goal: (kind) => room.goal(kind),
      near: (kind) => room.near(kind),
    });
  }

  /** The host's color: the paper behind the word it is saying. */
  setGlow(color: string): void {
    this.caption.setGlow(color);
  }

  /** What the room is unlocking changed. `fresh` is off for a stage that just connected. */
  setRoom(room: RoomView | null, now: number, scale: number, fresh: boolean): void {
    const before = this.room.view;
    this.room.set(room, now, scale);
    this.roomBanner.set(room);
    this.poster.set(room, now, fresh);
    if (room?.phase === "fill" && room.event !== before?.event) this.moments.queue.push("goal", now);
    this.moments.touch();
  }

  /** What gifts are changing (ADR-0054): who did what, the show's name, the plaque. */
  setPowers(powers: GiftPowers | null, now: number, scale: number): void {
    this.powers.set(powers, now, scale);
    this.plaque.set(powers?.legends ?? [], now, scale);
    this.chrome.takeTitle(poweredTitle(powers), this.plaque.active, scale);
  }

  /** A ranking changed: the kings card, the top likers by the comments, and the top three on the stage when it matters. */
  leaders(board: LeaderBoard, rows: readonly LeaderRow[], windowMin: number, now: number, scale: number): void {
    const before = this.card.rows(board);
    const moved = podiumKey(before) !== podiumKey(rows);
    const gift = board === "gifts" && giftCameIn(before, rows);
    this.card.set(board, rows, windowMin, now, scale);
    if (board === "likes") this.likers.set(rows, windowMin, now, scale);
    if (board === "gifts" && (gift || moved) && rows.length) this.moments.queue.push("rank-gifts", now);
    // A new first place among the likers (not the first one ever).
    if (board === "likes" && before.length && (before[0]?.name ?? "") !== (rows[0]?.name ?? "")) this.moments.queue.push("rank-likes", now);
    this.moments.touch();
  }

  update(dt: number, f: Frame): void {
    // Past halfway into a game, the side cards fold to fit above the board.
    const compact = f.game > 0.5;
    this.caption.update(dt, f.t, f.scale, f.game);
    this.chrome.update(dt, f.t);
    // The now-playing chip (the effects layer's) sits right of the badge.
    f.nowPlayingX = this.chrome.badgeRight + 12;
    f.nowPlayingY = HUD.chipsTop;

    if (this.poster.update(dt, f.t, f.cover > 0.2, compact, f.scale)) this.onPoster?.();

    // The stage: a challenge or a call has it first; up next's last seconds go ahead of the support card and the showcase.
    const loud = this.challenge.active || this.hook.active;
    const urgent = this.upNext.urgent && !compact;
    this.hook.update(dt, f.t, this.challenge.active ? 1 : f.game);
    this.challenge.update(dt, f.t, f.game, f.scale);
    this.support.update(dt, f.t, loud || urgent ? 1 : f.game, f.scale);
    this.showcase.update(dt, f.t, loud || urgent || this.support.active ? 1 : f.game, f.scale);
    const busy = loud || this.support.active || this.showcase.active;
    // Something to type has the stage before the stage's own moments.
    this.roomBanner.update(dt, f.t, !compact && !busy && !this.poster.active, f.scale);
    const banner = busy || this.roomBanner.active || this.poster.active;
    // A goal close to done asks for the stage now and then while it's close.
    if (this.room.near("gifts") || this.room.near("likes")) this.moments.queue.push("goal", f.t);
    this.moments.update(dt, f.t, !compact && !banner && !urgent, f.scale);
    let placement: NextPlacement = "stage";
    if (compact) placement = this.upNext.soon && !this.card.asking ? "column" : "hidden";
    else if ((banner && !urgent) || loud || this.moments.active) placement = "hidden";
    this.upNext.update(dt, f.t, placement, f.scale);

    // The edges.
    this.card.update(dt, f.t, this.upNext.columnHeight, compact, f.scale);
    this.likers.update(dt, f.t);
    this.room.update(dt, f.t, compact, f.scale);
    // In a game the name cards share the support line's spot, and go first.
    const nameCard = compact && this.alerts.showing;
    this.ticker.update(dt, f.t, this.room.bottom(), compact, nameCard, f.scale);
    const top = (compact ? this.room.bottom() : this.ticker.bottom(this.room.bottom())) + HUD.gap;
    this.alerts.update(dt, f.t, top, toastSlots(top, compact ? HUD.boardTop : ALERTS_FLOOR), compact, f.scale);
    this.powers.update(dt, f.t, this.card.bottom(this.upNext.columnHeight), f.game, f.scale);
    this.plaque.update(dt, f.t, f.scale);
  }

  draw(f: Frame): void {
    const { ctx } = this;
    ctx.drawSprite(this.likers.sprite);
    ctx.drawSprite(this.chrome.title);
    ctx.drawSprite(this.card.sprite);
    ctx.drawSprite(this.room.sprite);
    ctx.drawSprite(this.ticker.sprite);
    ctx.drawSprite(this.upNext.card);
    ctx.drawSprite(this.upNext.ring);
    ctx.drawSprite(this.moments.sprite);
    ctx.drawSprite(this.roomBanner.sprite);
    ctx.drawSprite(this.showcase.sprite);
    ctx.drawSprite(this.support.sprite);
    ctx.drawSprite(this.hook.sprite);
    ctx.drawSprite(this.challenge.sprite);
    ctx.drawSprite(this.challenge.timer);
    ctx.drawSprite(this.powers.sprite);
    ctx.drawSprite(this.poster.sprite);
    ctx.drawSprite(this.plaque.sprite);
    // The disclosure badge is a legal requirement: it's drawn last but one and never hidden.
    ctx.drawSprite(this.chrome.badge);
    this.alerts.forEachSprite(ctx.drawSprite);
    // The caption waits while a big gift has the middle of the stage.
    if (f.cover < 0.5 && (!this.poster.active || f.game > 0.5)) ctx.drawSprite(this.caption.sprite);
  }

  repaint(scale: number): void {
    this.caption.invalidate();
    this.alerts.repaint(scale);
    this.chrome.repaint(scale);
    this.upNext.repaint(scale);
    this.card.repaint(scale);
    this.likers.repaint(scale);
    this.room.repaint(scale);
    this.roomBanner.repaint(scale);
    this.poster.repaint(scale);
    this.hook.repaint(scale);
    this.powers.repaint(scale);
    this.plaque.repaint(scale);
    this.challenge.repaint(scale);
    this.ticker.repaint(scale);
    this.showcase.repaint(scale);
    this.support.repaint(scale);
    this.moments.repaint(scale);
  }
}
