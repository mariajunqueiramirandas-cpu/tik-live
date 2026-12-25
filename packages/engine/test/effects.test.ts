import { describe, expect, test } from "bun:test";
import { EffectsPlayer } from "../src/audio/effects";
import { FakeAudioContext, ManualInterval } from "./audio-fakes";

describe("EffectsPlayer", () => {
  test("plays the stage's sounds into the mix, ducks them under speech and rests when they end", () => {
    const ctx = new FakeAudioContext();
    const mix = ctx.createGain();
    const interval = new ManualInterval();
    const host = { speaking: false, mixInput: () => ({ context: ctx as unknown as BaseAudioContext, node: mix as unknown as AudioNode }) };
    const player = new EffectsPlayer(host, { now: () => 0, every: interval.every });
    expect(player.handle({ t: "dj", track: null })).toBe(false);
    expect(player.handle({ t: "sfx", sound: "win" })).toBe(true);
    expect(ctx.sources.length).toBeGreaterThan(0);
    expect(interval.running).toBe(true);
    // The bus's own gains, right after the mix.
    const [, , duck] = ctx.created.filter((n) => n.kind === "gain") as unknown as Array<{ gain: { events: Array<[string, number, number]> } }>;
    host.speaking = true;
    interval.tick();
    expect(duck!.gain.events.at(-1)?.[1]).toBe(0.6);
    ctx.advance(3);
    interval.tick();
    expect(interval.running).toBe(false);
    player.destroy();
  });

  test("does nothing without WebAudio", () => {
    const player = new EffectsPlayer({ mixInput: () => null });
    expect(player.handle({ t: "sfx", sound: "pop" })).toBe(true);
    player.destroy();
  });
});
