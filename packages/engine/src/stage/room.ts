import type { RoomEvent, RoomView } from "@tik-live/shared";
import { BLACK, paper, shrinkToFit, slim, WHITE } from "../text/kit";
import { drawThing, type Thing } from "../text/room-art";
import { measureWith, TextSprite } from "../text/sprites";
import type { CharacterLayer, Move } from "./character";
import type { FxLayer } from "./fx";
import type { Frame, Layer, StageContext } from "./layer";

/** How each event's word lands: thrown in an arc, or popping up around the host. */
type Way = "throw" | "drop" | "rise" | "stamp";
interface Shot {
  thing: Thing;
  way: Way;
  size: number;
  /** Seconds it stays once it's there. */
  stays: number;
}
const SHOTS: Partial<Record<RoomEvent, readonly Shot[]>> = {
  tomatada: [{ thing: "tomato", way: "throw", size: 118, stays: 0 }],
  copa: [{ thing: "ball", way: "throw", size: 124, stays: 0 }],
  assombrada: [{ thing: "ghost", way: "rise", size: 190, stays: 1 }],
  tribunal: [
    { thing: "stamp0", way: "stamp", size: 250, stays: 2.2 },
    { thing: "stamp1", way: "stamp", size: 250, stays: 2.2 },
  ],
  baile: [{ thing: "speaker", way: "rise", size: 170, stays: 0.7 }],
  obedece: Array.from({ length: 3 }, () => ({ thing: "hand", way: "drop", size: 180, stays: 0.8 }) as const),
  pane: [{ thing: "bolt", way: "drop", size: 210, stays: 0.35 }],
  novela: [{ thing: "rose", way: "throw", size: 130, stays: 4 }],
};
const COMMANDS: readonly Move[] = ["jump", "spin", "shake"];

const FLY_S = 0.42;
const POOL = 18;
const GAP_S = 0.09;
/** A splash stays on the host this long, sliding down. */
const SPLASH_S = 2.6;
const TAG_S = 1.6;

interface Flying {
  on: boolean;
  shot: Shot;
  word: number;
  startAt: number;
  fromX: number;
  fromY: number;
  /** Where it lands, in body radii from the host's middle. */
  atX: number;
  atY: number;
  landed: boolean;
}

/**
 * What chat does to the host in the room's event (ADR-0058): each time the
 * event's word is typed, something flies at the host, pops up behind it or
 * makes it move for real. One raster per thing, drawn as many times as it's
 * in the air. Part of the effects chunk.
 */
export class RoomLayer implements Layer {
  private readonly rasters = new Map<Thing, TextSprite>();
  private readonly shots: Flying[] = [];
  private readonly tag: TextSprite;
  private tagText = "";
  private tagUntil = -1;
  private next = 0;
  private lastStart = 0;
  private side = 1;
  private scale = 1;
  private event: RoomEvent | null = null;
  private until = -1;
  private fall = 0;
  private t = 0;

  constructor(
    private readonly ctx: StageContext,
    private readonly character: CharacterLayer,
    private readonly fx: FxLayer,
    private readonly random: () => number,
  ) {
    this.tag = new TextSprite(ctx.gl);
    const idle = (SHOTS.tomatada as readonly Shot[])[0] as Shot;
    for (let i = 0; i < POOL; i++) this.shots.push({ on: false, shot: idle, word: 0, startAt: 0, fromX: 0, fromY: 0, atX: 0, atY: 0, landed: false });
  }

  set(room: RoomView | null, now: number): void {
    this.event = room?.phase === "on" ? room.event : null;
    this.until = room && this.event ? now + room.leftMs / 1000 : -1;
  }

