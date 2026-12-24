import { type Challenge, clip, type GoalKind, type GoalView, type LeaderBoard, type LeaderRow, type PerksCard, type SupportCard } from "@tik-live/shared";
import { Spring, SPRINGS } from "../anim/spring";
import type { Gl } from "../gl/gl";
import {
  BLACK,
  BLEED,
  BLUE,
  bubble,
  crown,
  CROWN_LABEL,
  crownTarget,
  diamond,
  fat,
  fit,
  formatClock,
  formatCount,
  goalFraction,
  goalLeft,
  goldLeaf,
  GREEN,
  heart,
  HUD,
  lineOrTwo,
  type Mark,
  MEDALS,
  meter,
  ORANGE,
  outlined,
  paintPanel,
  paper,
  PINK,
  RED,
  setLine,
  shrinkToFit,
  SKY,
  slim,
  splitFountain,
  stageY,
  star,
  WAY_COLORS,
  WAY_MARKS,
  WHITE,
  windowLabel,
  YELLOW,
  type Canvas2D,
} from "./kit";
import { measureWith, TextSprite } from "./sprites";

/**
 * The moment stage (ADR-0049): one card at a time right under the
 * character, where the eye goes after the face, and the busiest place on
 * the stage. The server's banners have it first: a challenge or raffle
 * (ADR-0040), then a call to people scrolling past (ADR-0037), then how to
 * support the show (ADR-0032), then the gift showcase (ADR-0041). When none
 * is up, the stage's own moments take turns there (a goal almost reached,
 * the top three when they change, a reminder of what takes the crown), and
 * otherwise up next rests there on its countdown ring (`hud.ts`). A game
 * board covers the spot, so it all gives way to the board.
 */

const CENTER_X = 540;
/** The stage's cards are as wide as the safe frame. */
const WIDE = HUD.right - HUD.margin;
/** Repaints of anything moving, at most this often. */
const FRAME_S = 1 / 30;

function dropIn(sprite: TextSprite): void {
  sprite.opacity.snap(0);
  sprite.opacity.target = 1;
  sprite.offsetY.snap(40);
  sprite.offsetY.target = 0;
}

/** Puts a stage card's body, `width` wide and `height` tall, centered in the stage. */
function placeOnStage(sprite: TextSprite, width: number, height: number): void {
  sprite.x = CENTER_X - width / 2 - BLEED;
  sprite.y = stageY(height) - BLEED;
}

/** A gentle bob once a card has landed. */
function bob(sprite: TextSprite, now: number, since: number, amount = 4): void {
  if (now - since > 0.6) sprite.offsetY.target = Math.sin((now - since) * 3.2) * amount;
}

// ---- the call to people scrolling past ----------------------------------------------

const HOOK = { label: "ACABOU DE CHEGAR?", tab: 52 };

/** Who wrote the message on the banner. */
export function messageTab(by: string): string {
  return `${clip(by, 20).toUpperCase()} DISSE`;
}

/** Splits a long call in two lines as even as its words allow. */
function balanced(text: string): string[] {
  const middle = text.length / 2;
  let cut = -1;
  for (let i = text.indexOf(" "); i >= 0; i = text.indexOf(" ", i + 1)) if (cut < 0 || Math.abs(i - middle) < Math.abs(cut - middle)) cut = i;
  return cut < 0 ? [text] : [text.slice(0, cut), text.slice(cut + 1)];
}

/**
 * A big, bright call to people scrolling past (ADR-0037), under a tab that
 * speaks to them ("ACABOU DE CHEGAR?"). Long calls wrap to two lines
 * instead of being cut. The host can put what a viewer wrote here too
 * (ADR-0059): then the tab says who.
 */
export class HookBanner {
  readonly sprite: TextSprite;
  private text: string | null = null;
  private label = HOOK.label;
  private shownAt = 0;

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  set(text: string | null, now: number, scale: number, by?: string): void {
    this.text = text;
    if (text) this.label = by ? messageTab(by) : HOOK.label;
    if (!text) {
      this.sprite.opacity.target = 0;
      return;
    }
    this.shownAt = now;
    this.paint(scale);
    dropIn(this.sprite);
    this.sprite.pop(0.9);
  }

  /** A call is up. */
  get active(): boolean {
    return this.text !== null;
  }

