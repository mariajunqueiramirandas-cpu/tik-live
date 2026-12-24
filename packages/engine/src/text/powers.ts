import type { GiftPowers, Paint } from "@tik-live/shared";
import { Spring, SPRINGS } from "../anim/spring";
import type { Gl } from "../gl/gl";
import { BLACK, BLEED, formatClock, goldLeaf, HUD, ORANGE, paintPanel, paper, PINK, place, setLine, shrinkToFit, SKY, slim, WHITE, YELLOW } from "./kit";
import { measureWith, TextSprite, truncate } from "./sprites";

/** The wall's colors a gift can buy (ADR-0054): as bright as the paredão's own vermilion, so the host still pops off them. */
export const PAINT_INKS: Record<Paint, string> = {
  azul: "#1E56E0",
  roxo: "#7A2CD8",
  verde: "#109E52",
  rosa: "#E23A8E",
  amarelo: "#E0A60A",
  preto: "#3A3A42",
};

export interface PowerRow {
  /** What was changed, in a word: "AZUL", "ROBÔ", "NOVELA". */
  tag: string;
  ink: string;
  letters: string;
  by: string;
  /** When it ends, on the stage clock (seconds). */
  until: number;
}

/** The changes with a giver's name to show, in a fixed order. */
export function powerRows(powers: GiftPowers | null, now: number): PowerRow[] {
  if (!powers) return [];
  const rows: PowerRow[] = [];
  const add = (held: { by: string; leftMs: number } | undefined, tag: string, ink: string, letters = BLACK) => {
    if (held) rows.push({ tag: tag.toUpperCase(), ink, letters, by: held.by, until: now + held.leftMs / 1000 });
  };
  add(powers.fan, "ídolo", YELLOW);
  add(powers.nick, "nome", WHITE);
  add(powers.mood, powers.mood?.kind ?? "", PINK);
  add(powers.voice, powers.voice?.kind ?? "", SKY);
  add(powers.outfit, powers.outfit?.kind ?? "", ORANGE);
  add(powers.paint, powers.paint?.kind ?? "", powers.paint ? PAINT_INKS[powers.paint.kind] : YELLOW, WHITE);
  return rows;
}

const ROW = { height: 42, gap: 4, pad: 7 };
const HINT = { line: 38, height: 82 };
/** When there isn't room for every change (or every word), they take turns. */
const PAGE_S = 4;
const HINT_PAGE_S = 2;

/** How many lines fit between the cards above and the moment stage. */
export function rowsThatFit(room: number): number {
  return Math.max(1, Math.floor((room - ROW.pad * 2 + ROW.gap) / (ROW.height + ROW.gap)));
}

/** The words split into lines no wider than `width`: one is up at a time. */
export function hintPages(words: readonly string[], width: number, measure: (text: string) => number): string[] {
  const pages: string[] = [];
  for (const word of words) {
    const longer = pages.length ? `${pages.at(-1)} · ${word}` : word;
    if (pages.length && measure(longer) <= width) pages[pages.length - 1] = longer;
    else pages.push(word);
  }
  return pages;
}

/**
 * Who changed what (ADR-0054): one line per change, left of the host under
 * the king's sheet, each with what it is, who gave it and how long it has
 * left. Right after a gift, the words its giver can type to change it.
 */
export class PowerCard {
  readonly sprite: TextSprite;
  private rows: PowerRow[] = [];
  private hint: { by: string; words: string[]; until: number } | null = null;
  private second = Number.NaN;
  private height = 0;
  /** Down to where it may reach: the moment stage. */
  private room = HUD.stageTop - HUD.sideTop;
  private readonly top = new Spring(HUD.sideTop, SPRINGS.snappy);

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  set(powers: GiftPowers | null, now: number, scale: number): void {
    const hidden = this.rows.length === 0;
    this.rows = powerRows(powers, now);
    this.hint = powers?.hint ? { by: powers.hint.by, words: powers.hint.words, until: now + powers.hint.leftMs / 1000 } : null;
    if (!this.rows.length) {
      this.sprite.opacity.target = 0;
      return;
    }
    this.second = Number.NaN;
    this.paint(now, scale);
    if (hidden) {
      this.top.snap(this.top.target);
      this.sprite.opacity.snap(0);
      this.sprite.offsetX.snap(-40);
      this.sprite.offsetX.target = 0;
    }
    this.sprite.pop(1.05);
  }

  /** `below` is where the cards above it end; `away` (0 to 1) how far a game board has come in. */
  update(dt: number, now: number, below: number, away: number, scale: number): void {
    const room = HUD.stageTop - 4 - (below + HUD.gap);
    if (room !== this.room) {
      this.room = room;
      this.second = Number.NaN;
    }
    if (this.rows.length) {
      this.paint(now, scale);
      this.sprite.opacity.target = away > 0.05 ? 0 : 1;
    }
    this.top.target = below + HUD.gap;
    this.top.step(dt);
    place(this.sprite, HUD.margin, this.top.value);
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    this.second = Number.NaN;
    if (this.rows.length) this.paint(this.paintedAt, scale);
  }

  private paintedAt = 0;