  throw(event: RoomEvent, word: number, n: number, by: string, now: number, scale: number): void {
    const shots = SHOTS[event];
    const shot = shots?.[Math.min(word, shots.length - 1)];
    if (!shot) return;
    this.scale = scale;
    this.raster(shot.thing);
    if (shot.thing === "tomato") this.raster("splat");
    // One body: ten jumps at once is one jump.
    const count = shot.thing === "hand" || shot.thing === "bolt" ? 1 : Math.min(n, 10);
    let start = Math.max(now, Math.min(this.lastStart + GAP_S, now + 0.8));
    for (let i = 0; i < count; i++) {
      const s = this.shots[this.next++ % POOL] as Flying;
      this.side = -this.side;
      s.on = true;
      s.shot = shot;
      s.word = word;
      s.landed = false;
      s.startAt = start;
      const spread = this.random() - 0.5;
      if (shot.way === "throw") {
        s.fromX = 540 + this.side * (420 + this.random() * 160);
        s.fromY = 1240 + this.random() * 80;
        const rose = shot.thing === "rose";
        s.atX = rose ? this.side * (0.3 + this.random() * 0.8) : spread * 1.3;
        s.atY = rose ? 0.82 : (this.random() - 0.4) * 1.1;
      } else if (shot.way === "stamp") {
        s.atX = this.side * (0.4 + this.random() * 0.45);
        // Clear of its eyes, and of the cards on both sides.
        s.atY = 0.4 + this.random() * 0.6;
      } else if (shot.way === "rise") {
        s.atX = this.side * (0.95 + this.random() * 0.5);
        s.atY = 0.72 + spread * 0.2;
      } else {
        s.atX = shot.thing === "bolt" ? spread * 0.5 : 0;
        s.atY = -1.25;
      }
      this.lastStart = start;
      start += GAP_S;
    }
    if (by) this.sign(by, now);
  }

  update(dt: number, f: Frame): void {
    const t = (this.t = f.t);
    this.scale = f.scale;
    const { event } = this;
    if (event && t < this.until) {
      if (event === "assombrada" || event === "tribunal") f.spotlight = Math.max(f.spotlight, 0.7);
      if (event === "copa") f.party = Math.max(f.party, 0.5);
      if (event === "novela" && t >= this.fall) {
        this.fall = t + 6;
        this.fx.play("hearts", 0.5, t);
      }
      if (event === "pane") {
        // The lights cut out now and then: never a strobe.
        const cut = Math.sin(t * 2.3) + Math.sin(t * 5.1) > 1.5;
        f.ledLevel *= cut ? 0.1 : 0.8;
      }
    }
    for (const s of this.shots) {
      if (!s.on || t < s.startAt) continue;
      const age = t - s.startAt;
      const arrives = s.shot.way === "throw" ? FLY_S : 0.12;
      if (!s.landed && age >= arrives) {
        s.landed = true;
        this.land(s, t, f);
      }
      if (age > arrives + this.stays(s) + 0.3) s.on = false;
    }
    this.tag.opacity.target = t < this.tagUntil ? 1 : 0;
    this.tag.x = f.orbX - this.tag.width / 2;
    this.tag.y = f.orbY + f.orbR * 0.74;
    this.tag.update(dt, t);
  }

  private stays(s: Flying): number {
    return s.shot.thing === "tomato" ? SPLASH_S : s.shot.stays;
  }

  private land(s: Flying, t: number, f: Frame): void {
    const { thing } = s.shot;
    if (thing === "tomato") this.character.kick(-2.4);
    else if (thing === "ball") {
      this.character.kick(-3);
      this.fx.play("confetti", 0.35, t);
    } else if (thing === "ghost") this.character.move("shake", t, 0.8);
    else if (thing === "hand") this.character.move(COMMANDS[s.word] ?? "jump", t, 1.2);
    else if (thing === "bolt") {
      this.character.move("shake", t, 1.4);
      this.character.kick(-4);
      f.flash = Math.max(f.flash, 0.8);
      this.fx.play("sparkles", 0.8, t);
    } else if (thing === "speaker") {
      f.push = 2;
      this.character.kick(-3);
      this.fx.play("notes", 0.4, t);
    } else if (thing === "rose") this.character.kick(-1);
    else this.character.kick(-2);
  }