  /** `away` (0 to 1) is how far a game board has come in, or 1 while a challenge has the spot: the banner gives way to them. */
  update(dt: number, now: number, away: number): void {
    if (this.text) {
      this.sprite.opacity.target = away > 0.05 ? 0 : 1;
      bob(this.sprite, now, this.shownAt, 5);
    }
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.text) this.paint(scale);
  }

  private paint(scale: number): void {
    const text = (this.text as string).toUpperCase();
    const width = WIDE;
    const room = width - 56;
    // Slim type on the rainbow: one line filling the sheet, or two if it's long.
    const two = measureWith(slim(120))(text) * 0.72 > room;
    const lines = two ? balanced(text) : [text];
    const height = HUD.stageHeight;
    placeOnStage(this.sprite, width, height);
    paintPanel(this.sprite, width, height, scale, (ctx) => {
      paper(ctx, 0, 14, width, height - 14, splitFountain(ctx, 0, 14, width, height - 14), { seed: 91, torn: true });
      const top = HOOK.tab + 8;
      const bottom = height - 18;
      const gap = 9;
      const lineH = (bottom - top - gap * (lines.length - 1)) / lines.length;
      lines.forEach((line, i) => setLine(ctx, line, 28, top + i * (lineH + gap), room, lineH, BLACK));
      // The tab on top, speaking to whoever just arrived.
      const label = slim(40);
      const labelW = measureWith(label)(this.label) + 36;
      ctx.save();
      ctx.translate(26 + labelW / 2, HOOK.tab / 2);
      ctx.rotate(-0.022);
      paper(ctx, -labelW / 2, -HOOK.tab / 2, labelW, HOOK.tab, BLACK, { seed: 92, flat: true });
      ctx.font = label;
      ctx.fillStyle = WHITE;
      ctx.fillText(this.label, -labelW / 2 + 18, 17);
      ctx.restore();
    });
  }
}

// ---- how to support the show --------------------------------------------------------

const SUPPORT_H = 184;
/** The ways to help, two at a time: four at once would be too small to read on a phone. */
const SUPPORT_TURN_S = 5;

/**
 * How to support the show (ADR-0032), for the 20 seconds the server keeps
 * it up: the title, and the ways to help in two columns, gifts in gold.
 * In a game the support line by the goals says it instead.
 */
export class SupportBanner {
  readonly sprite: TextSprite;
  private card: SupportCard | null = null;
  private shownAt = 0;
  private page = 0;

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  /** The card is up. */
  get active(): boolean {
    return this.card !== null;
  }

  set(card: SupportCard | null, now: number, scale: number): void {
    this.card = card;
    if (!card) {
      this.sprite.opacity.target = 0;
      return;
    }
    this.shownAt = now;
    this.page = 0;
    this.paint(scale);
    dropIn(this.sprite);
  }

  /** `away` (0 to 1): a game board coming in, or 1 while something louder has the spot. */
  update(dt: number, now: number, away: number, scale: number): void {
    if (this.card) {
      const pages = Math.max(1, Math.ceil(Math.min(4, this.card.lines.length) / 2));
      const page = Math.floor((now - this.shownAt) / SUPPORT_TURN_S) % pages;
      if (page !== this.page) {
        this.page = page;
        this.paint(scale, true, now);
      }
      this.sprite.opacity.target = away > 0.05 ? 0 : 1;
      bob(this.sprite, now, this.shownAt);
    }
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.card) this.paint(scale);
  }

  private paint(scale: number, crossfade = false, now = 0): void {
    const support = this.card as SupportCard;
    const width = WIDE;
    const height = SUPPORT_H;
    const lines = support.lines.slice(0, 4).slice(this.page * 2, this.page * 2 + 2);
    placeOnStage(this.sprite, width, height);
    paintPanel(this.sprite, width, height, scale, (ctx) => {
      paper(ctx, 0, 0, width, height, WHITE, { seed: 101 });
      ctx.fillStyle = BLACK;
      ctx.fillRect(6, 6, width - 12, 54);
      setLine(ctx, support.title.toUpperCase(), 20, 15, width - 40, 36, WHITE, "slim");
      lines.forEach((line, i) => {
        const cy = 92 + i * 58;
        ctx.fillStyle = line.way === "gift" ? goldLeaf(ctx, 16, cy - 25, 62, 50) : WAY_COLORS[line.way];
        ctx.fillRect(16, cy - 25, 62, 50);
        WAY_MARKS[line.way](ctx, 47, cy, 34, line.way === "follow" ? WHITE : BLACK);
        const text = shrinkToFit(line.text, slim, 50, 36, width - 120);
        ctx.font = text.font;
        ctx.fillStyle = BLACK;
        ctx.fillText(text.text, 96, cy + text.size * 0.42);
      });
    }, crossfade, now);
  }
}

