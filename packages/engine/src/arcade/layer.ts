import { GIFT_LADDER, type ArcadeEvent, type ArcadeKind, type ArcadeState, type Effect, type Emotion, type Garcom, type LikeRaceView, type Sound } from "@tik-live/shared";
import { SpringVector, SPRINGS } from "../anim/spring";
import { hexToRgb } from "../color";
import type { Frame, Layer, StageContext } from "../stage/layer";
import { paintPanel, place } from "../text/kit";
import { TextSprite } from "../text/sprites";
import { paintBackdrop, paintSprites } from "./art";
import { ArcadeClock } from "./clock";
import { EACH, MENU, MENU_PAGES, MENU_STEPS, paintEach, paintMenu, paintRace, RACE, paintOver, paintReady, paintScore, paintSlip, paintTag, paintTitle, POSTER, SCORE, SLIP, TITLE } from "./panels";
import { Atlas, Pen } from "./pen";
import { cellX, cellY, drawWorld, eachDish, WORLD, type View } from "./worlds";

/** The wall behind each game: its light, its other light, its paint. */
const WALLS: Record<ArcadeKind, [string, string, string]> = {
  garcom: ["#FFDD00", "#FF7A1A", "#1C4BA0"],
  pinguim: ["#6FD6FF", "#FFFDF6", "#0E5E94"],
  lava: ["#FF7A1A", "#FFDD00", "#7A1E2E"],
  capivara: ["#00C46A", "#FFDD00", "#3B6B3A"],
  goleiro: ["#00C46A", "#FFFDF6", "#137A43"],
};
/** Each page of the gift ladder is up this long; the step someone just sent lights up, on its page. */
const PAGE_S = 5;
const LIT_S = 1.8;
const PIECES = 120;
const SLIPS = 2;
const SLIP_S = 2.4;
/** The room's goal gets tense from here on. */
const CLOSE = 0.8;
const TAGS = 14;
const TAG_W = 250;
const TAG_H = 42;

interface Piece {
  sprite: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  spin: number;
  scale: number;
  grow: number;
  life: number;
  gravity: number;
}

export interface ArcadeHooks {
  sound(sound: Sound): void;
  /** The host's own face, when it isn't busy talking. */
  feel(emotion: Emotion, seconds: number): void;
  effect(effect: Effect, intensity: number): void;
}

/**
 * The robot's games on stage (ADR-0053). Between the host's face and the
 * caption: the world it plays in, its score, and what every gift does to it.
 * The game itself runs right here, from the server's state (see `ArcadeClock`).
 */
export class ArcadeLayer implements Layer {
  /** Like a game scene's: what the wall and its lights blend toward. */
  readonly colors = new SpringVector([0, 0, 0, 0, 0, 0, 0, 0, 0], SPRINGS.gentle);
  private readonly clock = new ArcadeClock();
  private readonly atlas: Atlas;
  private readonly pen: Pen;
  private readonly tagAtlas: Atlas;
  private readonly tagPen: Pen;
  /** Names painted in each tag's spot, and when each was last used. */
  private readonly tagNames: string[] = new Array<string>(TAGS).fill("");
  private readonly tagUsed: number[] = new Array<number>(TAGS).fill(-1);
  private readonly backdrop: TextSprite;
  private readonly title: TextSprite;
  private readonly score: TextSprite;
  private readonly menu: TextSprite;
  private readonly poster: TextSprite;
  private readonly raceText: TextSprite;
  private readonly each: TextSprite;
  private race: LikeRaceView | null = null;
  /** How full the room's bar is drawn, and since when it's been close. */
  private full = 0;
  private closeAt = -1;
  private readonly slips: Array<{ sprite: TextSprite; until: number }> = [];
  private nextSlip = 0;
  private readonly pieces: Piece[] = [];
  private nextPiece = 0;
  /** Over the HUD: the like race takes the top liker's strip while the robot plays. */
  readonly top: Layer = {
    update: () => {},
    draw: (f) => {
      if (this.race && this.clock.state && !this.covered && f.game > 0.6) this.ctx.drawSprite(this.each);
    },
  };
  private readonly view: View = { t: 0, dt: 0, cam: 0, zoom: 1, fresh: true, tag: (name, x, y, scale = 1) => this.tag(name, x, y, scale) };

  private scale = 1;
  private on = false;
  private covered = false;
  private sounds = true;
  private loggedAt = -1;
  private keys = { backdrop: "", title: "", score: "", menu: "", poster: "" };
  private raceKey = "";
  private eachKey = "";
  private shake = 0;
  private fight = 0.5;
  private page = 0;
  private pageAt = 0;
  private lit = -1;
  private litAt = -1;

