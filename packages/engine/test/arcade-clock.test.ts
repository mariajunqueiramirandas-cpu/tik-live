import { describe, expect, it } from "bun:test";
import { ARCADE_HZ, type ArcadeState, hitArcade, newArcade, stepArcade } from "@tik-live/shared";
import { ArcadeClock, BEHIND_TICKS } from "../src/arcade/clock";

const copy = (s: ArcadeState): ArcadeState => JSON.parse(JSON.stringify(s)) as ArcadeState;

describe("the stage's copy of the robot's game (ADR-0053)", () => {
  it("stays on the server's game through gifts, late messages and any frame rate", () => {
    const server = newArcade(11, "lava");
    const clock = new ArcadeClock();
    clock.set(copy(server), 0);
    const arriving: Array<{ at: number; state: ArcadeState }> = [];
    const states = new Map<number, string>();
    let compared = 0;
    let frame = 0;
    for (let ms = 0; ms < 40_000; ms += 5) {
      const now = ms / 1_000;
      while (server.tick < now * ARCADE_HZ) {
        stepArcade(server);
        // Every few seconds, a gift; the message takes 40 to 160 ms.
        if (server.tick % 200 === 0 && hitArcade(server, { side: server.tick % 400 ? "hurt" : "help", tier: 2, power: 1, by: "ana" })) arriving.push({ at: now + 0.04 + ((server.tick / 200) % 4) * 0.04, state: copy(server) });
        states.set(server.tick, JSON.stringify(server));
      }
      while (arriving.length && (arriving[0] as { at: number }).at <= now) clock.set((arriving.shift() as { state: ArcadeState }).state, now);
      // 24 to 60 frames a second.
      if (ms >= frame) {
        frame = ms + 16 + (ms % 25);
        clock.advance(now, () => {});
        const { state } = clock;
        if (state && state.tick > 0) {
          expect(JSON.stringify(state)).toBe(states.get(state.tick) as string);
          expect(Math.abs(server.tick - BEHIND_TICKS - state.tick)).toBeLessThan(12);
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(900);
  });

  it("jumps when it's far off, and stops when there's no game", () => {
    const clock = new ArcadeClock();
    const s = newArcade(5, "garcom");
    clock.set(copy(s), 0);
    for (let i = 0; i < 1_000; i++) stepArcade(s);
    clock.set(copy(s), 1);
    expect(clock.state?.tick).toBe(1_000);
    clock.set(null, 2);
    clock.advance(3, () => {});
    expect(clock.state).toBeNull();
  });
});
