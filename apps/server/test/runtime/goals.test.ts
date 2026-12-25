import { describe, expect, it } from "bun:test";
import { GIFT_LADDER, MOODS, OUTFITS, PAINTS, ROBOT_EVENTS, ROOM_EVENT_INFO, ROOM_EVENTS, type RoomEvent, roomViewSchema, SHOW_EVENTS, VOICES } from "@tik-live/shared";
import { PUSH_WORDS } from "../../src/runtime/arcade/push";
import { RAFFLE_WORD, RUSH_WORDS } from "../../src/runtime/brain/director";
import { normalize } from "../../src/runtime/games/answers";
import { EVENT_MS, LAND_MS, RoomGoals, roundTarget, TASTE_MS, VOTE_MS } from "../../src/runtime/goals";
import { ROBOT_STORMS, ROOM_NOTES } from "../../src/runtime/room-events";

const MIN = 60_000;
const room = (steps: { likes?: number; gifts?: number } = { likes: 100, gifts: 100 }) => new RoomGoals(SHOW_EVENTS, steps, EVENT_MS, 0);

/** Runs the clock from `from` in steps, and returns everything that happened. */
function run(goals: RoomGoals, from: number, to: number, free = true, viewers = 20) {
  const happened = [];
  for (let t = from; t <= to; t += 1_000) happened.push(...goals.tick(free, viewers, t).map((h) => ({ ...h, at: t })));
  return happened;
}