// ---- the gift showcase -------------------------------------------------------------

const SHOWCASE_H = 194;
/** Each tile pops in this long after the one before, over this long. */
const TILE_STAGGER_S = 0.12;
const TILE_IN_S = 0.3;

/** How far tile `i` has popped in, 0 to 1, `t` seconds after the showcase went up. */
export function tileReveal(t: number, i: number): number {
  return Math.max(0, Math.min(1, (t - i * TILE_STAGGER_S) / TILE_IN_S));
}

/**
 * What each gift does on the show (ADR-0041): the title on a gold tab, what
 * every gift gets on the right, and one tile per gift power with its price,
 * the biggest one crowned. The tiles pop in one by one, then the card bobs
 * while it's up. It gives way to anything louder.
 */
export class GiftShowcase {
  readonly sprite: TextSprite;
  private card: PerksCard | null = null;
  private shownAt = 0;
  private revealed = true;
  private paintedAt = 0;

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  /** The showcase is up. */
  get active(): boolean {
    return this.card !== null;
  }

  set(card: PerksCard | null, now: number, scale: number): void {
    this.card = card;
    if (!card) {
      this.sprite.opacity.target = 0;
      return;
    }
    this.shownAt = now;
    this.revealed = false;
    this.paint(scale, now);
    dropIn(this.sprite);
  }

  /** `away` (0 to 1): a game board coming in, or 1 while something louder has the spot. */
  update(dt: number, now: number, away: number, scale: number): void {
    if (this.card) {
      this.sprite.opacity.target = away > 0.05 ? 0 : 1;
      if (!this.revealed && now - this.paintedAt >= FRAME_S) this.paint(scale, now);
      bob(this.sprite, now, this.shownAt);
    }
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.card) this.paint(scale, this.paintedAt);
  }

  private paint(scale: number, now: number): void {
    const card = this.card as PerksCard;
    const width = WIDE;
    const height = SHOWCASE_H;
    const rows = card.rows.slice(0, 5);
    const t = now - this.shownAt;
    this.paintedAt = now;
    this.revealed = tileReveal(t, rows.length - 1) >= 1;
    placeOnStage(this.sprite, width, height);
    paintPanel(this.sprite, width, height, scale, (ctx) => {
      paper(ctx, 0, 0, width, height, BLACK, { seed: 111 });
      const title = shrinkToFit(card.title.toUpperCase(), slim, 42, 34, width * 0.5);
      ctx.font = title.font;
      ctx.fillStyle = YELLOW;
      ctx.fillText(title.text, 18, 50);
      const every = card.every ? shrinkToFit(card.every, slim, 38, 34, width - 36 - measureWith(title.font)(title.text) - 24) : null;
      // What every gift gets is on the support line too: here only if it fits whole.
      if (every && every.text === card.every) {
        ctx.font = every.font;
        ctx.textAlign = "right";
        ctx.fillStyle = WHITE;
        ctx.fillText(every.text, width - 18, 49);
        ctx.textAlign = "left";
      }
      // A shelf of price signs, cheapest first, each wider than the last: more money, more sign.
      const gap = 8;
      const weights = rows.map((_, i) => 1 + i * 0.13);
      const unit = (width - 24 - gap * (rows.length - 1)) / weights.reduce((sum, w) => sum + w, 0);
      let x = 12;
      rows.forEach((row, i) => {
        const w = (weights[i] as number) * unit;
        const p = tileReveal(t, i);
        const left = x;
        x += w + gap;
        if (p <= 0) return;
        const best = i === rows.length - 1 && rows.length > 1;
        const y = 64;
        const h = height - y - 10;
        ctx.save();
        ctx.translate(left + w / 2, y + h / 2);
        ctx.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p);
        ctx.translate(-w / 2, -h / 2);
        ctx.globalAlpha = p;
        ctx.fillStyle = best ? goldLeaf(ctx, 0, 0, w, h) : i === 0 ? WHITE : i === 1 ? YELLOW : ORANGE;
        ctx.fillRect(0, 0, w, h);
        const price = formatCount(row.diamonds);
        const f = shrinkToFit(price, fat, 42, 26, w - 44).font;
        ctx.font = f;
        ctx.fillStyle = BLACK;
        const pw = measureWith(f)(price);
        diamond(ctx, w / 2 - pw / 2 - 5, 27, 30, BLACK);
        ctx.fillText(price, w / 2 - pw / 2 + 18, 43);
        const label = lineOrTwo(row.text, slim, 38, 36, 34, 26, w - 12);
        ctx.font = label.font;
        ctx.textAlign = "center";
        const lineH = label.size * 1.04;
        const first = 84 - ((label.lines.length - 1) * lineH) / 2 + label.size * 0.36;
        label.lines.forEach((line, k) => ctx.fillText(line, w / 2, first + k * lineH));
        ctx.textAlign = "left";
        ctx.restore();
      });
    });
  }
}

