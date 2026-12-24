import { hexToRgb, type Rgb } from "../color";
import type { Program } from "../gl/gl";
import { NONE, rgba, type ShapeDrawer } from "../gl/shapes";
import { drawIcon, giftIcon, ICON_INKS } from "../text/icons";
import { BLACK, burstPath, diamond, fat, formatCount, halftone, measureText, RED, setLine, sheetPath, slim, WHITE, YELLOW, type Canvas2D } from "../text/kit";
import { TextSprite, truncate } from "../text/sprites";
import type { Frame, StageContext } from "./layer";

/**
 * Gifts as figurinhas (ADR-0052). Everybody in Brazil has torn open a pack
 * hoping for a shiny one, so nobody needs the ladder explained: paper, then
 * silver, holographic, gold, and one that takes the whole paredão. Each is
 * the giver's name first, slapped onto the stage, and then it stays pasted
 * on the wall: the dearer it was, the bigger and the longer.
 */
export type Tier = 0 | 1 | 2 | 3 | 4;

/** Gift tiers by diamonds (TikTok's own coin value). */
export function giftTier(diamonds: number): Tier {
  return diamonds >= 5000 ? 4 : diamonds >= 1000 ? 3 : diamonds >= 100 ? 2 : diamonds >= 10 ? 1 : 0;
}

export interface Rarity {
  label: string;
  /** Seconds the sticker holds the middle of the stage, and its width there. */
  hold: number;
  width: number;
  /** Its width on the wall, and how many seconds it stays there. */
  wall: number;
  stays: number;
  /** Which foil the shader lays on it: 0 none, 1 silver, 2 holographic, 3 gold, 4 gold and holographic. */
  foil: number;
}

export const RARITIES: readonly Rarity[] = [
  { label: "FIGURINHA", hold: 1.3, width: 400, wall: 214, stays: 120, foil: 0 },
  { label: "BRILHANTE", hold: 2, width: 520, wall: 226, stays: 300, foil: 1 },
  { label: "HOLOGRÁFICA", hold: 3, width: 720, wall: 242, stays: 720, foil: 2 },
  { label: "LENDÁRIA", hold: 4.6, width: 900, wall: 262, stays: 1800, foil: 3 },
  { label: "SUPREMA", hold: 5.4, width: 960, wall: 290, stays: 3600, foil: 4 },
];

/** How wide each is during a game. */
const COMPACT = [290, 350, 560, 670, 780] as const;
const ASPECT = 0.74;
/** The sticker's own drawing size. */
const ART_W = 720;
const ART_H = ART_W * ASPECT;
/** Four at a size where the names still read on a phone, rather than six that don't. */
const WALL_SLOTS = 4;
const WALL_BOTTOM = 1306;
const WALL_LEFT = 48;
const WALL_RIGHT = 1032;
/** Stickers waiting for the middle of the stage; past this the cheapest goes straight to the wall. */
const MAX_WAITING = 5;
const SLAM_S = 0.24;
const FLY_S = 0.42;
/** The same person sending the same gift again this soon counts up on the sticker already there. */
const COMBO_S = 7;

/** How long a takeover's letters take to land, one after another. */
const LETTER_S = 0.13;
const TAKEOVER_LEAD_S = 0.5;

