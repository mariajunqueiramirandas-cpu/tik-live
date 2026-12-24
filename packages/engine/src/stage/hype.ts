import { Spring, SPRINGS } from "../anim/spring";
import { BLACK, fat, ORANGE, paper, PINK, setLine, SKY, splitFountain, YELLOW } from "../text/kit";
import { measureWith, TextSprite } from "../text/sprites";
import { STAGE_WIDTH } from "./atmosphere";
import type { Frame, StageContext } from "./layer";
import { GOLD_LIGHT, type Tier } from "./stickers";

/** How long each part of hype mode lasts (seconds; 0 = not at all), and how much of it there is. */
export interface HypeLevel {
  /** The LED rings run and change color, and the moving lights go wild. */
  lights: number;
  /** "Deal with it" sunglasses dropping onto the host's face. */
  glasses: number;
  /** Shouts pasted onto the wall ("MITOU!", "+1000 DE AURA"). */
  stamps: number;
  /** Hitmarkers popping around the host. */
  hits: number;
  /** The whole wall in gold leaf. Only money does that. */
  gold: number;
}

/**
 * Hype by gift tier (giftTier in stickers.ts). Every step brings something
 * the one below doesn't have, so what a dearer gift gets is plain to see: a
 * rose lands and the lights answer; a shiny one puts the sunglasses on; a
 * holographic one gets the wall shouting; gold and up turn the wall to gold.
 */
const HYPE: readonly HypeLevel[] = [
  { lights: 2, glasses: 0, stamps: 0, hits: 0, gold: 0 },
  { lights: 5, glasses: 4.5, stamps: 1, hits: 3, gold: 0 },
  { lights: 9, glasses: 8, stamps: 3, hits: 8, gold: 0 },
  { lights: 16, glasses: 14, stamps: 4, hits: 12, gold: 45 },
  { lights: 30, glasses: 28, stamps: 4, hits: 16, gold: 120 },
];

const STAMP_SLOTS = 4;
/** A combo keeps the party going: this much longer per gift in a row, up to the cap. */
const COMBO_SECONDS = 0.6;
const COMBO_CAP_SECONDS = 6;

/** Hype mode for a gift of this tier, made bigger by a combo of gifts in a row (ADR-0046). */
export function hypeFor(tier: Tier, combo = 1): HypeLevel {
  const base = HYPE[tier] as HypeLevel;
  const extra = Math.min(COMBO_CAP_SECONDS, Math.max(0, combo - 1) * COMBO_SECONDS);
  return {
    lights: base.lights + extra,
    // Three roses in a row earn the sunglasses, five a shout.
    glasses: base.glasses > 0 ? base.glasses + extra : combo >= 3 ? 2 + extra : 0,
    stamps: Math.min(STAMP_SLOTS, base.stamps + (combo >= 5 ? 1 : 0)),
    hits: base.hits + Math.min(8, Math.max(0, combo - 1)),
    gold: base.gold,
  };
}

/** Brazilian internet hype, plus the MLG classics. Small gifts draw from the first ones. */
export const STAMPS = [
  "MITOU!",
  "BRABO!",
  "WOW",
  "LENDA!",
  "+1000 DE AURA",
  "QUE ISSO?!",
  "INSANO",
  "DEAL WITH IT",
  "ABSURDO!",
  "LENDÁRIO",
  "OH BABY A TRIPLE",
  "360 NO SCOPE",
  "MLG",
  "SURREAL",
] as const;
const SMALL_STAMPS = 5;

/** Where stamps land: on the wall around the host, clear of its face, the moment stage and the caption. */
const SPOTS: ReadonlyArray<readonly [number, number]> = [
  [215, 560],
  [865, 600],
  [300, 1240],
  [800, 1230],
];
/** During a game: beside and above the smaller character, never on the board. */
const GAME_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [230, 380],
  [850, 390],
];
/** Stamps keep this far inside the stage's edges once they've landed. */
const STAMP_MARGIN = 24;