// ---- challenges and the raffle -------------------------------------------------------

/**
 * A challenge for the room or a raffle (ADR-0040): a title with how to
 * take part, a bar that says what's left, and a countdown that turns hot
 * and beats every second at the end.
 */
const CHALLENGE_H = 182;
const CHALLENGE_INKS: Record<Challenge["kind"], string> = { likes: PINK, chat: SKY, raffle: GREEN };
const CHALLENGE_MARKS: Record<Challenge["kind"], Mark> = { likes: heart, chat: bubble, raffle: star };
/** The countdown's last seconds: hot, and a beat every second. */
const CHALLENGE_FINAL_S = 10;

/** How full a challenge's bar is, 0 to 1: full once it's won; a raffle has no bar. */
export function challengeFraction(challenge: Pick<Challenge, "kind" | "value" | "target" | "result">): number {
  if (challenge.kind === "raffle") return 0;
  if (challenge.result === "won") return 1;
  return challenge.target > 0 ? Math.max(0, Math.min(1, challenge.value / challenge.target)) : 0;
}

/** The banner's big line and its second line, for each state: running, won, lost. */
export function challengeHeadline(challenge: Pick<Challenge, "kind" | "title" | "value" | "target" | "result" | "winner">): { title: string; line: string } {
  const count = `${formatCount(challenge.value)} / ${formatCount(challenge.target)}`;
  if (challenge.kind === "raffle") {
    const entries = `${formatCount(challenge.value)} ${challenge.value === 1 ? "participante" : "participantes"}`;
    if (challenge.result === "won") return { title: `GANHOU: ${challenge.winner ?? "alguém"}`, line: entries };
    if (challenge.result === "lost") return { title: "NINGUÉM PARTICIPOU", line: challenge.title };
    return { title: challenge.title, line: entries };
  }
  if (challenge.result === "won") return { title: "CONSEGUIMOS!", line: count };
  if (challenge.result === "lost") return { title: "QUASE!", line: count };
  return { title: challenge.title, line: count };
}

/** What the bar says: the count, and while it runs, what's left ("640 / 1.000 · FALTAM 360"). */
export function challengeBarText(challenge: Pick<Challenge, "kind" | "title" | "value" | "target" | "result" | "winner">): string {
  const { line } = challengeHeadline(challenge);
  if (challenge.kind === "raffle" || challenge.result !== null || challenge.value >= challenge.target) return line;
  return `${line} · ${goalLeft(challenge)}`;
}

