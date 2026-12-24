import type { GameScene } from "@tik-live/shared";
import { SpringVector, SPRINGS } from "../anim/spring";
import { hexToRgb, type Rgb } from "../color";
import type { Frame, Layer, StageContext } from "../stage/layer";
import { BLACK, RED, WHITE } from "../text/kit";
import { Board } from "./board";
import { header } from "./boards/common";
import { fastest, fastestLive, scramble, scrambleLive } from "./boards/words";
import { math, mathLive, number, numberLive } from "./boards/numbers";
import { podium, podiumLive, scoreboard } from "./boards/podium";
import { heldLabel, potato, potatoLive } from "./boards/potato";
import { poll, pollLive, trivia, triviaLive, trueFalse, trueFalseLive } from "./boards/quiz";
import { riddle, riddleLive } from "./boards/riddle";
import { tug, tugLive } from "./boards/tug";
import { deadlineFor, heldSeconds, isRound, PALETTES, sceneChange, secondsLeft, staticKey, timerFraction } from "./model";

/** The rings in the last five seconds, and while a potato is about to go. */
const ALARM: Rgb = [1, 0.12, 0.06];

/**
 * Game scenes (ADR-0023, ADR-0052). Each game is a different printed thing
 * pasted on the paredão, with its own moment at the reveal (game/boards).
 * This layer keeps the round: which board is up, when it leaves, the clock,
 * and what the wall does along with it.
 */
export class GameLayer implements Layer {
  /** The scene palette (primary, secondary, background) the wall blends toward. */
  readonly colors = new SpringVector([0, 0, 0, 0, 0, 0, 0, 0, 0], SPRINGS.gentle);
  private readonly board: Board;
  private scene: GameScene | null = null;
  private next: GameScene | null = null;
  private leaving = false;
  private key = "";
  private deadline: number | null = null;
  private lastSecond = -1;
  /** The potato: since when the holder has had it (local seconds), and the second last shown. */
  private heldSince: number | null = null;
  private heldSecond = -1;
  /** The kick the wall gets when paper is slammed on it. */
  private kick = 0;
  private scale = 1;
  private started = false;

  constructor(ctx: StageContext) {
    this.board = new Board(ctx);
  }

  /** Shows a scene, updates the one on screen in place, or (null) leaves. */
  set(scene: GameScene | null, now: number, scale: number): void {
    this.scale = scale;
    this.board.scale = scale;
    this.board.now = now;
    const change = sceneChange(this.leaving ? this.next : this.scene, scene);
    if (change === "none") return;
    if (change === "exit") {
      this.next = null;
      this.leave(now);
      return;
    }
    if (!this.leaving && (change === "enter" || change === "update")) {
      this.show(scene as GameScene, now, change === "enter");
      return;
    }
    // A new round or game: the current board comes down first.
    this.next = scene;
    if (this.scene) this.leave(now);
    else this.show(scene as GameScene, now, true);
  }

  private leave(now: number): void {
    this.leaving = true;
    this.board.leave(now);
  }

  update(dt: number, f: Frame): void {
    const t = f.t;
    this.colors.step(dt);
    if (this.leaving && this.board.gone(t)) {
      this.leaving = false;
      const next = this.next;
      this.next = null;
      this.board.now = t;
      if (next) this.show(next, t, true);
      else this.scene = null;
    }
    this.kick *= Math.exp(-dt * 9);
    const scene = this.scene;
    if (scene) {
      const open = isRound(scene) && scene.phase === "open";
      if (open && this.deadline !== null) this.tick(t);
      if (open && scene.kind === "potato" && this.heldSince !== null) {
        const held = heldSeconds(t, this.heldSince);
        if (held !== this.heldSecond) {
          this.heldSecond = held;
          this.board.now = t;
          heldLabel(this.board, held);
        }
      }
      this.board.update(dt, t);
      this.kick = Math.min(2.2, this.kick + this.board.thump * 0.7);
      if (open && !this.leaving) {
        // The wall counts down too: red rings, and a thump a second.
        let alarm = 0;
        if (scene.kind === "potato") alarm = Math.max(0, this.board.value("heat").value) * (0.6 + 0.4 * Math.sin(t * (4 + 10 * scene.heat)));
        else if (this.deadline !== null && this.lastSecond >= 0 && this.lastSecond <= 5) alarm = 0.35 + 0.65 * Math.max(0, (this.deadline - t) % 1);
        if (alarm > 0) {
          for (let i = 0; i < 3; i++) f.led[i] = (f.led[i] as number) + ((ALARM[i] as number) - (f.led[i] as number)) * Math.min(1, 0.35 + alarm);
          f.ledLevel = Math.max(f.ledLevel, 0.35 + 0.65 * alarm);
        }
      }
    }
    f.push = Math.min(2.2, f.push + this.kick);
  }

