import type { VoiceEffect } from "@tik-live/shared";

/**
 * Effects on the host's voice (ADR-0054), put on by the stage as a line
 * plays: nothing is synthesized again, so a gift changes the very next line
 * and costs nothing.
 */

/** How fast the clip plays: slower is lower. The line's length follows it. */
export const VOICE_RATE: Record<VoiceEffect, number> = { esquilo: 1.22, gigante: 0.84, robô: 1, rádio: 1, eco: 1 };

export interface VoiceChain {
  /** Where the clip goes in; the end of the chain is already connected. */
  input: AudioNode;
  /** How long it still sounds after the clip ends (seconds). */
  tail: number;
  dispose(): void;
}

/** Builds an effect between a clip and `output`, or null when the rate is all there is to it. */
export function voiceChain(ctx: AudioContext, effect: VoiceEffect, output: AudioNode): VoiceChain | null {
  const nodes: AudioNode[] = [];
  const gain = (value: number) => {
    const node = ctx.createGain();
    node.gain.value = value;
    nodes.push(node);
    return node;
  };
  const filter = (type: BiquadFilterType, hz: number, q = 0.7) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    nodes.push(node);
    return node;
  };
  const dispose = () => {
    for (const node of nodes) node.disconnect();
  };
  switch (effect) {
    case "robô": {
      // The voice times a hum: every robot since the fifties. Some of it stays dry so words read.
      const input = gain(1);
      const ring = gain(0);
      const hum = ctx.createOscillator();
      hum.type = "sine";
      hum.frequency.value = 52;
      hum.connect(ring.gain);
      hum.start();
      nodes.push(hum);
      input.connect(ring).connect(gain(1.15)).connect(output);
      input.connect(gain(0.35)).connect(output);
      return {
        input,
        tail: 0,
        dispose: () => {
          hum.stop();
          dispose();
        },
      };
    }
    case "rádio": {
      const input = filter("highpass", 520);
      input.connect(filter("lowpass", 2_600)).connect(filter("peaking", 1_500, 1)).connect(gain(1.7)).connect(output);
      return { input, tail: 0, dispose };
    }
    case "eco": {
      const input = gain(1);
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.26;
      nodes.push(delay);
      const back = gain(0.36);
      input.connect(output);
      input.connect(delay).connect(back).connect(delay);
      delay.connect(gain(0.5)).connect(output);
      return { input, tail: 1.2, dispose };
    }
    default:
      return null;
  }
}