export const STICKER_VERTEX = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
uniform vec2 u_res;
uniform vec4 u_card;  // center x, y, width, height
uniform vec3 u_pose;  // turn on the wall, tilt left-right, tilt up-down (radians)
out vec2 v_uv;
void main() {
  vec3 p = vec3((a_corner - 0.5) * u_card.zw, 0.0);
  float cy = cos(u_pose.y), sy = sin(u_pose.y);
  p = vec3(p.x * cy, p.y, p.x * sy);
  float cx = cos(u_pose.z), sx = sin(u_pose.z);
  p = vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
  float c = cos(u_pose.x), s = sin(u_pose.x);
  p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  float w = 1.0 + p.z / 1700.0;
  vec2 q = u_card.xy + p.xy / w;
  v_uv = a_corner;
  gl_Position = vec4((q.x / u_res.x * 2.0 - 1.0) * w, (1.0 - q.y / u_res.y * 2.0) * w, 0.0, w);
}`;

/**
 * Foil under ink: where the mask is red the sheet is metal, and the art's
 * own lightness prints over it. The metal's bands move with the card's tilt
 * and a slow drift, the way light runs over a sticker in the hand.
 */
export const STICKER_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_art;
uniform sampler2D u_mask;
uniform float u_foil;
uniform float u_time;
uniform vec3 u_pose;
uniform vec2 u_look;   // opacity, a sweep of light 0..1 (<0: none)
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
void main() {
  vec4 art = texture(u_art, v_uv);
  vec3 col = art.rgb;
  if (u_foil > 0.5) {
    float m = texture(u_mask, v_uv).r * art.a;
    float lean = u_pose.y * 1.6 + u_pose.z * 1.1 + u_time * 0.16;
    float run = v_uv.x * 1.1 + v_uv.y * 0.75;
    float bands = 0.5 + 0.5 * sin((run + lean) * 9.0) * cos((run * 0.6 - lean) * 5.0);
    float glint = pow(0.5 + 0.5 * sin((run + lean * 1.4) * 5.2), 16.0);
    // Little facets that each catch the light at their own angle.
    vec2 cell = vec2(v_uv.x * 30.0, v_uv.y * 22.0);
    cell.x += 0.5 * mod(floor(cell.y), 2.0);
    float facet = hash(floor(cell));
    float spark = pow(0.5 + 0.5 * sin(facet * 40.0 + u_time * 2.2 + lean * 9.0), 24.0);
    vec3 silver = mix(vec3(0.5, 0.54, 0.6), vec3(1.0), bands) + glint * 0.5;
    vec3 holo = mix(vec3(0.72), hue(run * 0.9 + lean * 0.8 + facet * 0.22), 0.72) * (0.72 + 0.5 * bands) + glint * 0.4 + spark * 0.7;
    vec3 gold = mix(vec3(0.62, 0.32, 0.02), vec3(1.0, 0.83, 0.3), bands) + vec3(1.0, 0.93, 0.7) * (glint * 0.7);
    vec3 foil = u_foil < 1.5 ? silver : u_foil < 2.5 ? holo : u_foil < 3.5 ? gold : mix(gold, holo, 0.4) + spark * vec3(1.0, 0.9, 0.6) * 0.8;
    vec3 ink = art.rgb / max(art.a, 0.001);
    col = mix(art.rgb, foil * mix(ink, vec3(1.0), 0.12) * art.a, m);
  }
  if (u_look.y >= 0.0) {
    float at = v_uv.x + v_uv.y * 0.35 - u_look.y * 1.9 + 0.28;
    col += art.a * 0.75 * exp(-at * at * 90.0);
  }
  o = vec4(col, art.a) * u_look.x;
}`;

type Stage = "idle" | "waiting" | "show" | "fly" | "wall" | "leave";

class Sticker {
  readonly art: TextSprite;
  readonly mask: TextSprite;
  state: Stage = "idle";
  at = 0;
  tier: Tier = 0;
  name = "";
  gift = "";
  diamonds = 0;
  count = 1;
  lastAt = 0;
  turn = 0;
  x = 0;
  y = 0;
  w = 0;
  fromX = 0;
  fromY = 0;
  fromW = 0;
  slotX = 0;
  slotW = 0;
  leaveAt = Infinity;
  painted = 0;
  /** The first gift this person ever sent (ADR-0054): it says so. */
  debut = false;
  /** A takeover that already gave the stage back, and goes on by the host. */
  small = false;

  constructor(ctx: StageContext) {
    this.art = new TextSprite(ctx.gl);
    this.mask = new TextSprite(ctx.gl);
  }
}

export interface StickerEvents {
  /** A sticker hit the stage: the wall jumps. */
  slam(tier: Tier, x: number, y: number): void;
  /** One letter of a takeover's name landed. */
  letter(index: number): void;
}

const SLOTS = 14;
const SHADOW = rgba("#000000", 0.75);
const WASH = rgba("#070302", 0.72);

export class Stickers {
  private readonly program: Program | null;
  private readonly pool: Sticker[] = [];
  private readonly banner: TextSprite;
  private bannerFor: Sticker | null = null;
  private letters = 0;
  private lettersLanded = 0;
  private scale = 1;
  private seeds = 0;
  /** How dark the rest of the stage goes behind a big one, 0..1. */
  private wash = 0;
  private game = 0;
  /**
   * While the robot plays (ADR-0053) a gift's moment is what it does to the
   * game, so its sticker lands on the host and leaves the game in view. A
   * takeover still takes everything.
   */
  beside = false;
  /** And while the bill about a run is up, nothing goes over it: even a takeover moves to the host. */
  aside = false;