/** "Deal with it" sunglasses, in pixels: X is black, W the shine. */
const GLASSES = [
  "XXXXXXXXXXXXXXXXXXXXXX",
  "..XXWWXXXX..XXWWXXXX..",
  "..XWWXXXXX..XWWXXXXX..",
  "...XXXXXX....XXXXXX...",
  "....XXXX......XXXX....",
] as const;
const GLASSES_PIXEL = 16;
const GLASSES_WIDTH = (GLASSES[0] as string).length * GLASSES_PIXEL;
const GLASSES_HEIGHT = GLASSES.length * GLASSES_PIXEL;
/** How long the sunglasses take to slide down onto the face. */
const GLASSES_DROP_S = 0.6;

/** A color around the color wheel (0..1), written into `out`. */
export function hueRgb(h: number, out: [number, number, number]): [number, number, number] {
  const f = h - Math.floor(h);
  for (let i = 0; i < 3; i++) {
    const k = (f + (3 - i) / 3) % 1;
    out[i] = Math.max(0, Math.min(1, Math.abs(k * 6 - 3) - 1));
  }
  return out;
}

/**
 * Hype mode (ADR-0046, ADR-0052): what a gift sets off around its sticker.
 * The paredão's own LEDs run in every color, pixel "deal with it"
 * sunglasses slide down onto the host's face and shouts get pasted on the
 * wall. A bigger gift (or a combo) makes it longer and louder. Part of the
 * effects layer: it updates and draws when that layer does, and allocates
 * nothing per frame.
 */
export class Hype {
  private readonly lights = new Spring(0, SPRINGS.snappy);
  private lightsUntil = -1;
  private readonly leaf = new Spring(0, SPRINGS.gentle);
  private goldUntil = -1;
  private readonly tint: [number, number, number] = [0, 0, 0];

  private readonly glasses: TextSprite;
  private glassesAt = -1;
  private glassesUntil = -1;

  private readonly stamps: TextSprite[] = [];
  private readonly stampAt = new Float64Array(STAMP_SLOTS).fill(-1);
  private readonly stampUntil = new Float64Array(STAMP_SLOTS);
  private readonly stampX = new Float32Array(STAMP_SLOTS);
  private readonly stampY = new Float32Array(STAMP_SLOTS);
  private readonly stampW = new Float32Array(STAMP_SLOTS);
  private readonly stampH = new Float32Array(STAMP_SLOTS);
  private readonly stampSize = new Float32Array(STAMP_SLOTS);
  private readonly stampTilt = new Float32Array(STAMP_SLOTS);
  private readonly stampInk = new Uint8Array(STAMP_SLOTS);
  private readonly stampShown = new Uint8Array(STAMP_SLOTS);
  private readonly stampText: string[] = [];
  private nextSlot = 0;
  private nextSpot = 0;
  /** Cursors through the small gifts' words and the whole list: one gift never says the same thing twice. */
  private smallPhrase: number;
  private bigPhrase: number;
  private game = 0;
  private scale = 1;

  constructor(
    private readonly ctx: StageContext,
    private readonly random: () => number,
  ) {
    this.glasses = new TextSprite(ctx.gl);
    for (let i = 0; i < STAMP_SLOTS; i++) {
      this.stamps.push(new TextSprite(ctx.gl));
      this.stampText.push("");
    }
    this.smallPhrase = Math.floor(random() * SMALL_STAMPS);
    this.bigPhrase = Math.floor(random() * STAMPS.length);
    this.paintGlasses(1);
  }

  /** Sets hype mode off (or keeps it going longer): `big` stamps draw from the whole list, not just the small gifts' words. */
  trigger(level: HypeLevel, big: boolean, now: number): void {
    this.lightsUntil = Math.max(this.lightsUntil, now + level.lights);
    if (level.gold > 0) this.goldUntil = Math.max(this.goldUntil, now + level.gold);
    if (level.glasses > 0) {
      // Already on: they stay on longer. Off: they drop again.
      if (now >= this.glassesUntil) this.glassesAt = now;
      this.glassesUntil = Math.max(this.glassesUntil, now + level.glasses);
    }
    for (let i = 0; i < level.stamps; i++) this.stamp(big, now + i * 0.32);
  }

