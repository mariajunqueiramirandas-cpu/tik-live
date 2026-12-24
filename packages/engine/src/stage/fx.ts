import { BOOST_LABELS, type AlertKind, type BoostKind, type Effect } from "@tik-live/shared";
/** What the "now playing" chip shows: the DJ's track, with its credit (ADR-0055). */
export interface NowPlayingSource {
  nowPlaying(): { title: string; credit?: string; endsAt: number } | null;
  bands(out: Float32Array): Float32Array;
}
import { Spring, SPRINGS } from "../anim/spring";
import { hexToRgb, type Rgb } from "../color";
import type { Program, QuadGeometry } from "../gl/gl";
import { rgba, ShapeDrawer, type Rgba } from "../gl/shapes";
import { BLACK, BLEED, burstPath, fat, fit, goldLeaf, HUD, ORANGE, paintPanel, paper, PINK, place, RED, setLine, SKY, slim, WHITE, YELLOW } from "../text/kit";
import { measureWith, TextSprite, truncate } from "../text/sprites";
import { STAGE_HEIGHT, STAGE_WIDTH } from "./atmosphere";
import type { CharacterLayer } from "./character";
import { PARTICLE_FRAGMENT, PARTICLE_VERTEX } from "./fx-shaders";
import { Hype, hypeFor } from "./hype";
import type { Frame, Layer, StageContext } from "./layer";
import { giftTier, Stickers, type Tier } from "./stickers";

export { giftTier } from "./stickers";

/** Particle kinds, as the particle shader knows them. */
export const KIND = { dot: 0, confetti: 1, heart: 2, star: 3, sparkle: 4, note: 5, bubble: 6, streak: 7, petal: 8, hit: 9, leaf: 10 } as const;

const POOL = 720;
const TAU = Math.PI * 2;

const palette = (...hex: string[]): Rgb[] => hex.map(hexToRgb);
// Scraps of the posters' own paper; gold leaf only flies for gifts.
const CONFETTI = palette(PINK, YELLOW, SKY, WHITE, ORANGE, "#00C46A");
const HEARTS = palette(PINK, "#FF7AB6", RED, "#FFB3D1");
const ROSES = palette(RED, "#C4121C", "#FF4A44");
const STARS = palette(YELLOW, WHITE, SKY);
const WARM = palette("#FFC52E", "#FFFFFF", "#FFB347");
const LEAF = palette("#FFC52E", "#FFE58A", "#E89A12");
const FIREWORKS = palette(PINK, YELLOW, SKY, ORANGE);
const WATER = palette("#BFF6FF", "#9BD8FF", "#E8FBFF");
const NOTES = palette(SKY, PINK, WHITE, YELLOW);
const LAMP = hexToRgb("#FFFFFF");
/** Gifts this close together build a combo. */
const COMBO_GAP_S = 5;

/** The combo after a gift at `now`: it grows while gifts keep coming, and starts over after a pause. */
export function nextCombo(count: number, lastAt: number, now: number): number {
  return now - lastAt <= COMBO_GAP_S ? count + 1 : 1;
}

/** A gift's own flavor from its name: roses and hearts, or space. */
export function giftFlavor(giftName: string): "love" | "space" | null {
  if (/ros[ea]|flower|flor|heart|cora[cç]|love|kiss|beij|amor/i.test(giftName)) return "love";
  if (/galax|univers|planet|star|estrel|cosm|rocket|foguet|moon|meteor|comet/i.test(giftName)) return "space";
  return null;
}

/**
 * Reactions (ADR-0023): particle bursts from a fixed pool, the character's
 * moves, spotlight and rain, gifts as stickers with hype mode around them
 * (ADR-0052), like hearts and the "now playing" chip. Drawn in three passes:
 * `behind` the character (the stickers on the wall, rain), `ahead` of it
 * (over the game board, under the text) and `top` (a gift's own moment, over
 * everything but the AI badge).
 */