  constructor(
    private readonly ctx: StageContext,
    private readonly shapes: ShapeDrawer,
    private readonly events: StickerEvents,
    private readonly random: () => number,
  ) {
    this.program = ctx.program("sticker", STICKER_VERTEX, STICKER_FRAGMENT);
    for (let i = 0; i < SLOTS; i++) this.pool.push(new Sticker(ctx));
    this.banner = new TextSprite(ctx.gl);
  }

  /** 0..1: how much a big sticker covers the middle of the stage (the caption waits for it). */
  get cover(): number {
    return this.wash;
  }

  /** What's on show and on the wall (tests and the lab). */
  get showing(): { show: number; wall: number; waiting: number } {
    const count = (state: Stage) => this.pool.filter((s) => s.state === state).length;
    return { show: count("show"), wall: count("wall") + count("fly"), waiting: count("waiting") };
  }

  add(name: string, gift: string, diamonds: number, count: number, now: number, debut = false): void {
    const tier = giftTier(diamonds);
    // More of the same from the same hand: count up on the sticker that's already there.
    for (const s of this.pool) {
      if (s.state === "idle" || s.state === "leave" || s.name !== name || s.gift !== gift || now - s.lastAt > COMBO_S) continue;
      s.count += Math.max(1, count);
      s.diamonds += diamonds;
      s.lastAt = now;
      const grown = giftTier(s.diamonds);
      if (s.state === "show" || s.state === "waiting") {
        if (grown > s.tier) s.tier = grown;
        if (s.state === "show") {
          s.at = Math.max(s.at, now - SLAM_S - 0.15);
          this.events.slam(Math.min(1, s.tier) as Tier, s.x, s.y);
        }
        this.paint(s);
        return;
      }
      if (grown === s.tier) {
        this.paint(s);
        s.leaveAt = now + (RARITIES[s.tier] as Rarity).stays;
        this.events.slam(0, s.x, s.y);
        return;
      }
      s.tier = grown;
      this.paint(s);
      this.start(s, now);
      return;
    }
    let slot = this.pool.find((s) => s.state === "idle");
    if (!slot) {
      // Full: the cheapest, oldest one on the wall makes room.
      slot = this.pool.filter((s) => s.state === "wall" || s.state === "leave").sort((a, b) => a.tier - b.tier || a.lastAt - b.lastAt)[0];
      if (!slot) return;
    }
    slot.tier = tier;
    slot.name = name;
    slot.gift = gift;
    slot.diamonds = diamonds;
    slot.count = Math.max(1, count);
    slot.lastAt = now;
    slot.debut = debut;
    slot.turn = (this.random() - 0.5) * 0.12;
    this.seeds = (this.seeds + 1) % 997;
    slot.painted = this.seeds;
    this.paint(slot);
    this.start(slot, now);
  }

  repaint(scale: number): void {
    this.scale = scale;
    for (const s of this.pool) if (s.state !== "idle") this.paint(s);
    if (this.bannerFor) this.paintBanner(this.bannerFor);
  }

  /** Takes the middle of the stage, or waits for it. */
  private start(s: Sticker, now: number): void {
    const busy = this.pool.some((o) => o !== s && o.state === "show");
    if (busy) {
      s.state = "waiting";
      s.at = now;
      const waiting = this.pool.filter((o) => o.state === "waiting").sort((a, b) => a.tier - b.tier || a.at - b.at);
      if (waiting.length > MAX_WAITING) this.toWall(waiting[0] as Sticker, now, true);
      return;
    }
    s.state = "show";
    s.at = now;
    this.lettersLanded = 0;
    this.bannerFor = null;
    s.small = this.beside && this.aside;
    if (s.tier === 4) this.paintBanner(s);
  }

  private isBeside(s: Sticker): boolean {
    return this.beside && (s.tier < 4 || s.small);
  }