/** The challenge banner: a title, how to take part, a bar to the target (or the raffle's entries) and a countdown. */
export class ChallengeBanner {
  readonly sprite: TextSprite;
  readonly timer: TextSprite;
  private challenge: Challenge | null = null;
  private deadline = 0;
  private second = Number.NaN;
  private shownAt = 0;
  private readonly bar = new Spring(0, SPRINGS.gentle);
  private barPainted = -1;
  private barPaintedAt = 0;

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
    this.timer = new TextSprite(gl);
  }

  /** A challenge is up (everything else on the stage steps aside). */
  get active(): boolean {
    return this.challenge !== null;
  }

  set(challenge: Challenge | null, now: number, scale: number): void {
    const before = this.challenge;
    this.challenge = challenge;
    if (!challenge) {
      this.sprite.opacity.target = 0;
      this.timer.opacity.target = 0;
      return;
    }
    const fresh = !before || before.kind !== challenge.kind || before.title !== challenge.title || (before.result !== null && challenge.result === null);
    this.deadline = now + challenge.remainingMs / 1000;
    this.second = Number.NaN;
    this.bar.target = challengeFraction(challenge);
    if (fresh) {
      this.bar.snap(0);
      this.bar.target = challengeFraction(challenge);
      this.shownAt = now;
      dropIn(this.sprite);
      dropIn(this.timer);
      this.sprite.pop(0.92);
    } else if (challenge.result !== null && before?.result === null) {
      // It just ended: a hop for the result.
      this.shownAt = now;
      this.sprite.offsetY.snap(-18);
      this.sprite.offsetY.target = 0;
      this.sprite.pop(challenge.result === "won" ? 1.1 : 1.04);
    }
    this.paint(scale, now);
    this.paintTimer(now, scale);
  }

  /** `game` (0 to 1) is how far a game board has come in: the banner gives way to it. */
  update(dt: number, now: number, game: number, scale: number): void {
    const challenge = this.challenge;
    if (challenge) {
      const show = game > 0.05 ? 0 : 1;
      this.sprite.opacity.target = show;
      this.timer.opacity.target = challenge.result === null ? show : 0;
      if (now - this.shownAt > 0.6) {
        const wave = Math.sin((now - this.shownAt) * 3.2) * 4;
        this.sprite.offsetY.target = wave;
        this.timer.offsetY.target = wave;
      }
      this.bar.step(dt);
      const moved = Math.abs(this.bar.value - this.barPainted) > 0.004;
      if (moved && now - this.barPaintedAt >= FRAME_S) this.paint(scale, now);
      this.paintTimer(now, scale);
    }
    this.sprite.update(dt, now);
    this.timer.update(dt, now);
  }

  repaint(scale: number): void {
    if (!this.challenge) return;
    this.paint(scale, this.barPaintedAt);
    this.second = Number.NaN;
  }

  private paint(scale: number, now: number): void {
    const challenge = this.challenge as Challenge;
    const width = WIDE;
    const height = CHALLENGE_H;
    const { title, line } = challengeHeadline(challenge);
    const fraction = Math.max(0, Math.min(1, this.bar.value));
    this.barPainted = this.bar.value;
    this.barPaintedAt = now;
    const running = challenge.result === null;
    const won = challenge.result === "won";
    const raffle = challenge.kind === "raffle";
    // Room on the right of the title row for the countdown.
    const timerRoom = running ? 160 : 0;
    placeOnStage(this.sprite, width, height);
    paintPanel(this.sprite, width, height, scale, (ctx) => {
      const sheet = won ? splitFountain(ctx, 0, 0, width, height, [YELLOW, ORANGE, PINK]) : running ? CHALLENGE_INKS[challenge.kind] : "#8C857C";
      paper(ctx, 0, 0, width, height, sheet, { seed: 121, torn: won });
      (won ? crown : CHALLENGE_MARKS[challenge.kind])(ctx, 50, 52, 54, BLACK);
      setLine(ctx, title.toUpperCase(), 92, 24, width - 92 - 24 - timerRoom, 56, BLACK);
      const barX = 16;
      const barY = 100;
      const barW = width - 32;
      const barH = 66;
      if (raffle) {
        ctx.fillStyle = BLACK;
        ctx.fillRect(barX, barY, barW, barH);
        if (running && challenge.detail) {
          // The word to type, in white, then the entries on the right.
          const word = fit(challenge.detail.toUpperCase(), fat(48), barW * 0.6);
          ctx.font = fat(48);
          ctx.fillStyle = WHITE;
          ctx.fillText(word, barX + 18, barY + 51);
          ctx.font = slim(40);
          ctx.textAlign = "right";
          ctx.fillStyle = CHALLENGE_INKS.raffle;
          ctx.fillText(line, barX + barW - 18, barY + 50);
        } else {
          ctx.font = slim(44);
          ctx.textAlign = "center";
          ctx.fillStyle = WHITE;
          ctx.fillText(line, barX + barW / 2, barY + 51);
        }
      } else {
        ctx.fillStyle = BLACK;
        ctx.fillRect(barX, barY, barW, barH);
        ctx.fillStyle = won ? WHITE : YELLOW;
        ctx.fillRect(barX + 5, barY + 5, (barW - 10) * fraction, barH - 10);
        const said = running && challenge.detail ? `${challenge.detail} · ${goalLeft(challenge)}` : challengeBarText(challenge);
        const text = shrinkToFit(said.toUpperCase(), slim, 48, 34, barW - 40);
        ctx.font = text.font;
        ctx.textAlign = "center";
        outlined(ctx, text.text, barX + barW / 2, barY + barH / 2 + text.size * 0.4);
      }
      ctx.textAlign = "left";
    });
  }

  /** The countdown at the right end of the title row, repainted when its second changes. */
  private paintTimer(now: number, scale: number): void {
    const challenge = this.challenge;
    if (!challenge) return;
    const left = Math.max(0, Math.ceil(this.deadline - now - 1e-6));
    if (left === this.second) return;
    this.second = left;
    const final = left <= CHALLENGE_FINAL_S && challenge.result === null;
    if (final && left > 0) this.timer.pop(1.22);
    const text = final ? String(left) : formatClock(left);
    const f = fat(48);
    const width = Math.max(112, measureWith(f)(text) + 28);
    const height = 66;
    this.timer.x = CENTER_X + WIDE / 2 - 16 - width - BLEED;
    this.timer.y = stageY(CHALLENGE_H) + 52 - height / 2 - BLEED;
    paintPanel(this.timer, width, height, scale, (ctx: Canvas2D) => {
      paper(ctx, 0, 0, width, height, final ? RED : BLACK, { seed: 122, flat: true, lift: 3 });
      ctx.font = f;
      ctx.textAlign = "center";
      ctx.fillStyle = WHITE;
      ctx.fillText(text, width / 2, height / 2 + 18);
    });
  }
}