export class FxLayer {
  readonly behind: Layer;
  readonly ahead: Layer;
  readonly top: Layer;
  private readonly particles: Program | null;
  private readonly pool: QuadGeometry;
  private readonly a = new Float32Array(POOL * 4);
  private readonly b = new Float32Array(POOL * 4);
  private readonly c = new Float32Array(POOL * 4);
  private cursor = 0;
  private dirty = false;
  private readonly shapes: ShapeDrawer;
  /** The wall's lights, sunglasses and shouts for gifts (ADR-0046). */
  readonly hype: Hype;
  /** Gifts themselves: a sticker each, shown and then pasted on the wall. */
  readonly stickers: Stickers;
  /** The cones: kicked by whatever lands on the stage, pushed by the voice and the music. */
  private readonly cone = new Spring(0, { stiffness: 420, damping: 13 });

  private now = 0;
  private scale = 1;
  /** Where the character was last frame: bursts start there. */
  private originX = 540;
  private originY = 720;
  private radius = 165;
  private flash = 0;
  private screenFlash = 0;
  private readonly spotlight = new Spring(0, SPRINGS.gentle);
  private spotlightUntil = -1;
  private rainUntil = -1;
  private rainNext = 0;
  private rainRate = 60;
  private likeQueue = 0;
  private nextLikeAt = 0;

  private readonly banner: TextSprite;
  private bannerText: [string, string] = ["", ""];
  private bannerPaid = true;
  private bannerUntil = -1;
  /** Banners waiting for the one on screen to finish (a power-up, a new top gifter), oldest first. */
  private readonly pendingBanners: Array<{ big: string; small: string; paid: boolean; seconds: number }> = [];
  /** Gifts in quick succession: "COMBO ×5" over the character's head. */
  private readonly combo: TextSprite;
  private comboCount = 0;
  private comboAt = -Infinity;

  private readonly chip: TextSprite;
  private chipTitle = "";
  private chipCredit = "";
  /** The room the chip was painted for, right of the AI badge. */
  private chipRoom = 0;
  private readonly eq = new Float32Array(4);

  constructor(
    private readonly ctx: StageContext,
    private readonly character: CharacterLayer,
    private readonly player: NowPlayingSource,
    private readonly random: () => number,
  ) {
    this.particles = ctx.program("particles", PARTICLE_VERTEX, PARTICLE_FRAGMENT);
    this.shapes = new ShapeDrawer(ctx);
    this.b.fill(1);
    for (let i = 0; i < POOL; i++) this.b[i * 4] = -1000;
    this.pool = ctx.gl.quad();
    this.pool.attachInstances(1, 4, this.a);
    this.pool.attachInstances(2, 4, this.b);
    this.pool.attachInstances(3, 4, this.c);
    this.banner = new TextSprite(ctx.gl);
    this.combo = new TextSprite(ctx.gl);
    this.chip = new TextSprite(ctx.gl);
    this.hype = new Hype(ctx, random);
    this.behind = { update: (dt, f) => this.update(dt, f), draw: (f) => this.drawBehind(f), repaint: (s) => this.repaint(s) };
    this.stickers = new Stickers(ctx, this.shapes, { slam: (tier, x, y) => this.slam(tier, x, y), letter: () => this.letter() }, random);
    this.ahead = { update: () => {}, draw: (f) => this.drawAhead(f) };
    this.top = { update: () => {}, draw: (f) => this.stickers.drawShow(f) };
  }

  // ---- triggers -----------------------------------------------------------------