  /** Shorter turns when a queue builds up. */
  private hold(s: Sticker): number {
    let waiting = 0;
    for (let i = 0; i < this.pool.length; i++) if ((this.pool[i] as Sticker).state === "waiting") waiting++;
    const lead = this.leadOf(s);
    return lead + (this.isBeside(s) ? 1.2 + s.tier * 0.4 : (RARITIES[s.tier] as Rarity).hold) * (waiting > 2 ? 0.45 : waiting > 0 ? 0.65 : 1);
  }

  private leadOf(s: Sticker): number {
    return s.tier === 4 && !s.small ? this.lead() : 0;
  }

  /** How long a takeover's name has the stage before its sticker lands. */
  private lead(): number {
    return TAKEOVER_LEAD_S + this.letters * LETTER_S + 1.5;
  }

  private toWall(s: Sticker, now: number, straight = false): void {
    const rarity = RARITIES[s.tier] as Rarity;
    s.state = straight ? "wall" : "fly";
    s.at = now;
    s.fromX = s.x;
    s.fromY = s.y;
    s.fromW = s.w;
    s.leaveAt = now + rarity.stays;
    s.slotX = WALL_LEFT + rarity.wall / 2;
    s.slotW = rarity.wall;
    if (s === this.bannerFor) this.bannerFor = null;
    this.arrange();
    if (straight) {
      s.x = s.slotX;
      s.w = s.slotW;
      s.y = WALL_BOTTOM - (s.slotW * ASPECT) / 2;
    }
  }

  /** The wall's row, dearest in the middle of the eye's path: newest first, as many as fit. */
  private arrange(): void {
    const row = this.pool.filter((s) => s.state === "wall" || s.state === "fly").sort((a, b) => b.tier - a.tier || b.lastAt - a.lastAt);
    let room = WALL_RIGHT - WALL_LEFT;
    const kept: Sticker[] = [];
    for (const s of row) {
      const w = (RARITIES[s.tier] as Rarity).wall;
      if (kept.length < WALL_SLOTS && w * 0.94 <= room) {
        kept.push(s);
        room -= w * 0.94;
      } else if (s.state === "wall") s.state = "leave";
    }
    let x = WALL_LEFT;
    for (const s of kept) {
      s.slotW = (RARITIES[s.tier] as Rarity).wall;
      s.slotX = x + s.slotW / 2;
      x += s.slotW * 0.94;
    }
  }