  constructor(
    private readonly ctx: StageContext,
    private readonly hooks: ArcadeHooks,
  ) {
    this.atlas = new Atlas(ctx, 2048);
    paintSprites(this.atlas);
    this.atlas.upload();
    this.pen = new Pen(ctx, this.atlas);
    this.tagAtlas = new Atlas(ctx, 768);
    for (let i = 0; i < TAGS; i++) this.tagAtlas.add(`tag-${i}`, TAG_W, TAG_H, () => {});
    this.tagAtlas.upload();
    this.tagPen = new Pen(ctx, this.tagAtlas);
    const sprite = () => new TextSprite(ctx.gl);
    this.backdrop = sprite();
    this.title = sprite();
    this.score = sprite();
    this.menu = sprite();
    this.poster = sprite();
    this.raceText = sprite();
    this.each = sprite();
    for (let i = 0; i < SLIPS; i++) this.slips.push({ sprite: sprite(), until: -1 });
    for (let i = 0; i < PIECES; i++) this.pieces.push({ sprite: "", x: 0, y: 0, vx: 0, vy: 0, turn: 0, spin: 0, scale: 1, grow: 0, life: 0, gravity: 0 });
  }

  set(state: ArcadeState | null, now: number, scale: number): void {
    this.scale = scale;
    if (state && !this.on) {
      this.view.fresh = true;
      this.loggedAt = state.log.at(-1)?.at ?? -1;
      this.colors.snap(wall(state.kind));
    }
    this.on = state !== null;
    this.clock.set(state, now);
  }

  /** How close likes are to wrecking the game. */
  setRace(race: LikeRaceView | null): void {
    this.race = race;
  }

  setSounds(on: boolean): void {
    this.sounds = on;
  }

  /** A bill about a run is up: what lands on the stage meanwhile leaves it in view. */
  get posting(): boolean {
    return this.clock.state !== null && this.clock.state.phase !== "play";
  }

  /** A chat minigame is on the board: the robot waits underneath. */
  cover(covered: boolean): void {
    this.covered = covered;
  }

  repaint(scale: number): void {
    this.scale = scale;
    this.keys = { backdrop: "", title: "", score: "", menu: "", poster: "" };
    this.tagNames.fill("");
    this.raceKey = this.eachKey = "";
  }

  update(dt: number, f: Frame): void {
    const { view } = this;
    view.t = f.t;
    view.dt = dt;
    this.colors.step(dt);
    this.clock.advance(f.t, this.happened);
    const s = this.clock.state;
    if (!s) return;
    this.callOut(s, f.t);
    this.turnPage(f.t);
    this.paint(s);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    const wide = this.shake * this.shake * 26;
    this.pen.dx = this.tagPen.dx = Math.sin(f.t * 71) * wide;
    this.pen.dy = this.tagPen.dy = Math.cos(f.t * 57) * wide;
    f.push = Math.max(f.push, this.shake);
    const total = s.fight.hurt + s.fight.help;
    const lean = total > 0 ? s.fight.hurt / total : 0.5;
    this.fight += (Math.max(0.08, Math.min(0.92, lean)) - this.fight) * Math.min(1, dt * 5);
    for (const piece of this.pieces) {
      if (piece.life <= 0) continue;
      piece.life -= dt;
      piece.vy += piece.gravity * dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.turn += piece.spin * dt;
      piece.scale = Math.max(0.01, piece.scale + piece.grow * dt);
      // What falls bounces once or twice on the floor.
      if (piece.gravity > 0 && s.kind === "garcom" && piece.y > WORLD.ground - 12 && piece.vy > 0) {
        piece.vy *= -0.38;
        piece.vx *= 0.7;
        piece.spin *= 0.6;
        piece.y = WORLD.ground - 12;
      }
    }
    for (const sprite of [this.title, this.score, this.menu, this.poster, this.backdrop, this.raceText, this.each]) sprite.update(dt, f.t);
    this.runRace(s, dt, f.t);
    for (const slip of this.slips) {
      if (slip.until > 0 && f.t > slip.until) {
        slip.sprite.opacity.target = 0;
        slip.sprite.offsetX.target = -120;
        slip.until = -1;
      }
      slip.sprite.update(dt, f.t);
    }
  }