  play(effect: Effect, intensity: number, now: number): void {
    this.now = now;
    const n = Math.max(0.25, Math.min(3, intensity));
    const ox = this.originX;
    const oy = this.originY;
    switch (effect) {
      case "confetti":
        for (let i = 0; i < 70 * n; i++) {
          const angle = -Math.PI / 2 + (this.random() - 0.5) * 2.2;
          const speed = 700 + this.random() * 700;
          this.spawn(KIND.confetti, ox + (this.random() - 0.5) * 120, oy, Math.cos(angle) * speed, Math.sin(angle) * speed, i * 0.004, 2.6 + this.random(), 34 + this.random() * 16, this.pick(CONFETTI));
        }
        break;
      case "hearts":
        this.rise(KIND.heart, 18 * n, HEARTS, 58);
        break;
      case "sparkles":
        for (let i = 0; i < 26 * n; i++) {
          const angle = this.random() * TAU;
          const r = this.radius * (0.9 + this.random() * 1.6);
          this.spawn(KIND.sparkle, ox + Math.cos(angle) * r, oy + Math.sin(angle) * r, 0, -20, this.random() * 0.7, 0.7 + this.random() * 0.6, 44 + this.random() * 26, this.pick(WARM));
        }
        break;
      case "fireworks": {
        const bursts = Math.max(1, Math.min(8, Math.round(3 * n)));
        for (let k = 0; k < bursts; k++) {
          const x = 180 + this.random() * 720;
          const y = 260 + this.random() * 560;
          const color = this.pick(FIREWORKS);
          const delay = k * 0.38;
          for (let i = 0; i < 44; i++) {
            const angle = (i / 44) * TAU + this.random() * 0.1;
            const speed = 380 + this.random() * 160;
            this.spawn(KIND.dot, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, delay, 1.4 + this.random() * 0.5, 16, i % 5 === 0 ? LAMP : color);
          }
          this.spawn(KIND.sparkle, x, y, 0, 0, delay, 0.5, 150, LAMP);
        }
        break;
      }
      case "stars":
        this.burst(KIND.star, 22 * n, STARS, 52);
        break;
      case "notes":
        this.rise(KIND.note, 10 * n, NOTES, 66);
        break;
      case "bubbles":
        for (let i = 0; i < 22 * n; i++) {
          this.spawn(KIND.bubble, 80 + this.random() * 920, 1700 + this.random() * 240, (this.random() - 0.5) * 40, -260 - this.random() * 200, this.random() * 1.2, 3.2 + this.random(), 28 + this.random() * 46, this.pick(WATER));
        }
        break;
      case "spin":
      case "jump":
      case "shake":
        this.character.move(effect, now, n);
        break;
      case "spotlight":
        this.spotlightUntil = now + 4 * n;
        break;
      case "rain":
        this.rainUntil = now + 5 * n;
        this.rainRate = 60 * Math.min(2, n);
        this.rainNext = now;
        break;
      case "mlg": {
        // Full hype mode on cue: the host's [mlg] tag.
        const level = hypeFor(n >= 1.5 ? 3 : 2);
        this.hype.trigger(level, true, now);
        this.hitmarkers(level.hits);
        this.play("confetti", n, now);
        this.character.move("shake", now, n);
        this.thump(0.8);
        break;
      }
    }
  }

  /** Gifts by tier, follows, shares, level-ups, a new top gifter, gift powers and the raffle (the alert text itself is the text layer's). */
  alert(kind: AlertKind, name: string, giftName: string, diamonds: number, now: number, count = 1, extra: { debut?: boolean; big?: boolean } = {}): void {
    this.now = now;
    if (kind === "back") {
      // Someone who gifted before just walked in (ADR-0054).
      this.play("sparkles", extra.big ? 1.6 : 0.9, now);
      if (!extra.big) return;
      this.character.move("jump", now, 1);
      return this.queueBanner(name, "voltou pra live!", true, 2.4, now);
    }
    if (kind === "level") {
      this.play("sparkles", 1, now);
      return this.play("stars", 1.1, now);
    }
    if (kind === "crown") {
      // The crown changes hands: the new name goes up on a gold sheet across the stage.
      this.leaves(40, 1);
      this.character.move("jump", now, 1);
      this.flash = Math.min(1.4, this.flash + 0.9);
      return this.queueBanner(name, "é rei da live!", true, 2.8, now);
    }
    if (kind === "perk") {
      this.play("sparkles", 1.3, now);
      this.play("stars", 1.1, now);
      this.flash = Math.min(1.4, this.flash + 0.5);
      return this.character.kick(-3);
    }
    if (kind === "raffle") {
      // The raffle's own banner names the winner; here it's the party.
      this.play("confetti", 1.5, now);
      this.play("sparkles", 0.9, now);
      return this.character.move("jump", now, 1);
    }
    if (kind === "follow") return this.play("stars", 0.8, now);
    if (kind === "share") return this.play("notes", 0.8, now);
    const tier = giftTier(diamonds);
    this.bumpCombo(now);
    this.stickers.add(name, giftName || "Presente", diamonds, count, now, extra.debut === true);
    if (extra.debut) this.play("hearts", 0.8, now);
    const hype = hypeFor(tier, this.comboCount);
    this.hype.trigger(hype, tier >= 2, now);
    if (hype.hits) this.hitmarkers(hype.hits);
    if (giftFlavor(giftName) === "love") this.rise(KIND.petal, 8 + tier * 8, ROSES, 30);
  }