  /** A new second on the clock. */
  private tick(t: number): void {
    const second = secondsLeft(t, this.deadline as number);
    if (second === this.lastSecond) return;
    this.lastSecond = second;
    const last = second <= 5;
    this.board.now = t;
    this.board.say("clock", String(second), "", { size: 54, face: "fat", ink: last ? WHITE : BLACK, paper: last ? RED : WHITE });
    if (last && second > 0) this.kick = Math.min(2.2, this.kick + 0.6);
  }

  draw(): void {
    if (this.scene) this.board.draw();
  }

  repaint(scale: number): void {
    this.scale = scale;
    this.board.repaint(scale);
  }

  // ---- state ------------------------------------------------------------------

  private readonly clock = (): number => {
    const scene = this.scene;
    return scene && isRound(scene) && this.deadline !== null ? timerFraction(this.board.now, this.deadline, scene.durationMs) : 0;
  };

  private readonly seconds = (): number => (this.lastSecond < 0 ? 99 : this.lastSecond);

  private show(scene: GameScene, now: number, fresh: boolean): void {
    const previous = fresh ? null : this.scene;
    this.scene = scene;
    const palette = PALETTES[scene.kind];
    const target = [...hexToRgb(palette.primary), ...hexToRgb(palette.secondary), ...hexToRgb(palette.background)];
    if (!this.started) this.colors.snap(target);
    else this.colors.setTarget(target);
    this.started = true;
    if (fresh) {
      this.board.reset(now);
      this.deadline = null;
      this.lastSecond = -1;
      this.key = "";
      this.heldSince = null;
      this.heldSecond = -1;
    }
    // A hot potato's fuse is secret: no countdown.
    if (isRound(scene)) this.deadline = scene.phase === "open" && scene.durationMs > 0 ? deadlineFor(this.deadline, now, scene.remainingMs) : null;
    if (scene.kind === "potato") {
      const before = previous?.kind === "potato" ? previous.holder : null;
      if (scene.holder === null || scene.phase !== "open") this.heldSince = null;
      else {
        const since = now - scene.heldMs / 1000;
        // Re-sends for the same holder keep the count steady.
        if (this.heldSince === null || before !== scene.holder || Math.abs(since - this.heldSince) > 0.6) this.heldSince = since;
      }
      this.heldSecond = this.heldSince === null ? -1 : heldSeconds(now, this.heldSince);
    }
    const key = staticKey(scene) + (scene.kind === "number" ? String(scene.last !== null) : "");
    if (key !== this.key) {
      this.key = key;
      this.board.layout(() => this.build(scene, palette.accent));
    }
    this.live(scene);
    if (fresh && this.deadline !== null) this.tick(now);
  }

  private build(scene: GameScene, accent: string): void {
    const b = this.board;
    switch (scene.kind) {
      case "trivia":
        trivia(b, scene);
        break;
      case "poll":
        poll(b, scene);
        break;
      case "scramble":
        scramble(b, scene);
        break;
      case "number":
        number(b, scene);
        break;
      case "truefalse":
        trueFalse(b, scene);
        break;
      case "math":
        math(b, scene);
        break;
      case "riddle":
        riddle(b, scene);
        break;
      case "fastest":
        fastest(b, scene);
        break;
      case "tug":
        tug(b, scene);
        break;
      case "potato":
        potato(b, scene);
        break;
      case "scoreboard":
        scoreboard(b, scene);
        break;
      case "podium":
        podium(b, scene);
        break;
    }
    // On top: the clock swells over the board at the end.
    if (isRound(scene)) header(b, scene, accent, this.clock, this.seconds);
  }

  /** Live values: labels and spring targets, no repaint of the board. */
  private live(scene: GameScene): void {
    const b = this.board;
    switch (scene.kind) {
      case "trivia":
        triviaLive(b, scene);
        break;
      case "poll":
        pollLive(b, scene);
        break;
      case "scramble":
        scrambleLive(b, scene);
        break;
      case "number":
        numberLive(b, scene);
        break;
      case "truefalse":
        trueFalseLive(b, scene);
        break;
      case "math":
        mathLive(b, scene);
        break;
      case "riddle":
        riddleLive(b, scene);
        break;
      case "fastest":
        fastestLive(b, scene);
        break;
      case "tug":
        tugLive(b, scene);
        break;
      case "potato":
        potatoLive(b, scene, Math.max(0, this.heldSecond));
        break;
      case "scoreboard":
        break;
      case "podium":
        podiumLive(b, scene);
        break;
    }
  }
}