  draw(f: Frame): void {
    const s = this.clock.state;
    if (!s || this.covered || f.game < 0.05) return;
    const { gl } = this.ctx.gl;
    const { ctx } = this;
    const px = f.scale;
    const window = (top: number, bottom: number) => {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, Math.round((1920 - bottom) * px), Math.ceil(1080 * px), Math.round((bottom - top) * px));
    };
    window(WORLD.top, WORLD.bottom);
    ctx.drawSprite(this.backdrop);
    drawWorld(this.pen, s, this.view);
    for (const p of this.pieces) if (p.life > 0) this.pen.put(p.sprite, p.x, p.y, p.scale, p.scale, p.turn, Math.min(1, p.life * 4));
    this.pen.flush();
    this.tagPen.flush();
    this.view.fresh = false;
    gl.disable(gl.SCISSOR_TEST);
    // A black frame top and bottom, and the tug between the two sides.
    this.pen.fill("solid-black", 0, WORLD.top - 8, 1080, 9);
    this.pen.fill("solid-black", 0, WORLD.bottom - 1, 1080, 18);
    const cut = 1080 * this.fight;
    this.pen.fill("solid-red", 0, WORLD.bottom + 3, cut - 4, 11);
    this.pen.fill("solid-green", cut + 4, WORLD.bottom + 3, 1080 - cut, 11);
    this.pen.flush();
    if (this.race) this.drawRace(f.t);
    ctx.drawSprite(this.menu);
    ctx.drawSprite(this.title);
    ctx.drawSprite(this.score);
    ctx.drawSprite(this.poster);
    for (const slip of this.slips) ctx.drawSprite(slip.sprite);
  }

  // ---- what happens ---------------------------------------------------------------

  private readonly happened = (events: readonly ArcadeEvent[], s: ArcadeState): void => {
    for (const event of events) {
      switch (event.type) {
        case "run":
          this.play("start");
          break;
        case "bump":
          this.shake = Math.max(this.shake, event.big ? 0.75 : 0.25);
          if (s.kind === "goleiro") {
            this.burst(event.x, WORLD.ground - event.y, event.big ? 1 : 0.5);
            this.play(event.big ? "fail" : "pop");
          } else if (s.kind === "lava") this.spray("rock", event.x, WORLD.ground - 260, 7, 420);
          else if (s.kind === "capivara") this.burst(event.x, WORLD.ground - 160, 1);
          break;
        case "close":
          this.hooks.feel("surprised", 1.2);
          break;
        case "record":
          this.play("levelup");
          this.hooks.feel("proud", 3);
          this.hooks.effect("confetti", 1.2);
          break;
        case "over":
          this.wreck(s);
          this.play("fail");
          this.hooks.feel(event.record ? "proud" : event.by ? "pout" : "sad", 5);
          if (event.record) this.hooks.effect("fireworks", 1.5);
          break;
        default:
          break;
      }
    }
  };

  /** New lines in the state's log: a slip with the name slams on, and the sender's side reacts. */
  private callOut(s: ArcadeState, now: number): void {
    // A state from before the log was cut, or a new run.
    if (s.log.length === 0) this.loggedAt = Math.min(this.loggedAt, s.tick);
    for (const hit of s.log) {
      if (hit.at <= this.loggedAt) continue;
      this.loggedAt = hit.at;
      if (!hit.likes) {
        this.lit = GIFT_LADDER.findIndex((step) => step.side === hit.side && step.tier === hit.tier);
        this.litAt = this.pageAt = now;
        this.page = Math.floor(this.lit / MENU_STEPS);
      }
      // One spot, over the game's own name, so the robot stays in view: a new slip sends the last one off.
      (this.slips[this.nextSlip] as (typeof this.slips)[number]).until = 0.001;
      this.nextSlip = (this.nextSlip + 1) % SLIPS;
      const slip = this.slips[this.nextSlip] as (typeof this.slips)[number];
      const { sprite } = slip;
      paintPanel(sprite, SLIP.w, SLIP.h, this.scale, (ctx) => paintSlip(ctx, s.kind, hit.side, hit.tier, hit.by, hit.likes));
      place(sprite, 24, WORLD.top + 2 + (this.race ? RACE.h : 0));
      sprite.opacity.snap(1);
      sprite.offsetX.snap(-SLIP.w - 60);
      sprite.offsetX.target = 0;
      sprite.pop(1.1 + hit.tier * 0.06);
      slip.until = now + SLIP_S + hit.tier * 0.4;
      this.shake = Math.max(this.shake, hit.side === "hurt" ? 0.18 + hit.tier * 0.2 : 0);
      this.play(hit.side === "help" ? (hit.tier >= 3 ? "levelup" : "chime") : hit.tier >= 3 ? "airhorn" : "whoosh");
      this.hooks.feel(hit.side === "help" ? "love" : hit.tier >= 3 ? "surprised" : hit.tier >= 1 ? "pout" : "confused", 1.6 + hit.tier * 0.4);
    }
  }

  private play(sound: Sound): void {
    if (this.sounds && !this.covered) this.hooks.sound(sound);
  }

  /** The end of a run, by game: dishes everywhere, a splash, a flash of flame. */
  private wreck(s: ArcadeState): void {
    this.shake = 1;
    if (s.kind === "garcom") {
      const g = s.g as unknown as Garcom;
      const way = Math.sign(g.lean) || 1;
      let i = 0;
      eachDish(g, this.view.zoom, (sprite, x, y, turn, scale) => {
        const k = ++i / g.items.length;
        this.piece(sprite, x, y, way * (120 + 620 * k) + Math.sin(i * 7) * 90, -140 - Math.cos(i * 5) * 160, turn, way * (3 + 5 * k), scale, 0, 3.6, 1_900);
      });
      for (let j = 0; j < 26; j++) this.piece("shard", g.x + Math.sin(j * 9) * 260, WORLD.ground - 40, Math.sin(j * 5) * 640, -300 - ((j * 53) % 500), j, j % 2 ? 12 : -9, 0.8, 0, 2.2, 1_700);
    } else if (s.kind === "pinguim") {
      const head = (s.g as { body: number[] }).body[0] as number;
      this.spray("drop", cellX(head), cellY(head), 22, 620);
    } else if (s.kind === "lava") {
      this.spray("flame", (s.g as { x: number }).x, WORLD.ground - 160, 10, 480);
      this.spray("puff", (s.g as { x: number }).x, WORLD.ground - 160, 10, 260);
    } else if (s.kind === "capivara") this.spray("puff", (s.g as { x: number }).x, WORLD.ground - 150, 12, 380);
  }

  private burst(x: number, y: number, scale: number): void {
    this.piece("burst", x, y, 0, 0, x, 0, scale * 0.6, 1.6 * scale, 0.28, 0);
  }

  private spray(sprite: string, x: number, y: number, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const v = speed * (0.5 + ((i * 37) % 50) / 100);
      this.piece(sprite, x, y, Math.cos(a) * v, Math.sin(a) * v - speed * 0.5, a, 4 - (i % 9), 0.6 + (i % 4) * 0.18, 0, 1.1, 1_300);
    }
  }

  private piece(sprite: string, x: number, y: number, vx: number, vy: number, turn: number, spin: number, scale: number, grow: number, life: number, gravity: number): void {
    const p = this.pieces[this.nextPiece] as Piece;
    this.nextPiece = (this.nextPiece + 1) % PIECES;
    p.sprite = sprite;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.turn = turn;
    p.spin = spin;
    p.scale = scale;
    p.grow = grow;
    p.life = life;
    p.gravity = gravity;
  }

  // ---- print ----------------------------------------------------------------------

  /** The ladder is too long for a phone in one go: its pages take turns. */
  private turnPage(t: number): void {
    if (this.lit >= 0 && t - this.litAt > LIT_S) this.lit = -1;
    if (t < this.pageAt) this.pageAt = t;
    if (t - this.pageAt < PAGE_S || this.lit >= 0) return;
    this.pageAt = t;
    this.page = (this.page + 1) % MENU_PAGES;
  }

  /** Repaints whatever changed. */
  private paint(s: ArcadeState): void {
    const { keys, scale } = this;
    const down = WORLD.top + (this.race ? RACE.h : 0);
    const best = s.best[s.kind] ?? 0;
    const backdrop = `${s.kind}|${s.scene}`;
    if (backdrop !== keys.backdrop) {
      keys.backdrop = backdrop;
      const h = WORLD.bottom - WORLD.top;
      this.backdrop.draw(1080, h, scale, (ctx) => paintBackdrop(ctx, s.kind, s.scene, 1080, h, WORLD.ground - WORLD.top - (s.kind === "garcom" ? 4 : 0)));
      this.backdrop.x = 0;
      this.backdrop.y = WORLD.top;
      this.backdrop.opacity.snap(1);
      this.colors.setTarget(wall(s.kind));
      this.view.fresh = true;
    }
    const title = `${s.kind}|${s.mode}|${down}`;
    if (title !== keys.title) {
      keys.title = title;
      paintPanel(this.title, TITLE.w, TITLE.h, scale, (ctx) => paintTitle(ctx, s));
      place(this.title, 28, down + 8);
      this.title.opacity.snap(1);
      this.view.fresh = true;
    }
    const score = `${s.kind}|${s.score}|${best}|${down}`;
    if (score !== keys.score) {
      const up = keys.score.startsWith(`${s.kind}|`) && s.score > 0;
      keys.score = score;
      paintPanel(this.score, SCORE.w, SCORE.h, scale, (ctx) => paintScore(ctx, s.kind, s.score, best));
      place(this.score, 1080 - 28 - SCORE.w, down + 2);
      this.score.opacity.snap(1);
      if (up && s.kind !== "lava") this.score.pop(1.07);
    }
    const menu = `${s.kind}|${this.page}|${this.lit}`;
    if (menu !== keys.menu) {
      keys.menu = menu;
      this.menu.draw(MENU.w, MENU.h, scale, (ctx) => paintMenu(ctx, s.kind, this.page, this.lit));
      this.menu.x = 0;
      this.menu.y = WORLD.bottom + 16;
      this.menu.opacity.snap(1);
    }
    const poster = s.phase === "play" ? "" : `${s.phase}|${s.run}`;
    if (poster !== keys.poster) {
      keys.poster = poster;
      if (!poster) {
        this.poster.opacity.target = 0;
        return;
      }
      if (s.phase === "ready") this.view.fresh = true;
      paintPanel(this.poster, POSTER.w, POSTER.h, scale, (ctx) => (s.phase === "ready" ? paintReady(ctx, s) : paintOver(ctx, s)));
      place(this.poster, (1080 - POSTER.w) / 2, 600);
      this.poster.opacity.snap(1);
      this.poster.pop(s.phase === "ready" ? 1.12 : 1.35);
    }
  }

  /** The likes coming for it: the bar glides, and gets tense when it's close. */
  private runRace(s: ArcadeState, dt: number, t: number): void {
    const { race, scale } = this;
    if (!race) {
      this.raceText.opacity.target = 0;
      this.each.opacity.target = 0;
      this.full = 0;
      return;
    }
    const goal = Math.min(1, race.room.value / race.room.target);
    this.full += (goal - this.full) * Math.min(1, dt * 7);
    const close = goal >= CLOSE;
    if (close && this.closeAt < 0) {
      this.closeAt = t;
      this.hooks.feel("surprised", 2);
      this.play("whoosh");
    } else if (!close) this.closeAt = -1;
    const text = `${s.kind}|${race.room.value}|${race.room.target}|${race.room.tier}`;
    if (text !== this.raceKey) {
      this.raceKey = text;
      paintPanel(this.raceText, RACE.w, RACE.h, scale, (ctx) => paintRace(ctx, s.kind, race.room, close));
      this.raceText.opacity.snap(1);
    }
    // From 80% on it trembles, harder the closer it gets.
    const nerves = close ? (0.3 + ((goal - CLOSE) / (1 - CLOSE)) * 0.7) * 5 : 0;
    place(this.raceText, Math.sin(t * 53) * nerves, WORLD.top + Math.cos(t * 47) * nerves * 0.5);
    // Whoever is closest, and now and then the goal everyone has.
    const { each } = race;
    const show = each.name && t % 9 < 6.5 ? each : { ...each, name: "" };
    const key = `${show.name}|${show.name ? `${show.value}/${show.target}` : show.goal}`;
    if (key !== this.eachKey) {
      this.eachKey = key;
      paintPanel(this.each, EACH.w, EACH.h, scale, (ctx) => paintEach(ctx, show));
      this.each.opacity.snap(1);
    }
    place(this.each, 48, 343);
  }

  private drawRace(t: number): void {
    const beat = this.closeAt >= 0 && Math.sin((t - this.closeAt) * (9 + this.full * 9)) > 0;
    this.pen.fill("solid-black", 0, WORLD.top, 1080, RACE.h);
    this.pen.fill(beat ? "solid-yellow" : "solid-red", 0, WORLD.top + 3, 1080 * this.full, RACE.h - 9);
    this.pen.flush();
    this.ctx.drawSprite(this.raceText);
  }

  private tag(name: string, x: number, y: number, scale: number): void {
    if (!name) return;
    let i = this.tagNames.indexOf(name);
    if (i < 0) {
      // The spot nobody has used for longest.
      i = 0;
      for (let k = 1; k < TAGS; k++) if ((this.tagUsed[k] as number) < (this.tagUsed[i] as number)) i = k;
      this.tagNames[i] = name;
      this.tagAtlas.repaint(`tag-${i}`, (ctx, w, h) => paintTag(ctx, name, w, h));
      this.tagAtlas.upload();
    }
    this.tagUsed[i] = this.view.t;
    this.tagPen.put(TAG_KEYS[i] as string, x, y, scale);
  }
}

const TAG_KEYS = Array.from({ length: TAGS }, (_, i) => `tag-${i}`);

function wall(kind: ArcadeKind): number[] {
  return WALLS[kind].flatMap((hex) => hexToRgb(hex));
}