  repaint(scale: number): void {
    this.scale = scale;
    this.paintGlasses(scale);
    for (let i = 0; i < STAMP_SLOTS; i++) if (this.stampText[i]) this.paintStamp(i, scale);
  }

  update(dt: number, f: Frame): void {
    const t = f.t;
    this.game = f.game;
    this.lights.target = t < this.lightsUntil ? 1 : 0;
    this.lights.step(dt);
    this.leaf.target = t < this.goldUntil ? 1 : 0;
    this.leaf.step(dt);
    const on01 = Math.max(0, Math.min(1, this.lights.value));
    const gold = Math.max(0, Math.min(1, this.leaf.value));
    f.gold = gold;
    f.party = Math.max(f.bass * 0.5, on01);
    f.ledRun = on01 > 0.02 ? 9 : 0;
    f.ledLevel = 0.5 + 0.3 * f.bass + 0.5 * on01;
    // The rings go round the color wheel during a gift, and stay gold while the wall is.
    const wheel = hueRgb(t * 0.45, this.tint);
    for (let i = 0; i < 3; i++) {
      const own = f.primary[i] as number;
      const lit = own + ((wheel[i] as number) - own) * on01;
      f.led[i] = lit + ((GOLD_LIGHT[i] as number) - lit) * gold;
    }

    // The sunglasses slide down onto the eyes (or the middle of a voice line) and stay there.
    const g = this.glasses;
    const on = t >= this.glassesAt && t < this.glassesUntil;
    if (on && g.opacity.value < 0.05 && t - this.glassesAt < 0.1) g.opacity.snap(1);
    g.opacity.target = on ? 1 : 0;
    const p = Math.min(1, Math.max(0, (t - this.glassesAt) / GLASSES_DROP_S));
    const drop = on ? -520 * (1 - p) ** 3 : -40 * (1 - Math.min(1, g.opacity.value));
    const orb = f.orbAlpha > 0.5;
    const width = orb ? f.orbR * 1.62 : 300;
    const height = (width * GLASSES_HEIGHT) / GLASSES_WIDTH;
    g.width = width;
    g.height = height;
    g.x = (orb ? f.orbX : STAGE_WIDTH / 2) - width / 2;
    g.y = f.orbY - (orb ? f.orbR * 0.08 : 0) - height * 0.38 + drop;
    g.update(dt, t);

    for (let i = 0; i < STAMP_SLOTS; i++) {
      const at = this.stampAt[i] as number;
      if (at < 0) continue;
      const sprite = this.stamps[i] as TextSprite;
      const age = t - at;
      if (age < 0) continue;
      if (!this.stampShown[i]) {
        this.stampShown[i] = 1;
        sprite.opacity.snap(1);
      }
      const until = this.stampUntil[i] as number;
      sprite.opacity.target = t < until ? 1 : 0;
      // Slammed on from big, with a little wobble as it lands.
      const s = 1 + 1.1 * Math.exp(-age * 11) + 0.05 * Math.sin(age * 10) * Math.exp(-age * 2);
      sprite.width = (this.stampW[i] as number) * s;
      sprite.height = (this.stampH[i] as number) * s;
      sprite.x = (this.stampX[i] as number) - sprite.width / 2;
      sprite.y = (this.stampY[i] as number) - sprite.height / 2;
      sprite.update(dt, t);
      if (t > until && sprite.opacity.value < 0.01) this.stampAt[i] = -1;
    }
  }

  drawGlasses(): void {
    this.ctx.drawSprite(this.glasses);
  }

  drawStamps(): void {
    for (let i = 0; i < STAMP_SLOTS; i++) if ((this.stampAt[i] as number) >= 0 && this.stampShown[i]) this.ctx.drawSprite(this.stamps[i] as TextSprite);
  }