// ---- the stage's own moments -----------------------------------------------------------

/** What the stage brings up on its own: a goal almost reached, or a ranking's top three. */
export type MomentKind = "near-likes" | "near-gifts" | "rank-gifts" | "rank-likes";

/** How long a moment stays up. */
const MOMENT_S = 6;
/** A moment doesn't come back sooner than this after it was last up. */
const MOMENT_COOLDOWN_S: Record<MomentKind, number> = { "near-likes": 30, "near-gifts": 30, "rank-gifts": 12, "rank-likes": 40 };
/** Which moment goes first when several wait: lower first. */
const MOMENT_RANK: Record<MomentKind, number> = { "near-likes": 0, "near-gifts": 0, "rank-gifts": 1, "rank-likes": 2 };
/** A moment waiting longer than this (the stage was busy) is old news. */
const MOMENT_STALE_S = 20;
/** With the stage free and quiet this long, a ranking comes back as a reminder. */
const MOMENT_REMIND_S = 45;

/**
 * Decides what the stage's own moments show, one at a time, in the order
 * they came up: each stays `MOMENT_S`, waits out its cooldown before it can
 * come back, and is dropped if the stage stayed busy too long. When the
 * stage has been free and quiet for a while, the rankings take turns coming
 * back as a reminder. No allocation per frame once warmed up.
 */
export class MomentQueue {
  private readonly queue: Array<{ kind: MomentKind; at: number }> = [];
  private current: MomentKind | null = null;
  private endsAt = 0;
  private readonly lastAt: Record<MomentKind, number> = { "near-likes": -Infinity, "near-gifts": -Infinity, "rank-gifts": -Infinity, "rank-likes": -Infinity };
  private idleSince = 0;
  private remind: "rank-gifts" | "rank-likes" = "rank-gifts";

  /** Asks for a moment (ignored while it's up, waiting, or cooling down). */
  push(kind: MomentKind, now: number): void {
    if (this.current === kind || now - this.lastAt[kind] < MOMENT_COOLDOWN_S[kind]) return;
    for (let i = 0; i < this.queue.length; i++) if ((this.queue[i] as { kind: MomentKind }).kind === kind) return;
    this.queue.push({ kind, at: now });
  }

  /** What's up now. `free`: nothing else has the stage; `has(kind)`: there's something to show for it. */
  tick(now: number, free: boolean, has: (kind: MomentKind) => boolean): MomentKind | null {
    if (this.current && (!free || now >= this.endsAt || !has(this.current))) {
      this.current = null;
      this.idleSince = now;
    }
    if (!free) {
      this.idleSince = now;
      return null;
    }
    if (this.current) return this.current;
    // Old news goes; of the rest, a goal almost reached goes first, then in the order they came.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const item = this.queue[i] as { kind: MomentKind; at: number };
      if (now - item.at > MOMENT_STALE_S || !has(item.kind)) this.queue.splice(i, 1);
    }
    if (this.queue.length) {
      let pick = 0;
      for (let i = 0; i < this.queue.length; i++) if (MOMENT_RANK[(this.queue[i] as { kind: MomentKind }).kind] < MOMENT_RANK[(this.queue[pick] as { kind: MomentKind }).kind]) pick = i;
      const [next] = this.queue.splice(pick, 1);
      this.start((next as { kind: MomentKind }).kind, now);
      return this.current;
    }
    if (now - this.idleSince >= MOMENT_REMIND_S) {
      const first = this.remind;
      const other = first === "rank-gifts" ? "rank-likes" : "rank-gifts";
      const kind = has(first) ? first : has(other) ? other : null;
      this.remind = kind === "rank-gifts" ? "rank-likes" : "rank-gifts";
      if (kind) this.start(kind, now);
      else this.idleSince = now;
    }
    return this.current;
  }

  private start(kind: MomentKind, now: number): void {
    this.current = kind;
    this.endsAt = now + MOMENT_S;
    this.lastAt[kind] = now;
  }
}

