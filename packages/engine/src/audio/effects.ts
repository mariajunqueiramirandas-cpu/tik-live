import type { StageServerPayload } from "@tik-live/shared";
import { SoundBoard } from "./sfx";
import { hold } from "./synth";

/**
 * The show's sound effects in the stage's mix: they join after the speech
 * analyser (so they never move the mouth) and before volume, mute and the
 * broadcast tap (so OBS and the cloud broadcast carry them), through a gentle
 * compressor, and duck to 60% while the host speaks.
 */
export interface EffectsHost {
  /** Where sounds join the mix (AudioEngine.mixInput); null without WebAudio. */
  mixInput(): { context: BaseAudioContext; node: AudioNode } | null;
  readonly speaking?: boolean;
}

export interface EffectsPlayerOptions {
  /** Clock for the rate limits, in ms. Default performance.now. */
  now?: () => number;
  /** Runs `fn` every `ms`; returns a canceller. Default setInterval (tests inject a manual one). */
  every?: (fn: () => void, ms: number) => () => void;
}

interface Bus {
  ctx: BaseAudioContext;
  input: GainNode;
  duck: GainNode;
  nodes: AudioNode[];
}

const GAIN = 0.6;
const DUCK = 0.6;
const TICK_MS = 50;

export class EffectsPlayer {
  readonly board: SoundBoard;
  private bus: Bus | null = null;
  private cancel: (() => void) | null = null;
  private ducked = false;
  private readonly every: (fn: () => void, ms: number) => () => void;

  constructor(
    private readonly host: EffectsHost,
    options: EffectsPlayerOptions = {},
  ) {
    this.every =
      options.every ??
      ((fn, ms) => {
        const id = setInterval(fn, ms);
        return () => clearInterval(id);
      });
    this.board = new SoundBoard(
      () => this.ensure(),
      options.now ?? (() => performance.now()),
      () => this.run(),
    );
  }

  /** Takes the stage's `sfx` messages; returns false for anything else. */
  handle(message: StageServerPayload): boolean {
    if (message.t !== "sfx") return false;
    this.board.play(message.sound);
    return true;
  }

  destroy(): void {
    this.cancel?.();
    this.cancel = null;
    for (const node of this.bus?.nodes ?? []) node.disconnect();
    this.bus = null;
  }

  private ensure(): Bus | null {
    const mix = this.host.mixInput();
    if (!mix) return null;
    if (this.bus?.ctx === mix.context) return this.bus;
    this.destroy();
    const ctx = mix.context;
    const input = ctx.createGain();
    input.gain.value = GAIN;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 10;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.2;
    const duck = ctx.createGain();
    duck.gain.value = 1;
    this.ducked = false;
    input.connect(compressor).connect(duck).connect(mix.node);
    this.bus = { ctx, input, duck, nodes: [input, compressor, duck] };
    return this.bus;
  }

  /** Follows the voice for as long as a sound rings, then rests. */
  private run(): void {
    this.cancel ??= this.every(this.tick, TICK_MS);
    this.tick();
  }

  private readonly tick = (): void => {
    const bus = this.bus;
    if (!bus) return;
    const t = bus.ctx.currentTime;
    const speaking = this.host.speaking === true;
    if (speaking !== this.ducked) {
      this.ducked = speaking;
      hold(bus.duck.gain, t);
      bus.duck.gain.setTargetAtTime(speaking ? DUCK : 1, t, speaking ? 0.04 : 0.13);
    }
    if (this.board.busy(t)) return;
    this.cancel?.();
    this.cancel = null;
  };
}