  /** What's on right now (tests and the lab). */
  get active(): { lights: boolean; gold: boolean; glasses: boolean; stamps: number } {
    let stamps = 0;
    for (let i = 0; i < STAMP_SLOTS; i++) if ((this.stampAt[i] as number) >= 0) stamps++;
    return { lights: this.lights.target > 0, gold: this.leaf.target > 0, glasses: this.glasses.opacity.target > 0, stamps };
  }

  private stamp(big: boolean, at: number): void {
    const i = this.nextSlot;
    this.nextSlot = (this.nextSlot + 1) % STAMP_SLOTS;
    const text = STAMPS[big ? this.bigPhrase++ % STAMPS.length : this.smallPhrase++ % SMALL_STAMPS] as string;
    const spots = this.game > 0.5 ? GAME_SPOTS : SPOTS;
    const spot = spots[this.nextSpot++ % spots.length] as readonly [number, number];
    this.stampText[i] = text;
    // Smaller beside a game board, where there's less room.
    this.stampSize[i] = (big ? 104 : 84) * (this.game > 0.5 ? 0.62 : 1);
    this.stampTilt[i] = (this.random() - 0.5) * 0.3;
    this.stampInk[i] = this.nextSpot % 4;
    this.stampX[i] = spot[0] + (this.random() - 0.5) * 60;
    this.stampY[i] = spot[1] + (this.random() - 0.5) * 50;
    this.stampAt[i] = at;
    this.stampUntil[i] = at + (big ? 3.4 : 2);
    this.stampShown[i] = 0;
    (this.stamps[i] as TextSprite).opacity.snap(0);
    this.paintStamp(i, this.scale);
    // A long phrase near a side moves in until it fits.
    const half = (this.stampW[i] as number) / 2 + STAMP_MARGIN;
    this.stampX[i] = Math.max(half, Math.min(STAGE_WIDTH - half, this.stampX[i] as number));
  }

  private paintStamp(i: number, scale: number): void {
    const text = this.stampText[i] as string;
    const size = this.stampSize[i] as number;
    const tilt = this.stampTilt[i] as number;
    const ink = this.stampInk[i] as number;
    const w = Math.min(400, measureWith(fat(size))(text) * 0.86 + size * 0.5);
    const h = size * 1.12;
    const cos = Math.abs(Math.cos(tilt));
    const sin = Math.abs(Math.sin(tilt));
    const margin = 16;
    const bw = w * cos + h * sin + margin * 2;
    const bh = w * sin + h * cos + margin * 2;
    this.stampW[i] = bw;
    this.stampH[i] = bh;
    (this.stamps[i] as TextSprite).draw(bw, bh, scale, (ctx) => {
      ctx.translate(bw / 2, bh / 2);
      ctx.rotate(tilt);
      ctx.translate(-w / 2, -h / 2);
      const sheet = ink === 0 ? YELLOW : ink === 1 ? PINK : ink === 2 ? SKY : splitFountain(ctx, 0, 0, w, h, [PINK, ORANGE, YELLOW]);
      paper(ctx, 0, 0, w, h, sheet, { seed: 200 + i, torn: true });
      setLine(ctx, text, size * 0.2, h * 0.24, w - size * 0.4, h * 0.52, BLACK);
    });
  }

  private paintGlasses(scale: number): void {
    // Drawn at their largest (a big orb), so scaling down keeps the pixels crisp.
    this.glasses.draw(GLASSES_WIDTH, GLASSES_HEIGHT, scale * 1.6, (ctx) => {
      for (let row = 0; row < GLASSES.length; row++) {
        const line = GLASSES[row] as string;
        for (let col = 0; col < line.length; col++) {
          const pixel = line[col];
          if (pixel === ".") continue;
          ctx.fillStyle = pixel === "W" ? "#FFFFFF" : "#000000";
          ctx.fillRect(col * GLASSES_PIXEL, row * GLASSES_PIXEL, GLASSES_PIXEL + 0.5, GLASSES_PIXEL + 0.5);
        }
      }
    });
  }
}