/** Where the stage's moments read their numbers. */
export interface MomentSource {
  rows(board: LeaderBoard): readonly LeaderRow[];
  windowMin(board: LeaderBoard): number;
  goal(kind: GoalKind): GoalView | undefined;
  near(kind: GoalKind): boolean;
}

/** "FALTAM 37 CURTIDAS PRA BATER A META!", "FALTA 1 DIAMANTE PRA BATER A META!". */
export function nearLine(goal: Pick<GoalView, "kind" | "value" | "target">): string {
  const left = Math.max(0, goal.target - goal.value);
  const unit = goal.kind === "likes" ? (left === 1 ? "CURTIDA" : "CURTIDAS") : left === 1 ? "DIAMANTE" : "DIAMANTES";
  return `${goalLeft(goal)} ${unit} PRA BATER A META!`;
}

const MOMENT_H = 184;
/** While a goal's moment is up, the light along its bar repaints this often. */
const NEAR_FRAME_S = 1 / 15;
const RANK_LOOK: Record<LeaderBoard, { title: string; mark: Mark }> = {
  gifts: { title: "TOP DOADORES", mark: diamond },
  likes: { title: "TOP CURTIDAS", mark: heart },
};

/**
 * The stage's own moments, on one card: "QUASE LÁ!" with what's left and
 * the bar when a goal is close, or a ranking's top three side by side when
 * it changes (or now and then as a reminder), with what takes the crown or
 * how to climb. Names at the center, where people look: being seen there
 * is the reason to tap and to gift.
 */
export class MomentStage {
  readonly sprite: TextSprite;
  readonly queue = new MomentQueue();
  private showing: MomentKind | null = null;
  private shownAt = 0;
  private dirty = false;
  private paintedAt = 0;
  private readonly has = (kind: MomentKind): boolean => {
    switch (kind) {
      case "near-likes":
        return this.source.near("likes");
      case "near-gifts":
        return this.source.near("gifts");
      case "rank-gifts":
        return this.source.rows("gifts").length > 0;
      default:
        return this.source.rows("likes").length > 0;
    }
  };

  constructor(
    gl: Gl,
    private readonly source: MomentSource,
  ) {
    this.sprite = new TextSprite(gl);
  }

  /** One of the stage's moments is up. */
  get active(): boolean {
    return this.showing !== null;
  }

  /** A goal or a ranking changed: repaint if its moment is up. */
  touch(): void {
    this.dirty = true;
  }

