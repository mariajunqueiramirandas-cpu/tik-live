import { hexToRgb } from "../color";
import type { Program, RenderTarget } from "../gl/gl";
import { LIGHT_FRAGMENT, RECT_VERTEX, SPEAKER_FRAGMENT, WALL_FRAGMENT } from "../gl/shaders";
import { TextSprite } from "../text/sprites";
import type { Frame, Layer, StageContext } from "./layer";
import { paintWall } from "./wall";

export const STAGE_WIDTH = 1080;
export const STAGE_HEIGHT = 1920;
export const GOLD = hexToRgb("#FFC52E");

/** The light renders at 1/4 of the output size in each direction (1/16 of the pixels): it's all soft pools. */
const DOWNSCALE = 4;
/** The host's speaker, in body radii. */
const SPEAKER = 1.92;
export const SPEAKER_EXTENT = 1.12;

/**
 * The paredão (ADR-0052): the wall of speakers, the light on it, and the
 * host's own speaker around the character. The wall is painted once; every
 * frame only relights it and moves its cones.
 */
export class AtmosphereLayer implements Layer {
  private readonly light: Program | null;
  private readonly wallProgram: Program | null;
  private readonly speaker: Program | null;
  private readonly target: RenderTarget;
  private readonly wall: TextSprite;

  constructor(private readonly ctx: StageContext) {
    this.light = ctx.program("light", RECT_VERTEX, LIGHT_FRAGMENT);
    this.wallProgram = ctx.program("wall", RECT_VERTEX, WALL_FRAGMENT);
    this.speaker = ctx.program("speaker", RECT_VERTEX, SPEAKER_FRAGMENT);
    this.target = ctx.gl.target("high");
    this.wall = new TextSprite(ctx.gl);
    this.repaint(1);
  }

  /** Follows the output size (canvas or capture target), at 1/`downscale` of it (finer at higher quality). */
  resize(width: number, height: number, downscale = DOWNSCALE): void {
    this.target.resize(Math.max(1, Math.ceil(width / downscale)), Math.max(1, Math.ceil(height / downscale)));
  }

  get ready(): boolean {
    return this.wallProgram !== null && this.light !== null;
  }

  update(): void {}

  repaint(scale: number): void {
    this.wall.draw(STAGE_WIDTH, STAGE_HEIGHT, scale, paintWall);
  }

  draw(f: Frame): void {
    const gl = this.ctx.gl.gl;
    if (!this.light || !this.wallProgram) return;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.target.bindForDrawing();
    this.light
      .use()
      .v2("u_res", STAGE_WIDTH, STAGE_HEIGHT)
      .v4("u_rect", 0, 0, STAGE_WIDTH, STAGE_HEIGHT)
      .f("u_time", f.t)
      .rgb("u_primary", f.primary)
      .rgb("u_secondary", f.secondary)
      .rgb("u_gold", GOLD)
      .v4("u_orb", f.orbX, f.orbY, f.orbR, Math.max(f.orbAlpha, 0.55))
      .f("u_glow", f.glow)
      .f("u_flash", f.flash)
      .v2("u_fx", f.spotlight, f.screenFlash)
      .f("u_party", f.party);
    this.ctx.quad.draw();
    this.ctx.bindOutput();
    this.target.bind(1);
    this.wall.textures[0].bind(0);
    this.wallProgram
      .use()
      .v2("u_res", STAGE_WIDTH, STAGE_HEIGHT)
      .v4("u_rect", 0, 0, STAGE_WIDTH, STAGE_HEIGHT)
      .i("u_wall", 0)
      .i("u_light", 1)
      .f("u_time", f.t)
      .rgb("u_paint", f.background)
      .rgb("u_primary", f.primary)
      .rgb("u_led", f.led)
      .v4("u_beat", f.push, f.ledLevel, f.gold, f.ledRun);
    this.ctx.quad.draw();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (this.speaker && f.characterMix > 0.01) {
      const r = f.restR * SPEAKER;
      const half = r * SPEAKER_EXTENT;
      this.speaker
        .use()
        .v2("u_res", STAGE_WIDTH, STAGE_HEIGHT)
        .v4("u_rect", STAGE_WIDTH / 2 - half, f.restY - half, half * 2, half * 2)
        .f("u_time", f.t)
        .f("u_px", 1 / (r * f.scale))
        .f("u_push", f.push)
        .f("u_body", f.orbR / r)
        .f("u_glow", f.glow)
        .rgb("u_primary", f.hostPrimary)
        .rgb("u_secondary", f.hostSecondary)
        .rgb("u_led", f.led)
        .v4("u_level", f.ledLevel, f.ledRun, f.gold, Math.min(1, f.characterMix));
      this.ctx.quad.draw();
    }
  }
}
