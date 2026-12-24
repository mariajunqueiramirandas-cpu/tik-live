import { describe, expect, it } from "bun:test";
import { ARCADE_HZ, type ArcadeState, type LikeRaceView, seededRandom, stageServerMessageSchema } from "@tik-live/shared";
import { LikeRace, type LikeStrike } from "../../src/runtime/arcade/likes";
import { ArcadeSession } from "../../src/runtime/arcade/session";
import { fakeClock } from "./helpers";

/** An hour of a room tapping: `share` of it at a time, each at their own speed around `speed` likes a second. */
function hour(viewers: number, share: number, speed = 3, minutes = 60) {
  const random = seededRandom(9);
  const race = new LikeRace(0, viewers);
  const until = new Map<number, number>();
  const strikes: Array<LikeStrike & { at: number }> = [];
  const goals: number[] = [];
  for (let s = 0; s < minutes * 60; s++) {
    while (until.size < viewers * share) until.set(Math.floor(random() * viewers), s + 20 + random() * 200);
    for (const [who, end] of until) {
      if (end < s) until.delete(who);
      else {
        const count = Math.round(speed * (0.4 + (who % 14) / 10));
        if (count) race.like(`v${who}`, `P${who}`, count, count, s * 1_000);
      }
    }
    const strike = race.strike(s * 1_000);
    if (strike) strikes.push({ ...strike, at: s });
    if (s % 60 === 0) goals.push(race.view(s * 1_000).each.goal);
  }
  return { race, room: strikes.filter((s) => s.room), each: strikes.filter((s) => !s.room), goals };
}

describe("likes against the robot (ADR-0053)", () => {
  for (const [viewers, share] of [[10, 0.2], [200, 0.12], [2_000, 0.08]] as const) {
    it(`a room of ${viewers} reaches its goal every few minutes, each harder than the last, and people reach theirs`, () => {
      const { room, each } = hour(viewers, share);
      expect(room.length).toBeGreaterThanOrEqual(8);
      expect(room.length).toBeLessThanOrEqual(25);
      const gaps = room.slice(3).map((strike, i) => strike.at - (room[i + 2] as { at: number }).at);
      for (const gap of gaps) expect(gap).toBeGreaterThan(90);
      expect(room.slice(0, 5).map((strike) => strike.tier)).toEqual([2, 2, 3, 3, 4]);
      expect(Math.max(...room.map((strike) => strike.power))).toBeLessThanOrEqual(1.5);
      expect(each.length).toBeGreaterThan(20);
      expect(each.length).toBeLessThanOrEqual(180);
      for (const strike of each) expect(strike.tier).toBeLessThanOrEqual(1);
    }, 20_000);
  }

  it("asks a bigger, faster room for more", () => {
    const small = hour(10, 0.2, 1, 20);
    const big = hour(500, 0.1, 5, 20);
    expect(big.goals.at(-1) as number).toBeGreaterThan(small.goals.at(-1) as number);
    expect(big.room.at(-1)?.likes as number).toBeGreaterThan((small.room.at(-1)?.likes as number) * 10);
  });

  it("never raises a goal under somebody on their way to it, and lands together whoever got there together", () => {
    const race = new LikeRace(0, 1);
    race.like("ana", "ana", 60, 0, 1_000);
    expect(race.view(1_000).each).toEqual({ goal: 100, name: "ana", value: 60, target: 100 });
    // Everyone else is tapping like mad, and the goal for whoever starts now goes up.
    for (let s = 1; s < 40; s++) for (let i = 0; i < 9; i++) race.like(`v${i}`, `v${i}`, 15, 0, s * 1_000);
    const first = race.strike(40_000);
    expect(first?.room).toBe(false);
    expect(first?.tier).toBeLessThanOrEqual(1);
    // Nine people, however many times each got there.
    expect(first?.by).toMatch(/^v\d e mais 8$/);
    expect(race.view(40_000).each.goal).toBeGreaterThan(100);
    race.like("ana", "ana", 40, 0, 41_000);
    expect(race.strike(45_000)).toBeNull();
    expect(race.strike(60_500)?.by).toContain("ana");
  });

  it("brings the room's goal down when the room went quiet", () => {
    const race = new LikeRace(0, 200);
    const first = race.view(0).room.target;
    for (let s = 0; s < 600; s += 5) {
      race.like("ana", "ana", 5, 5, s * 1_000);
      if (race.strike(s * 1_000)?.room) return expect(s).toBeGreaterThan(120);
    }
    expect(race.view(600_000).room.target).toBeLessThan(first);
  });
});

it("the room's goal lands on the game with its count, the stage sees it coming, and the host dreads it", () => {
  const clock = fakeClock();
  const races: Array<LikeRaceView | null> = [];
  let state: ArcadeState | null = null;
  const arcade = new ArcadeSession({
    stage: { arcade: (s) => (state = s), arcadeLikes: (race) => races.push(race) },
    now: clock.now,
    random: () => 0.42,
    sounds: () => true,
  });
  arcade.start("garcom", 10);
  arcade.takeCue();
  const run = (ms: number) => {
    for (let left = ms; left > 0; left -= 200) {
      clock.advance(200);
      arcade.tick(false);
    }
  };
  run(46_000);
  const target = races.at(-1)?.room.target as number;
  for (let i = 0; i < 9; i++) arcade.like(`v${i}`, `v${i}`, 1, Math.floor(target * 0.1));
  run(600);
  expect(races.at(-1)?.room.value).toBeGreaterThan(target * 0.8);
  expect(stageServerMessageSchema.safeParse({ v: 1, t: "arcade_likes", race: races.at(-1) }).success).toBe(true);
  expect(arcade.takeCue()?.note).toContain("finger off the screen");
  expect(arcade.hostContext()).toContain("any second now");
  arcade.like("ana", "ana", 1, target);
  run(6_000);
  const now = state as unknown as ArcadeState;
  expect(now.tick).toBeGreaterThan(40 * ARCADE_HZ);
  expect(races.at(-1)?.room).toMatchObject({ level: 2, value: 0 });
  // Under a minigame it leaves the screen, and it comes back after.
  arcade.tick(true);
  expect(races.at(-1)).toBeNull();
  run(400);
  expect(races.at(-1)?.room.level).toBe(2);
  arcade.stop();
  expect(races.at(-1)).toBeNull();
});