  draw(f: Frame): void {
    for (const s of this.shots) {
      if (!s.on || this.t < s.startAt) continue;
      const age = this.t - s.startAt;
      const { way, thing } = s.shot;
      // Smaller around the smaller host of a game.
      const size = s.shot.size * Math.max(0.6, f.orbR / 165);
      const x = f.orbX + s.atX * f.orbR;
      const y = f.orbY + s.atY * f.orbR;
      if (way === "throw") {
        if (age < FLY_S) {
          const p = age / FLY_S;
          this.sprite(thing, s.fromX + (x - s.fromX) * p, s.fromY + (y - s.fromY) * p - Math.sin(p * Math.PI) * 170, size * (1.5 - 0.5 * p), 1);
          continue;
        }
        const after = age - FLY_S;
        if (thing === "tomato") this.sprite("splat", x, y + Math.max(0, after - 0.5) * 26, size * 1.25 * Math.min(1, 0.6 + after * 5), Math.min(1, (SPLASH_S - after) * 2));
        // The ball comes off the host and goes up and away.
        else if (thing === "ball") this.sprite(thing, x + s.atX * 900 * after, y - 700 * after + 900 * after * after, size, 1 - after / 0.3);
        else this.sprite(thing, x, y, size, Math.min(1, (s.shot.stays - after) * 2));
        continue;
      }
      const stays = s.shot.stays + 0.12;
      const out = Math.min(1, Math.max(0, (stays + 0.25 - age) * 4));
      if (way === "stamp") this.sprite(thing, x, y, size * (1 + Math.max(0, 0.12 - age) * 9), Math.min(out, age * 14));
      else if (way === "rise") this.sprite(thing, x, y - Math.min(1, age / 0.25) * 46 + 46, size, Math.min(out, age * 8));
      else this.sprite(thing, x, y - Math.max(0, 0.12 - age) * 900 + Math.sin(age * 16) * 8, size, Math.min(out, age * 14));
    }
    this.ctx.drawSprite(this.tag);
  }

  repaint(scale: number): void {
    this.scale = scale;
    for (const [thing, sprite] of this.rasters) this.paint(thing, sprite);
    if (this.tagText) this.paintTag();
  }

  private sprite(thing: Thing, x: number, y: number, size: number, opacity: number): void {
    const sprite = this.rasters.get(thing);
    if (!sprite || opacity <= 0) return;
    sprite.opacity.snap(opacity);
    sprite.width = sprite.height = size * BOX;
    sprite.x = x - sprite.width / 2;
    sprite.y = y - sprite.height / 2;
    this.ctx.drawSprite(sprite);
  }

  private raster(thing: Thing): void {
    if (this.rasters.has(thing)) return;
    const sprite = new TextSprite(this.ctx.gl);
    this.rasters.set(thing, sprite);
    this.paint(thing, sprite);
  }

  private paint(thing: Thing, sprite: TextSprite): void {
    sprite.draw(200 * BOX, 200 * BOX, this.scale, (ctx) => drawThing(ctx, thing, 100 * BOX, 100 * BOX, 200));
  }

  /** Who threw it, under the host's face. */
  private sign(by: string, now: number): void {
    this.tagUntil = now + TAG_S;
    if (by === this.tagText) return;
    this.tagText = by;
    this.paintTag();
    this.tag.pop(1.3);
  }

  private paintTag(): void {
    const shown = shrinkToFit(this.tagText, slim, 44, 34, 380);
    const width = measureWith(shown.font)(shown.text) + 36;
    this.tag.draw(width + 16, 78, this.scale, (ctx) => {
      paper(ctx, 8, 6, width, 62, WHITE, { seed: 161, flat: true });
      ctx.font = shown.font;
      ctx.fillStyle = BLACK;
      ctx.fillText(shown.text, 26, 53);
    });
  }
}

/** Room around the drawing in its raster, for its outline. */
const BOX = 1.1;