  private paint(now: number, scale: number): void {
    const second = Math.floor(now);
    if (second === this.second) return;
    this.second = second;
    this.paintedAt = now;
    if (this.hint && this.hint.until <= now) this.hint = null;
    const alive = this.rows.filter((row) => row.until > now);
    if (!alive.length) {
      this.rows = [];
      this.sprite.opacity.target = 0;
      return;
    }
    this.rows = alive;
    const { hint } = this;
    const width = HUD.column;
    const inner = width - ROW.pad * 2 - 16;
    const words = hint ? hintPages(hint.words.map((word) => word.toUpperCase()), inner, measureWith(slim(34))) : [];
    const hintH = words.length ? HINT.height : 0;
    // While its giver can still change it, the words matter more than the list.
    const fit = hint && this.room < ROW.pad * 2 + ROW.height + 6 + hintH ? 0 : rowsThatFit(this.room - (hintH ? hintH + 6 : 0));
    const pages = fit ? Math.ceil(alive.length / fit) : 1;
    const page = Math.floor(now / PAGE_S) % pages;
    const rows = alive.slice(page * fit, (page + 1) * fit);
    // The same height on every page, so the card doesn't jump.
    const lines = Math.min(fit, alive.length);
    const listH = lines ? lines * (ROW.height + ROW.gap) - ROW.gap : 0;
    this.height = ROW.pad * 2 + listH + (listH && hintH ? 6 : 0) + hintH;
    const { height } = this;
    paintPanel(this.sprite, width, height, scale, (ctx) => {
      paper(ctx, 0, 0, width, height, BLACK, { seed: 121 });
      rows.forEach((row, i) => {
        const y = ROW.pad + i * (ROW.height + ROW.gap);
        const tag = slim(28);
        const tagW = Math.min(124, measureWith(tag)(row.tag) + 18);
        ctx.fillStyle = row.ink;
        ctx.fillRect(ROW.pad, y, tagW, ROW.height);
        setLine(ctx, row.tag, ROW.pad + 8, y + 10, tagW - 16, 23, row.letters, "slim");
        const clock = formatClock(row.until - now);
        ctx.font = slim(30);
        ctx.fillStyle = row.until - now <= 15 ? ORANGE : "#B9AFA3";
        const clockW = measureWith(slim(30))(clock);
        ctx.fillText(clock, width - ROW.pad - 4 - clockW, y + 32);
        const name = shrinkToFit(row.by, slim, 34, 26, width - ROW.pad * 2 - tagW - clockW - 22);
        ctx.font = name.font;
        ctx.fillStyle = WHITE;
        ctx.fillText(name.text, ROW.pad + tagW + 9, y + 33);
      });
      if (!hint || !words.length) return;
      const y = height - ROW.pad - HINT.height;
      ctx.fillStyle = YELLOW;
      ctx.fillRect(ROW.pad, y, width - ROW.pad * 2, HINT.height);
      ctx.fillStyle = BLACK;
      const who = shrinkToFit(`${truncate(hint.by, 12)}, digita:`, slim, 34, 26, inner);
      ctx.font = who.font;
      ctx.fillText(who.text, ROW.pad + 8, y + 34);
      ctx.font = slim(34);
      ctx.fillText(words[Math.floor(now / HINT_PAGE_S) % words.length] as string, ROW.pad + 8, y + 34 + HINT.line);
    });
  }
}

const PLAQUE = { width: 300, height: 72 };
/** Each name has the plaque this long before the next one. */
const PLAQUE_TURN_S = 6;

/** The gold plaque with the stream's legends, across from the title until the stream ends (ADR-0054). */
export class LegendPlaque {
  readonly sprite: TextSprite;
  private names: readonly string[] = [];
  private shown = "";

  constructor(gl: Gl) {
    this.sprite = new TextSprite(gl);
  }

  get active(): boolean {
    return this.names.length > 0;
  }

  set(names: readonly string[], now: number, scale: number): void {
    const fresh = names[0] !== undefined && names[0] !== this.names[0];
    this.names = names;
    this.sprite.opacity.target = names.length ? 1 : 0;
    if (!names.length) return;
    this.paint(fresh ? (names[0] as string) : this.turn(now), scale, now);
    if (fresh) this.sprite.pop(1.4);
  }

  update(dt: number, now: number, scale: number): void {
    if (this.names.length > 1) {
      const name = this.turn(now);
      if (name !== this.shown) this.paint(name, scale, now, true);
    }
    this.sprite.update(dt, now);
  }

  repaint(scale: number): void {
    if (this.shown) this.paint(this.shown, scale, 0);
  }

  private turn(now: number): string {
    return this.names[Math.floor(now / PLAQUE_TURN_S) % this.names.length] as string;
  }

  private paint(name: string, scale: number, now: number, crossfade = false): void {
    this.shown = name;
    const { width, height } = PLAQUE;
    place(this.sprite, HUD.right - width, HUD.titleTop - 10);
    paintPanel(
      this.sprite,
      width,
      height,
      scale,
      (ctx) => {
        paper(ctx, 0, 0, width, height, goldLeaf(ctx, 0, 0, width, height), { seed: 141, flat: true });
        // Screwed to the wall, unlike everything pasted on it.
        ctx.fillStyle = BLACK;
        for (const [x, y] of [[13, 13], [width - 13, 13], [13, height - 13], [width - 13, height - 13]] as const) {
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.font = slim(24);
        ctx.textAlign = "center";
        ctx.fillText("LENDA DA LIVE", width / 2, 27);
        ctx.textAlign = "left";
        setLine(ctx, name.toUpperCase(), 30, 34, width - 60, 28, BLACK);
      },
      crossfade,
      now,
    );
  }
}

/** Where the plaque starts: a title ends before it. */
export const PLAQUE_LEFT = HUD.right - PLAQUE.width - BLEED;

/** What the title says while gifts have it: a party goes over a takeover. */
export function poweredTitle(powers: GiftPowers | null): string | null {
  if (powers?.party) return powers.party.room ? "BAILE DA GALERA" : `BAILE DE ${powers.party.by.toUpperCase()}`;
  return powers?.title ? `LIVE DE ${powers.title.by.toUpperCase()}` : null;
}