  update(dt: number, f: Frame): void {
    const t = f.t;
    this.game = f.game;
    let wash = 0;
    let showing = false;
    let moved = false;
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i] as Sticker;
      if (s.state === "show") {
        const rarity = RARITIES[s.tier] as Rarity;
        if (this.beside && this.aside && s.tier === 4 && !s.small) {
          // It has the time it had left, but not less than a landing.
          s.at = t - Math.min(Math.max(0, t - s.at - this.lead()), 1);
          s.small = true;
        }
        const lead = this.leadOf(s);
        const age = t - s.at - lead;
        if (lead > 0 && age < 0) {
          // The name lands first, letter by letter.
          const landed = Math.min(this.letters, Math.max(0, Math.floor((t - s.at - TAKEOVER_LEAD_S) / LETTER_S) + 1));
          while (this.lettersLanded < landed) this.events.letter(this.lettersLanded++);
        }
        const before = s.w;
        const compact = f.game > 0.5;
        const beside = this.isBeside(s);
        const w = beside ? 300 + s.tier * 40 : compact ? COMPACT[s.tier] as number : rarity.width;
        const p = Math.max(0, Math.min(1, age / SLAM_S));
        // From close to the lens down onto the wall, hard.
        const k = age < 0 ? 0 : 1 + (beside ? 0.7 : 1.7) * (1 - p) ** 3 + (p >= 1 ? 0.05 * Math.exp(-(age - SLAM_S) * 9) * Math.cos((age - SLAM_S) * 34) : 0);
        s.w = w * k;
        s.x = 540 + (compact ? 0 : (s.painted % 3) - 1) * (s.tier === 0 ? 60 : 0);
        // In a game a small one lands on the host's face, clear of the question; a big one takes the stage.
        s.y = compact ? (beside ? 306 : s.tier <= 1 ? 326 : 660) : s.tier <= 1 ? 800 : 860;
        if (age >= SLAM_S && (before === 0 || age - dt < SLAM_S)) this.events.slam(s.tier, s.x, s.y);
        if (s.tier >= 2 && !beside) wash = Math.max(wash, lead > 0 && age < 0 ? Math.min(1, (t - s.at) * 5) : p);
        // By the host it just goes: flying to the wall would cross the game.
        if (age > this.hold(s) - lead) this.toWall(s, t, beside);
        else showing = true;
      } else if (s.state === "fly") {
        const p = Math.min(1, (t - s.at) / FLY_S);
        const e = p * p * (3 - 2 * p);
        s.x = s.fromX + (s.slotX - s.fromX) * e;
        s.w = s.fromW + (s.slotW - s.fromW) * e;
        s.y = s.fromY + (WALL_BOTTOM - (s.slotW * ASPECT) / 2 - s.fromY) * e - Math.sin(p * Math.PI) * 40;
        if (p >= 1) {
          s.state = "wall";
          this.events.slam(0, s.x, s.y);
        }
      } else if (s.state === "wall") {
        const k = Math.min(1, dt * 9);
        s.x += (s.slotX - s.x) * k;
        s.w += (s.slotW - s.w) * k;
        s.y = WALL_BOTTOM - (s.w * ASPECT) / 2;
        if (t > s.leaveAt) {
          s.state = "leave";
          moved = true;
        }
      } else if (s.state === "leave") {
        // It comes unstuck and drops.
        s.y += dt * 900;
        s.turn += dt * 1.6;
        if (s.y > 2050) {
          s.state = "idle";
          s.w = 0;
        }
      }
    }
    if (moved) this.arrange();
    this.wash += (wash - this.wash) * Math.min(1, dt * (wash > this.wash ? 16 : 7));
    if (!showing) this.next(t);
  }

  /** The dearest one waiting goes next. */
  private next(now: number): void {
    let best: Sticker | null = null;
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i] as Sticker;
      if (s.state === "waiting" && (!best || s.tier > best.tier || (s.tier === best.tier && s.at < best.at))) best = s;
    }
    if (best) this.start(best, now);
  }

  /** The stickers on the wall, under the board and the HUD. */
  drawWall(f: Frame): void {
    const alpha = 1 - Math.min(1, f.game * 2);
    if (alpha <= 0.01) return;
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i] as Sticker;
      if (s.state === "wall" || s.state === "leave") this.card(s, f, alpha, 6, 0, 0, -1);
    }
  }

  /** The one on show, over everything but the AI badge. */
  drawShow(f: Frame): void {
    if (this.wash > 0.01) this.shapes.box(0, 214, 1080, 1706, 0, WASH, this.wash);
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i] as Sticker;
      if (s.state === "fly") this.card(s, f, 1, 16, 0, 0, -1);
      if (s.state !== "show") continue;
      const lead = this.leadOf(s);
      const age = f.t - s.at - lead;
      if (age < 0) {
        this.drawName(f, s, f.t - s.at);
        continue;
      }
      const sway = s.tier >= 1 ? 1 : 0;
      const tiltY = sway * Math.sin(age * 1.7 + 0.6) * 0.34;
      const tiltX = sway * Math.cos(age * 1.3) * 0.14;
      const sweep = s.tier >= 1 && age < 1.1 ? age / 1.1 : -1;
      this.card(s, f, 1, 22 + s.tier * 6, tiltY, tiltX, sweep);
    }
  }

  private card(s: Sticker, f: Frame, alpha: number, lift: number, tiltY: number, tiltX: number, sweep: number): void {
    if (!this.program || s.w <= 0) return;
    const h = s.w * ASPECT;
    const inset = s.w * 0.04;
    this.shapes.box(s.x - s.w / 2 + inset, s.y - h / 2 + inset + lift * 0.7, s.w - inset * 2, h - inset * 2, 10, NONE, alpha, NONE, SHADOW, lift + 14, 0, -1, f.scale);
    s.art.textures[0].bind(0);
    s.mask.textures[0].bind(1);
    this.program
      .use()
      .v2("u_res", 1080, 1920)
      .v4("u_card", s.x, s.y, s.w, h)
      .v3("u_pose", s.turn, tiltY, tiltX)
      .i("u_art", 0)
      .i("u_mask", 1)
      .f("u_foil", (RARITIES[s.tier] as Rarity).foil)
      .f("u_time", f.t + s.painted)
      .v2("u_look", alpha, sweep);
    this.ctx.quad.draw();
  }

  /** A takeover's name, each letter slammed on in turn. */
  private drawName(f: Frame, s: Sticker, age: number): void {
    if (this.bannerFor !== s) return;
    const b = this.banner;
    const tex = b.textures[0];
    const n = this.letters;
    const y = 520;
    const out = Math.max(0, (age - (this.lead() - 0.18)) / 0.18);
    for (let i = 0; i < n; i++) {
      const p = (age - TAKEOVER_LEAD_S - i * LETTER_S) / 0.16;
      if (p <= 0) continue;
      const q = Math.min(1, p);
      const k = 1 + 1.4 * (1 - q) ** 3;
      const u = i / n;
      const w = b.width / n;
      const x = b.x + u * b.width;
      const cx = x + w / 2;
      const cy = y + b.height / 2;
      this.shapes.texture(tex, u, 0, 1 / n, 1, cx - (w * k) / 2, cy - (b.height * k) / 2 - out * 300, w * k, b.height * k, Math.min(1, q * 2) * (1 - out));
    }
    void f;
  }

  /** The name in one letter per cell, each filling it: gold on nothing. */
  private paintBanner(s: Sticker): void {
    const name = [...truncate(s.name, 14).toUpperCase()];
    this.bannerFor = s;
    this.letters = Math.max(1, name.length);
    const width = 1040;
    const cell = width / this.letters;
    const height = Math.max(230, Math.min(560, cell * 2.1));
    this.banner.x = 20;
    this.banner.draw(width, height, this.scale, (ctx) => {
      name.forEach((letter, i) => {
        // setLine draws from the letter's own baseline.
        const g = ctx.createLinearGradient(0, -height * 0.7, 0, 0);
        g.addColorStop(0, "#FFF7C9");
        g.addColorStop(0.34, "#FFC52E");
        g.addColorStop(0.5, "#A8600A");
        g.addColorStop(0.54, "#FFE58A");
        g.addColorStop(1, "#E08A00");
        const x = i * cell + cell * 0.04;
        const w = cell * 0.92;
        ctx.save();
        ctx.translate(0, height * 0.02);
        setLine(ctx, letter, x + 5, height * 0.16 + 9, w, height * 0.7, BLACK);
        setLine(ctx, letter, x, height * 0.16, w, height * 0.7, g);
        ctx.restore();
      });
    });
  }

  /** The sticker: a white die-cut edge, the gift, its rarity, what it cost, and the name across the bottom. */
  private paint(s: Sticker): void {
    const rarity = RARITIES[s.tier] as Rarity;
    const icon = giftIcon(s.gift);
    const [a, b] = ICON_INKS[icon];
    const seed = s.painted;
    const pad = 14;
    const w = ART_W - pad * 2;
    const h = ART_H - pad * 2;
    const border = 22;
    // Printed no bigger than it's ever shown.
    const scale = Math.min(this.scale, (this.scale * (rarity.width * 1.05)) / ART_W);
    const nameH = 150;
    const inner = { x: pad + border, y: pad + border, w: w - border * 2, h: h - border * 2 };
    const picture = inner.h - nameH;
    const foil = rarity.foil > 0;
    const body = (ctx: Canvas2D) => sheetPath(ctx, pad, pad, w, h, seed, 2, 160);
    s.art.draw(ART_W, ART_H, scale, (ctx) => {
      ctx.fillStyle = WHITE;
      body(ctx);
      ctx.fill();
      const back = ctx.createLinearGradient(0, inner.y, 0, inner.y + picture);
      // Foil shows through pale ink; paper gets the full color.
      back.addColorStop(0, foil ? "#FFFFFF" : a);
      back.addColorStop(1, foil ? (s.tier === 1 ? a : "#FFFFFF") : b);
      ctx.fillStyle = back;
      ctx.fillRect(inner.x, inner.y, inner.w, picture);
      const cx = inner.x + inner.w * 0.5;
      const cy = inner.y + picture * 0.53;
      // Rays behind the gift.
      ctx.save();
      ctx.beginPath();
      ctx.rect(inner.x, inner.y, inner.w, picture);
      ctx.clip();
      ctx.fillStyle = foil ? "rgba(21,17,14,0.13)" : "rgba(255,255,255,0.22)";
      for (let i = 0; i < 14; i++) {
        const t0 = (i / 14) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(t0) * 700, cy + Math.sin(t0) * 700);
        ctx.lineTo(cx + Math.cos(t0 + 0.22) * 700, cy + Math.sin(t0 + 0.22) * 700);
        ctx.fill();
      }
      ctx.restore();
      if (!foil) halftone(ctx, inner.x, inner.y, inner.w, picture, "rgba(21,17,14,0.35)", 0.45, 1.5, 15);
      drawIcon(ctx, icon, cx, cy, picture * 0.95);
      // Rarity, top left; the price, top right.
      if (s.tier > 0) {
        ctx.font = slim(40);
        const lw = measureText(slim(40), rarity.label) + 28;
        ctx.fillStyle = BLACK;
        ctx.fillRect(inner.x, inner.y, lw, 56);
        ctx.fillStyle = WHITE;
        ctx.fillText(rarity.label, inner.x + 14, inner.y + 43);
      }
      if (s.debut) {
        const y = inner.y + (s.tier > 0 ? 62 : 0);
        const text = "1º PRESENTE";
        ctx.font = slim(44);
        ctx.fillStyle = RED;
        ctx.fillRect(inner.x, y, measureText(slim(44), text) + 30, 62);
        ctx.fillStyle = WHITE;
        ctx.fillText(text, inner.x + 15, y + 47);
      }
      const price = formatCount(s.diamonds);
      const pf = fat(46);
      const pw = measureText(pf, price) + 72;
      ctx.fillStyle = BLACK;
      ctx.fillRect(inner.x + inner.w - pw, inner.y, pw, 62);
      diamond(ctx, inner.x + inner.w - pw + 30, inner.y + 32, 36, YELLOW);
      ctx.font = pf;
      ctx.fillStyle = YELLOW;
      ctx.fillText(price, inner.x + inner.w - pw + 54, inner.y + 48);
      // The name: the biggest thing on it.
      ctx.fillStyle = BLACK;
      ctx.fillRect(inner.x, inner.y + picture, inner.w, nameH);
      setLine(ctx, truncate(s.name, 22).toUpperCase(), inner.x + 18, inner.y + picture + 19, inner.w - 36, nameH - 38, s.tier >= 3 ? "#FFE58A" : WHITE);
      if (s.count > 1) {
        const text = `×${s.count}`;
        const r = 84;
        const bx = inner.x + 96;
        const by = inner.y + picture - 74;
        ctx.fillStyle = RED;
        burstPath(ctx, bx, by, r * 1.25, r, 13, 0.2, seed);
        ctx.fill();
        ctx.font = fat(text.length > 3 ? 54 : 68);
        ctx.textAlign = "center";
        ctx.fillStyle = WHITE;
        ctx.fillText(text, bx, by + 24);
        ctx.textAlign = "left";
      }
    });
    s.mask.draw(ART_W, ART_H, scale * 0.5, (ctx) => {
      if (!foil) return;
      ctx.fillStyle = "#F00";
      body(ctx);
      ctx.fill();
      // Silver only frames the picture; from holographic up the picture is foil too. What must be read stays ink.
      ctx.fillStyle = "#000";
      if (s.tier === 1) ctx.fillRect(inner.x, inner.y, inner.w, picture);
      ctx.fillRect(inner.x, inner.y + picture, inner.w, nameH);
      ctx.fillRect(inner.x, inner.y, measureText(slim(40), rarity.label) + 28, 56);
      if (s.debut) ctx.fillRect(inner.x, inner.y + (s.tier > 0 ? 62 : 0), measureText(slim(44), "1º PRESENTE") + 30, 62);
      const priceW = measureText(fat(46), formatCount(s.diamonds)) + 72;
      ctx.fillRect(inner.x + inner.w - priceW, inner.y, priceW, 62);
      if (s.tier >= 2) {
        ctx.beginPath();
        ctx.ellipse(inner.x + inner.w * 0.5, inner.y + picture * 0.53, picture * 0.42, picture * 0.42, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fill();
      }
    });
  }
}

/** The gold of the wall's paint and lights while a big one holds it. */
export const GOLD_LIGHT: Rgb = hexToRgb("#FFC52E");