  /** `free`: nothing louder has the stage (no banner, no game, no final countdown). */
  update(dt: number, now: number, free: boolean, scale: number): void {
    const kind = this.queue.tick(now, free, this.has);
    if (kind !== this.showing) {
      const was = this.showing;
      this.showing = kind;
      if (kind) {
        this.shownAt = now;
        this.paint(kind, scale, was !== null, now);
        if (was === null) dropIn(this.sprite);
        this.sprite.pop(was === null ? 0.92 : 1.05);
      } else this.sprite.opacity.target = 0;
    } else if (kind && ((this.dirty && now - this.paintedAt >= 0.25) || (this.near(kind) && now - this.paintedAt >= NEAR_FRAME_S))) this.paint(kind, scale, false, now);
    if (kind) bob(this.sprite, now, this.shownAt);
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.showing) this.paint(this.showing, scale, false, this.paintedAt);
  }

  /** A goal's moment: the light runs along its bar while it's up. */
  private near(kind: MomentKind): boolean {
    return kind === "near-likes" || kind === "near-gifts";
  }

  private paint(kind: MomentKind, scale: number, crossfade: boolean, now: number): void {
    this.dirty = false;
    this.paintedAt = now;
    if (kind === "near-likes" || kind === "near-gifts") this.paintNear(kind === "near-likes" ? "likes" : "gifts", scale, crossfade, now);
    else this.paintRank(kind === "rank-gifts" ? "gifts" : "likes", scale, crossfade, now);
  }

  /** A goal almost reached: what's left filling the sheet, over the meter. */
  private paintNear(kind: GoalKind, scale: number, crossfade: boolean, now: number): void {
    const goal = this.source.goal(kind);
    if (!goal) return;
    const width = WIDE;
    const height = MOMENT_H;
    placeOnStage(this.sprite, width, height);
    paintPanel(
      this.sprite,
      width,
      height,
      scale,
      (ctx) => {
        paper(ctx, 0, 0, width, height, kind === "likes" ? PINK : goldLeaf(ctx, 0, 0, width, height), { seed: 131, flat: true });
        (kind === "likes" ? heart : diamond)(ctx, 50, 54, 58, BLACK);
        setLine(ctx, nearLine(goal), 94, 24, width - 94 - 20, 58, BLACK, "slim");
        ctx.fillStyle = BLACK;
        ctx.fillRect(14, 104, width - 28, 64);
        // The lamp about to light blinks.
        const lamps = 28;
        const blink = (now - this.shownAt) % 0.7 < 0.35 ? 1.6 / lamps : 0;
        meter(ctx, 22, 112, width - 44, 48, Math.min(1, goalFraction(goal) + blink), kind === "likes" ? PINK : "#FFC52E", lamps, WHITE);
      },
      crossfade,
      now,
    );
  }

  /** A ranking's top three side by side, with what takes the paredão (gifts) or how to climb (likes). */
  private paintRank(board: LeaderBoard, scale: number, crossfade: boolean, now: number): void {
    const rows = this.source.rows(board).slice(0, 3);
    const look = RANK_LOOK[board];
    const gold = board === "gifts";
    const width = WIDE;
    const height = MOMENT_H;
    placeOnStage(this.sprite, width, height);
    paintPanel(
      this.sprite,
      width,
      height,
      scale,
      (ctx) => {
        paper(ctx, 0, 0, width, height, BLACK, { seed: 141 });
        const headY = 49;
        const title = `${look.title}, ${windowLabel(this.source.windowMin(board))}`;
        ctx.font = slim(40);
        ctx.fillStyle = gold ? goldLeaf(ctx, 18, 10, 400, 34) : PINK;
        ctx.fillText(title, 18, headY);
        const titleW = measureWith(slim(40))(title);
        // The call on the right: what takes the paredão, or how to climb.
        const call = gold && rows[0] ? `${CROWN_LABEL}: ${crownTarget(rows[0].value)}` : "Toque na tela pra subir!";
        const shown = shrinkToFit(call, slim, 40, 34, width - 36 - titleW - 60);
        ctx.font = shown.font;
        ctx.textAlign = "right";
        ctx.fillStyle = WHITE;
        ctx.fillText(shown.text, width - 18, headY);
        ctx.textAlign = "left";
        if (gold && rows[0]) diamond(ctx, width - 18 - measureWith(shown.font)(shown.text) - 20, headY - 15, 30, "#FFC52E");
        // First place gets the most room.
        const gap = 8;
        const share = rows.length === 1 ? [1] : rows.length === 2 ? [0.56, 0.44] : [0.4, 0.31, 0.29];
        const room = width - 24 - gap * (rows.length - 1);
        let x = 12;
        rows.forEach((row, i) => {
          const w = room * (share[i] as number);
          const y = 66;
          const h = height - y - 12;
          ctx.fillStyle = i === 0 ? (gold ? goldLeaf(ctx, x, y, w, h) : PINK) : (MEDALS[1] as string);
          if (i === 2) ctx.fillStyle = MEDALS[2];
          ctx.fillRect(x, y, w, h);
          ctx.font = fat(i === 0 ? 66 : 56);
          ctx.fillStyle = BLACK;
          ctx.fillText(String(i + 1), x + 12, y + h / 2 + (i === 0 ? 25 : 21));
          const textX = x + 66;
          const name = shrinkToFit(row.name, slim, i === 0 ? 50 : 44, 32, w - 66 - 10);
          ctx.font = name.font;
          ctx.fillText(name.text, textX, y + 48);
          look.mark(ctx, textX + 13, y + h - 25, 27, BLACK);
          ctx.font = fat(34);
          ctx.fillText(formatCount(row.value), textX + 34, y + h - 13);
          x += w + gap;
        });
      },
      crossfade,
      now,
    );
  }
}
