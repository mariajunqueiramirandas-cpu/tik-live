import { describe, expect, it } from "bun:test";
import { ARCADE_HZ, ARCADE_INFO, ARCADE_KINDS, arcadeStateSchema, type ArcadeState, BOT_MODES, giftHit, giftPower, giftSide, type Hit, hitArcade, newArcade, stepArcade, type Tier } from "../src";
import { deadliness, playRun, quantile } from "./arcade-sim";

const RUNS = 14;
const secs = (kind: (typeof ARCADE_KINDS)[number], mode: (typeof BOT_MODES)[number], runs = RUNS) => Array.from({ length: runs }, (_, i) => playRun(kind, mode, i * 101 + 5, undefined, 400).seconds);

/** Plays `ticks` steps, throwing a gift at it every few seconds. */
function play(s: ArcadeState, ticks: number, every = 7 * ARCADE_HZ): void {
  for (let i = 0; i < ticks; i++) {
    stepArcade(s);
    if (s.tick % every === 0) hitArcade(s, { side: s.tick % (2 * every) ? "hurt" : "help", tier: ((s.tick / every) % 5) as Tier, power: 1.2, by: "ana" });
  }
}

describe("which side a gift is on, and how much it does (ADR-0053)", () => {
  it("hearts help and everything else hurts, in English and in Portuguese", () => {
    for (const name of ["Heart Me", "Finger Heart", "Hand Hearts", "Coração com os dedos", "Corações", "I Love You", "Amor"]) expect(giftSide(name), name).toBe("help");
    for (const name of ["Rose", "Rosa", "Doughnut", "Boné", "Galaxy", "Glove", "Clover", ""]) expect(giftSide(name), name).toBe("hurt");
  });

  it("dearer always changes more", () => {
    let last = 0;
    for (const diamonds of [1, 4, 5, 10, 29, 30, 60, 99, 150, 199, 500, 1_000, 5_000, 40_000]) {
      const { tier, power } = giftPower(diamonds);
      expect(power).toBeLessThanOrEqual(2.5);
      expect(tier * 10 + power, String(diamonds)).toBeGreaterThanOrEqual(last);
      last = tier * 10 + power;
    }
    expect([1, 5, 30, 99, 199].map((d) => giftPower(d).tier)).toEqual([0, 1, 2, 3, 4]);
    expect(giftPower(0)).toEqual({ tier: 0, power: 1 });
    expect(giftHit("Rose", 1, "ana")).toEqual({ side: "hurt", tier: 0, power: 1, by: "ana" });
  });
});

describe("the robot's games", () => {
  for (const kind of ARCADE_KINDS) {
    it(`${kind}: the server and a stage that got the state as a message play the same game`, () => {
      const server = newArcade(42, kind);
      play(server, 20 * ARCADE_HZ);
      const stage = arcadeStateSchema.parse(JSON.parse(JSON.stringify(server)));
      expect(JSON.stringify(stage)).toBe(JSON.stringify(server));
      play(server, 60 * ARCADE_HZ);
      play(stage, 60 * ARCADE_HZ);
      expect(JSON.stringify(stage)).toBe(JSON.stringify(server));
      // It goes over every few seconds: small enough not to matter.
      expect(JSON.stringify(server).length).toBeLessThan(16_000);
    });

    it(`${kind}: scared lasts longest and wild loses fastest, and nobody plays forever or dies at once`, () => {
      const [safe, normal, wild] = BOT_MODES.map((mode) => quantile(secs(kind, mode), 0.5)) as [number, number, number];
      expect(safe).toBeGreaterThan(normal);
      expect(normal).toBeGreaterThan(wild * 0.95);
      expect(wild).toBeGreaterThan(12);
      expect(normal).toBeLessThan(300);
    });

    it(`${kind}: the dearest gift that hurts is far deadlier than the cheapest, and none of them always kills`, () => {
      const at = quantile(secs(kind, "normal"), 0.5) * 0.5;
      const chance = (tier: Tier) => deadliness(kind, "normal", { side: "hurt", tier, power: 1, by: "ana" }, 24, at);
      const [cheap, dear] = [chance(0), chance(4)];
      expect(cheap).toBeLessThan(0.35);
      expect(dear).toBeGreaterThan(cheap + 0.25);
    });

    it(`${kind}: helping raises the score, hurting lowers it, and a gift every twelve seconds still leaves a game to watch`, () => {
      const every = (hit: Hit | null) => {
        const runs = Array.from({ length: 20 }, (_, i) => {
          let next = 5;
          return playRun(kind, "normal", i * 101 + 5, (t) => {
            if (!hit || t < next) return null;
            next += 12;
            return hit;
          }, 200);
        });
        return { score: quantile(runs.map((run) => run.score), 0.5), seconds: quantile(runs.map((run) => run.seconds), 0.5) };
      };
      const none = every(null);
      for (const tier of [3, 4] as const) {
        const helped = every({ side: "help", tier, power: 1, by: "bia" });
        const hurt = every({ side: "hurt", tier, power: 1, by: "ana" });
        expect(helped.score, `tier ${tier} helps`).toBeGreaterThan(none.score * 1.3);
        expect(hurt.score, `tier ${tier} hurts`).toBeLessThan(none.score * 0.85);
        expect(hurt.seconds).toBeGreaterThan(5);
      }
    });

    it(`${kind}: names every tier's effect, short enough for the menu`, () => {
      const info = ARCADE_INFO[kind];
      for (const name of [...info.hurt, ...info.help]) expect(name.length, name).toBeLessThanOrEqual(12);
      expect(new Set([...info.hurt, ...info.help]).size).toBe(10);
    });
  }

  it("goes through every game for hours, never the same one twice in a row, and keeps its records", () => {
    const s = newArcade(7);
    const seen: string[] = [s.kind];
    let runs = 0;
    const modes = new Set<string>();
    for (let i = 0; i < 3 * 3_600 * ARCADE_HZ; i++) {
      for (const event of stepArcade(s)) {
        if (event.type !== "run") continue;
        runs += 1;
        modes.add(event.mode);
        if (event.kind !== seen.at(-1)) seen.push(event.kind);
      }
    }
    expect(new Set(seen)).toEqual(new Set(ARCADE_KINDS));
    expect(seen.length).toBeGreaterThan(15);
    expect(runs).toBeGreaterThan(40);
    expect(modes.size).toBe(3);
    for (const kind of ARCADE_KINDS) expect(s.best[kind], kind).toBeGreaterThan(0);
    expect(arcadeStateSchema.safeParse(JSON.parse(JSON.stringify(s))).success).toBe(true);
  });

  it("says whose fault a loss was, only when it was somebody's, and doesn't take gifts between runs", () => {
    const s = newArcade(3, "capivara");
    const hit: Hit = { side: "hurt", tier: 4, power: 2.5, by: "rafa" };
    expect(hitArcade(s, hit)).toBe(false);
    let by: string | null | undefined;
    for (let i = 0; i < 900 * ARCADE_HZ && by === undefined; i++) {
      for (const event of stepArcade(s)) if (event.type === "over") by = event.by;
      if (s.phase === "play" && i % ARCADE_HZ === 0) hitArcade(s, hit);
    }
    expect(by).toBe("rafa");
    expect(hitArcade(s, hit)).toBe(false);
    expect(s.end?.by).toBe("rafa");
  });
});