describe("the room's events", () => {
  it("has a name that fits the bar, a note for the host and its own words for every event", () => {
    const taken = [...PAINTS, ...OUTFITS, ...VOICES, ...MOODS, ...RUSH_WORDS, RAFFLE_WORD, ...Object.values(PUSH_WORDS), "pega", "puxa", "nome"].map(normalize);
    const words = ROOM_EVENTS.flatMap((event) => [...new Set([...ROOM_EVENT_INFO[event].words, ROOM_EVENT_INFO[event].vote])]).map(normalize);
    // "novela" is a mood too: that only counts from who paid for it, and only one of the two is ever asked for at a time.
    expect(words.filter((word) => word !== "novela" && taken.includes(word))).toEqual([]);
    expect(new Set(words).size).toBe(words.length);
    for (const event of ROOM_EVENTS) {
      expect(ROOM_EVENT_INFO[event].name.length).toBeLessThanOrEqual(16);
      expect(ROOM_NOTES[event].length).toBeGreaterThan(20);
    }
    for (const event of SHOW_EVENTS) expect(ROOM_EVENT_INFO[event].words.length).toBeGreaterThan(0);
    for (const event of ROBOT_EVENTS) expect(ROBOT_STORMS[event]?.hits.length).toBeGreaterThan(0);
    expect(GIFT_LADDER.length).toBeGreaterThan(0);
  });

  it("goes from the bar to the event, the event to the vote, and the vote to the next bar", () => {
    const goals = room();
    const first = goals.view(0).event;
    expect(goals.gift("ana", "ana", 40, 0)).toBe(1); // a mark on the way
    expect(goals.gift("bia", "bia", 60, 0)).toBe(0); // the goal is its own moment
    const happened = run(goals, 0, LAND_MS + EVENT_MS + VOTE_MS + 5_000);
    expect(happened.map((h) => h.type)).toEqual(["land", "start", "end", "vote", "next"]);
    expect(happened[0]).toMatchObject({ event: first, taste: false, lastsMs: EVENT_MS });
    expect(goals.view(0)).toMatchObject({ phase: "fill", thanks: ["bia", "ana"] });
    expect(goals.view(0).event).not.toBe(first);
    expect(roomViewSchema.parse(goals.view(0))).toEqual(goals.view(0));
  });

  it("opens a taste with likes, and likes make the real thing last", () => {
    const goals = room();
    goals.like("ana", "ana", 100, 0);
    expect(run(goals, 0, LAND_MS + TASTE_MS + VOTE_MS + 2_000).map((h) => h.type)).toEqual(["land", "start", "end", "vote", "next"]);
    const back = LAND_MS + TASTE_MS + VOTE_MS + 3_000;
    goals.gift("ana", "ana", 100, back);
    run(goals, back, back + LAND_MS + 1_000);
    const left = goals.view(back + LAND_MS + 1_000).leftMs;
    goals.like("ana", "ana", 100, back + LAND_MS + 1_000);
    goals.tick(true, 20, back + LAND_MS + 1_000);
    expect(goals.view(back + LAND_MS + 1_000).leftMs).toBe(left + 30_000);
  });

  it("moves on after a taste, so a room that only likes still goes through every event", () => {
    const goals = room({ likes: 100, gifts: 1_000 });
    goals.gift("bia", "bia", 40, 0);
    const seen: RoomEvent[] = [];
    for (let i = 0; i < SHOW_EVENTS.length; i++) {
      const from = i * 5 * MIN;
      goals.like("ana", "ana", 100, from);
      const landed = run(goals, from, from + 4 * MIN).find((h) => h.type === "land");
      if (landed?.type === "land") seen.push(landed.event);
    }
    expect(seen).toHaveLength(SHOW_EVENTS.length);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    expect(new Set(seen).size).toBeGreaterThanOrEqual(SHOW_EVENTS.length - 2);
    // The diamonds already in count toward whatever is next.
    expect(goals.bars()[1]).toEqual({ kind: "gifts", value: 40, target: 1_000, level: 1 });
  });

  it("opens what chat voted for after a taste, when diamonds filled the bar during the vote", () => {
    const goals = room();
    goals.like("ana", "ana", 100, 0);
    run(goals, 0, LAND_MS + TASTE_MS + 1_000);
    const second = goals.view(0).options[1]?.event as RoomEvent;
    goals.vote("ana", ROOM_EVENT_INFO[second].vote);
    goals.gift("bia", "bia", 100, LAND_MS + TASTE_MS + 2_000);
    const landed = run(goals, LAND_MS + TASTE_MS + 2_000, LAND_MS + TASTE_MS + VOTE_MS + 5_000).find((h) => h.type === "land");
    expect(landed).toMatchObject({ event: second, taste: false });
  });

  it("turns one huge gift into one longer event, with a fair start on the next bar", () => {
    const goals = room();
    goals.gift("ana", "ana", 1_030, 0);
    const [land] = goals.tick(true, 20, 0);
    expect(land).toMatchObject({ type: "land", lastsMs: EVENT_MS + 3 * MIN });
    expect(goals.bars()[1]).toEqual({ kind: "gifts", value: 30, target: 100, level: 2 });
    expect(goals.tick(true, 20, 1_000)).toEqual([]);
  });

  it("waits for the game on screen, and keeps what comes in meanwhile", () => {
    const goals = room();
    goals.gift("ana", "ana", 100, 0);
    expect(run(goals, 0, 60_000, false)).toEqual([]);
    expect(goals.view(0).waiting).toBe(true);
    expect(goals.busy()).toBe(true);
    expect(goals.tick(true, 20, 61_000)[0]?.type).toBe("land");
  });

  it("opens the event again if the bar filled while it was on", () => {
    const goals = room();
    goals.gift("ana", "ana", 100, 0);
    run(goals, 0, LAND_MS + 5_000);
    goals.gift("bia", "bia", 100, LAND_MS + 5_000);
    const types = run(goals, LAND_MS + 6_000, 2 * LAND_MS + EVENT_MS + VOTE_MS + 5_000).map((h) => h.type);
    expect(types).toEqual(["end", "vote", "next", "land", "start"]);
  });

  it("counts one weighed vote each, on words only, and the most votes win", () => {
    const goals = room();
    goals.gift("ana", "ana", 100, 0);
    run(goals, 0, LAND_MS + EVENT_MS + 1_000);
    const [a, b] = goals.view(0).options.map((option) => option.event) as [RoomEvent, RoomEvent];
    expect(goals.vote("ana", "1")).toBe(false);
    expect(goals.vote("ana", ROOM_EVENT_INFO[a].vote)).toBe(true);
    goals.vote("ana", ROOM_EVENT_INFO[b].vote); // changed her mind
    goals.vote("bia", `${ROOM_EVENT_INFO[a].vote.toLowerCase()}!`);
    goals.vote("rei", ROOM_EVENT_INFO[b].vote, 5);
    expect(goals.view(0).options).toEqual([{ event: a, votes: 1 }, { event: b, votes: 6 }]);
    run(goals, LAND_MS + EVENT_MS + 2_000, LAND_MS + EVENT_MS + VOTE_MS + 3_000);
    expect(goals.view(0).event).toBe(b);
    expect(goals.vote("ana", ROOM_EVENT_INFO[a].vote)).toBe(false);
  });

  it("hears the event's word however it's stretched, once in a while from each person", () => {
    const goals = new RoomGoals(["copa", ...SHOW_EVENTS.filter((event) => event !== "copa")], { gifts: 10 }, EVENT_MS, 0);
    expect(goals.shout("ana", "gol", 0)).toBeUndefined();
    goals.gift("ana", "ana", 10, 0);
    run(goals, 0, LAND_MS + 1_000);
    const now = LAND_MS + 1_000;
    expect(goals.shout("ana", "GOOOOOL!!!", now)).toBe(0);
    expect(goals.shout("ana", "gol", now + 100)).toBeNull(); // too soon, but not a message either
    expect(goals.shout("bia", "gol gol gol", now)).toBe(0);
    expect(goals.shout("bia", "que gol foi esse", now + 5_000)).toBeUndefined();
    expect(goals.view(now).counts).toEqual([2]);
  });

  it("aims at what this room can do: with its size first, then its pace, down when it's too much, never up on the way", () => {
    const goals = room({});
    goals.open(200, 0);
    const [likes, gifts] = goals.bars();
    expect(likes?.target).toBe(5_000);
    expect(gifts?.target).toBe(300);
    const small = room({});
    small.open(3, 0);
    expect(small.bars()[1]?.target).toBe(30);
    // Nobody gives: the bar comes down, never under what's in.
    goals.gift("ana", "ana", 40, 0);
    run(goals, 0, 20 * MIN);
    const eased = goals.bars()[1]?.target as number;
    expect(eased).toBeLessThan(300);
    expect(eased).toBeGreaterThan(40);
    expect([roundTarget(3), roundTarget(101), roundTarget(1_234), roundTarget(12_345)]).toEqual([10, 150, 1_500, 15_000]);
  });

  it("stops its clocks while the robot has the show, and starts over with the stream", () => {
    const goals = room();
    goals.gift("ana", "ana", 100, 0);
    run(goals, 0, LAND_MS + 1_000);
    const left = goals.view(LAND_MS + 1_000).leftMs;
    goals.pause(LAND_MS + 1_000);
    expect(goals.tick(true, 20, 30 * MIN)).toEqual([]);
    goals.resume(30 * MIN);
    expect(goals.view(30 * MIN).leftMs).toBe(left);
    goals.reset(20, 31 * MIN);
    expect(goals.view(31 * MIN)).toMatchObject({ phase: "fill", thanks: [] });
    expect(goals.bars().map((bar) => bar.value)).toEqual([0, 0]);
  });
});