  /** A sticker hit the stage: the cones jump, scraps fly, and gold leaf for the dear ones. */
  private slam(tier: Tier, x: number, y: number): void {
    this.thump([0.35, 0.7, 1, 1.3, 1.6][tier] as number);
    this.flash = Math.min(1.4, this.flash + 0.15 + tier * 0.2);
    this.character.kick(-1.5 - tier * 1.2);
    this.scraps(x, y, tier === 0 ? 8 : 16 + tier * 10);
    if (tier >= 2) this.character.move(tier >= 3 ? "jump" : "shake", this.now, 1);
    if (tier >= 3) {
      this.leaves(tier >= 4 ? 150 : 80, tier >= 4 ? 3.5 : 2);
      this.screenFlash = Math.max(this.screenFlash, 0.8);
    }
  }

  /** One letter of a takeover's name landed. */
  private letter(): void {
    this.thump(1);
    this.character.kick(-2.5);
    this.screenFlash = Math.max(this.screenFlash, 0.25);
  }

  /** Pushes every cone on the wall out at once. */
  private thump(strength: number): void {
    this.cone.impulse(strength * 22);
  }

  /** Torn paper kicked out from where something was pasted. */
  private scraps(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = this.random() * TAU;
      const speed = 300 + this.random() * 700;
      this.spawn(KIND.confetti, x + Math.cos(angle) * 120, y + Math.sin(angle) * 80, Math.cos(angle) * speed, Math.sin(angle) * speed - 160, 0, 1.1 + this.random() * 0.8, 20 + this.random() * 18, i % 3 ? LAMP : this.pick(CONFETTI));
    }
  }

  /** Gold leaf falling from the top of the stage for `seconds`. */
  private leaves(count: number, seconds: number): void {
    for (let i = 0; i < count; i++) {
      this.spawn(KIND.leaf, this.random() * 1080, -40 - this.random() * 120, (this.random() - 0.5) * 220, 420 + this.random() * 420, this.random() * seconds, 3.2 + this.random() * 1.6, 26 + this.random() * 30, this.pick(LEAF));
    }
  }

  /** A gift powered up the game round for everyone (ADR-0029): a cyan banner, after any gift banner. */
  boost(boost: BoostKind, by: string, now: number): void {
    this.now = now;
    const big = BOOST_LABELS[boost];
    const small = `presente de ${truncate(by, 24)}`;
    this.play("sparkles", 1.4, now);
    this.character.move("jump", now, 0.8);
    this.queueBanner(big, small, true, 2, now);
  }

  /** The room's poster hit the wall (ADR-0058). */
  boom(now: number): void {
    this.now = now;
    this.thump(1.4);
    this.flash = Math.min(1.4, this.flash + 0.8);
    this.character.move("jump", now, 1.4);
  }

  /** A gift changed the show (ADR-0054): the giver's name across the stage, on gold. */
  announce(big: string, small: string, now: number): void {
    this.now = now;
    this.leaves(50, 1.4);
    this.queueBanner(big, small, true, 2.8, now);
  }

  /** Shows a banner now, or after the ones already up or waiting (at most three wait). */
  private queueBanner(big: string, small: string, paid: boolean, seconds: number, now: number): void {
    if (this.bannerUntil > now || this.pendingBanners.length) {
      if (this.pendingBanners.length < 3) this.pendingBanners.push({ big, small, paid, seconds });
    } else this.showBanner(big, small, now, paid, seconds);
  }

  /** New likes: hearts float up from the bottom right, at most six a second. */
  likes(delta: number, now: number): void {
    this.likeQueue = Math.min(30, this.likeQueue + Math.max(1, Math.round(Math.sqrt(delta) * 2)));
    if (this.nextLikeAt < now) this.nextLikeAt = now;
  }

  repaint(scale: number): void {
    if (this.bannerText[0]) this.paintBanner(scale);
    if (this.comboCount >= 2) this.paintCombo(scale);
    if (this.chipTitle) this.paintChip(scale);
    this.hype.repaint(scale);
    this.stickers.repaint(scale);
  }

  // ---- frame ---------------------------------------------------------------------

  private update(dt: number, f: Frame): void {
    const t = f.t;
    this.now = t;
    this.scale = f.scale;
    this.originX = f.orbX;
    this.originY = f.orbY;
    this.radius = f.orbR;
    this.flash = Math.max(0, this.flash - dt * 0.9);
    this.screenFlash = Math.max(0, this.screenFlash - dt * 1.4);
    this.spotlight.target = t < this.spotlightUntil ? 1 : 0;
    this.spotlight.step(dt);
    f.flash = this.flash;
    f.screenFlash = this.screenFlash;
    f.spotlight = Math.max(0, this.spotlight.value);

    // Rain: soft streaks, spawned as time passes.
    while (t < this.rainUntil && this.rainNext <= t) {
      this.rainNext += 1 / this.rainRate;
      this.spawn(KIND.streak, this.random() * 1180, -60 - this.random() * 200, -140, 1500 + this.random() * 400, 0, 1.5, 70 + this.random() * 50, this.pick(WATER));
    }
    if (this.likeQueue > 0 && t >= this.nextLikeAt) {
      this.likeQueue -= 1;
      this.nextLikeAt = t + 1 / 6;
      this.spawn(KIND.heart, 930 + this.random() * 70, 1650, -40 - this.random() * 50, -360 - this.random() * 160, 0, 2.6, 34 + this.random() * 14, this.pick(HEARTS));
    }

    if (this.bannerUntil >= 0 && t > this.bannerUntil) {
      this.banner.opacity.target = 0;
      this.banner.offsetY.target = -30;
      this.bannerUntil = -1;
    }
    if (this.pendingBanners.length && this.bannerUntil < 0 && this.banner.opacity.value < 0.05) {
      const next = this.pendingBanners.shift() as (typeof this.pendingBanners)[number];
      this.showBanner(next.big, next.small, t, next.paid, next.seconds);
    }
    this.banner.update(dt, t);
    // The combo floats over the character's head and fades once the gifts stop.
    if (this.comboCount >= 2 && t - this.comboAt > COMBO_GAP_S) {
      this.comboCount = 0;
      this.combo.opacity.target = 0;
    }
    this.combo.x = this.originX - this.combo.width / 2;
    this.combo.y = this.originY - this.radius - this.combo.height - 24;
    this.combo.update(dt, t);
    // "Now playing": the deck knows the track and when it ends.
    const playing = this.player.nowPlaying();
    if (playing && (playing.title !== this.chipTitle || (playing.credit ?? "") !== this.chipCredit)) {
      this.chipTitle = playing.title;
      this.chipCredit = playing.credit ?? "";
      this.paintChip(f.scale);
    }
    this.chip.opacity.target = playing ? 1 : 0;
    if (playing) this.player.bands(this.eq);
    // The cones: the voice, the music's bass, and whatever just landed.
    f.bass += ((playing ? Math.min(1, (this.eq[0] as number) * 1.3) : 0) - f.bass) * Math.min(1, dt * 14);
    this.cone.step(dt);
    f.push = Math.max(-0.6, Math.min(2.2, this.cone.value + f.amplitude * 0.7 + f.bass * 0.9));
    this.stickers.update(dt, f);
    f.cover = this.stickers.cover;
    // Right of the AI badge, in the row of chips under the title (ADR-0049).
    const room = CHIP_RIGHT - f.nowPlayingX;
    if (this.chipTitle && Math.abs(room - this.chipRoom) > 1) this.paintChip(f.scale, room);
    this.chip.x = f.nowPlayingX - BLEED;
    this.chip.y = f.nowPlayingY + (BADGE_H - this.chip.height) / 2;
    this.chip.update(dt, t);
    this.hype.update(dt, f);

    if (this.dirty) {
      this.dirty = false;
      this.pool.updateInstances(1, 0, POOL * 4);
      this.pool.updateInstances(2, 0, POOL * 4);
      this.pool.updateInstances(3, 0, POOL * 4);
    }
  }

  private drawBehind(f: Frame): void {
    const gl = this.ctx.gl.gl;
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.stickers.drawWall(f);
    this.drawParticles(f, 1);
  }

  private drawAhead(f: Frame): void {
    this.hype.drawGlasses();
    this.drawParticles(f, 0);
    this.ctx.drawSprite(this.combo);
    this.hype.drawStamps();
    this.ctx.drawSprite(this.banner);
    if (this.chip.visible()) {
      this.ctx.drawSprite(this.chip);
      // The equalizer: four bands of the music's spectrum.
      const alpha = Math.min(1, this.chip.opacity.value);
      for (let i = 0; i < 4; i++) {
        const h = 8 + 22 * Math.min(1, (this.eq[i] as number) * 1.4);
        this.shapes.box(this.chip.x + BLEED + 14 + i * 9, this.chip.y + this.chip.height / 2 - h / 2, 6, h, 0, EQ, alpha, undefined, undefined, 0, 0, -1, f.scale);
      }
    }
  }

  private drawParticles(f: Frame, behind: number): void {
    if (!this.particles) return;
    this.particles.use().v2("u_res", STAGE_WIDTH, STAGE_HEIGHT).f("u_time", f.t).f("u_behind", behind);
    this.pool.draw(POOL);
  }

  // ---- helpers -------------------------------------------------------------------


  private rise(kind: number, count: number, colors: Rgb[], size: number): void {
    for (let i = 0; i < count; i++) {
      const side = this.random() - 0.5;
      this.spawn(kind, this.originX + side * this.radius * 2, this.originY + this.radius * 0.4, side * 260, -260 - this.random() * 260, i * 0.06, 2.2 + this.random() * 0.8, size * (0.75 + this.random() * 0.5), this.pick(colors));
    }
  }

  private burst(kind: number, count: number, colors: Rgb[], size: number): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU + this.random() * 0.3;
      const speed = 420 + this.random() * 380;
      this.spawn(kind, this.originX + Math.cos(angle) * this.radius * 0.8, this.originY + Math.sin(angle) * this.radius * 0.8, Math.cos(angle) * speed, Math.sin(angle) * speed, this.random() * 0.12, 1.3 + this.random() * 0.5, size * (0.7 + this.random() * 0.6), this.pick(colors));
    }
  }

  /** Hitmarkers pop one after another around the character, and now and then somewhere else on stage. */
  private hitmarkers(count: number): void {
    for (let i = 0; i < count; i++) {
      const wide = i % 4 === 3;
      const angle = this.random() * TAU;
      const r = wide ? this.radius * (1.6 + this.random() * 1.4) : this.radius * (0.45 + this.random() * 0.9);
      this.spawn(KIND.hit, this.originX + Math.cos(angle) * r, this.originY + Math.sin(angle) * r, 0, 0, i * 0.075, 0.34, 62 + this.random() * 26, LAMP);
    }
  }

  private pick(colors: Rgb[]): Rgb {
    return colors[Math.floor(this.random() * colors.length)] as Rgb;
  }

  private spawn(kind: number, x: number, y: number, vx: number, vy: number, delay: number, life: number, size: number, color: Rgb): void {
    const i = this.cursor * 4;
    this.cursor = (this.cursor + 1) % POOL;
    const { a, b, c } = this;
    a[i] = x;
    a[i + 1] = y;
    a[i + 2] = vx;
    a[i + 3] = vy;
    b[i] = this.now + delay;
    b[i + 1] = life;
    b[i + 2] = size;
    b[i + 3] = kind;
    c[i] = color[0];
    c[i + 1] = color[1];
    c[i + 2] = color[2];
    c[i + 3] = this.random();
    this.dirty = true;
  }

  /** Counts a gift toward the combo; every fifth gift in a row showers gold, every tenth sets off fireworks. */
  private bumpCombo(now: number): void {
    this.comboCount = nextCombo(this.comboCount, this.comboAt, now);
    this.comboAt = now;
    if (this.comboCount < 2) return;
    this.paintCombo(this.scale);
    this.combo.opacity.target = 1;
    if (this.combo.opacity.value < 0.1) this.combo.opacity.snap(0.2);
    this.combo.offsetY.snap(-26);
    this.combo.offsetY.target = 0;
    if (this.comboCount % 5 === 0) {
      this.leaves(30, 0.8);
      this.play("confetti", 1, now);
    }
    if (this.comboCount % 10 === 0) {
      this.play("fireworks", 2, now);
      this.screenFlash = Math.max(this.screenFlash, 0.6);
    }
  }

  private paintCombo(scale: number): void {
    const count = `×${this.comboCount}`;
    const hot = this.comboCount >= 10 ? RED : this.comboCount >= 5 ? ORANGE : YELLOW;
    const width = 250;
    const height = 132;
    this.combo.draw(width, height, scale, (ctx) => {
      ctx.fillStyle = BLACK;
      burstPath(ctx, width / 2, height / 2 + 5, 118, 60, 17, 0.2, 3);
      ctx.fill();
      ctx.fillStyle = hot;
      burstPath(ctx, width / 2, height / 2, 116, 58, 17, 0.2, 3);
      ctx.fill();
      ctx.textAlign = "center";
      ctx.fillStyle = hot === RED ? WHITE : BLACK;
      ctx.font = slim(36);
      ctx.fillText("COMBO", width / 2, height / 2 - 8);
      ctx.font = fat(50);
      ctx.fillText(count, width / 2, height / 2 + 38);
    });
  }

  private showBanner(big: string, small: string, now: number, paid: boolean, seconds: number): void {
    this.bannerText = [big, small];
    this.bannerPaid = paid;
    this.bannerUntil = now + seconds;
    this.paintBanner(this.scale);
    this.banner.opacity.snap(1);
    this.banner.offsetY.snap(0);
    this.banner.offsetY.target = 0;
    this.banner.zoom.snap(1.9);
    this.banner.zoom.target = 1;
    this.thump(0.8);
  }

  /** A sheet across the stage: the big line filling it, the small one under it on black. */
  private paintBanner(scale: number): void {
    const [big, small] = this.bannerText;
    const width = 940;
    const height = 250;
    // Over the moment stage, under the character: the name where the eye already is.
    place(this.banner, 540 - width / 2, HUD.stageTop - 20);
    paintPanel(this.banner, width, height, scale, (ctx) => {
      ctx.translate(width / 2, height / 2);
      ctx.rotate(-0.02);
      ctx.translate(-width / 2, -height / 2);
      paper(ctx, 0, 0, width, height, this.bannerPaid ? goldLeaf(ctx, 0, 0, width, height) : YELLOW, { seed: 301 });
      setLine(ctx, truncate(big, 24).toUpperCase(), 30, 28, width - 60, 116, BLACK);
      ctx.fillStyle = BLACK;
      ctx.fillRect(8, 166, width - 16, 76);
      setLine(ctx, small.toUpperCase(), 30, 184, width - 60, 42, WHITE, "slim");
    });
  }

  /** The chip, sized for `room` (stage px between the AI badge and the right column). */
  private paintChip(scale: number, room = this.chipRoom || CHIP_RIGHT - 320): void {
    this.chipRoom = room;
    const font = slim(36);
    const creditFont = slim(26);
    const textRoom = Math.max(120, room - 76);
    const text = fit(this.chipTitle, font, textRoom);
    const credit = this.chipCredit ? fit(this.chipCredit, creditFont, textRoom) : "";
    // A credited track (the DJ's) gets a second line: the license asks for it on screen.
    const width = Math.max(measureWith(font)(text), credit ? measureWith(creditFont)(credit) : 0) + 72;
    const height = credit ? 74 : 54;
    paintPanel(this.chip, width, height, scale, (ctx) => {
      paper(ctx, 0, 0, width, height, BLACK, { seed: 302, flat: true, lift: 3 });
      ctx.font = font;
      ctx.fillStyle = WHITE;
      ctx.fillText(text, 58, credit ? 37 : 42);
      if (credit) {
        ctx.font = creditFont;
        ctx.fillStyle = "#C9C2B6";
        ctx.fillText(credit, 58, 65);
      }
    });
  }
}

const EQ: Rgba = rgba(YELLOW);
/** The chip ends at the safe frame's right edge, centered on the AI badge's row. */
const CHIP_RIGHT = HUD.right;
const BADGE_H = 50;
