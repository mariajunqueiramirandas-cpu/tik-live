import { type Tier } from "@tik-live/shared";
import { niceTarget } from "../challenges";

/** What likes do to the robot's game: who did it, how hard, and how many likes it took. */
export interface LikeStrike {
  room: boolean;
  by: string;
  tier: Tier;
  power: number;
  likes: number;
}

interface Tapper {
  name: string;
  /** Likes toward the goal this person has now. */
  value: number;
  goal: number;
  /** Goals reached: each next one is higher and hits harder. */
  level: number;
  /** This stretch of tapping, for how fast they go. */
  since: number;
  likes: number;
  last: number;
}

/** One person's goals, first to last: always under what a gift of 30 diamonds does. */
const EACH_HITS: ReadonlyArray<readonly [Tier, number]> = [[0, 1.5], [1, 1], [1, 1.5]];
/** The room's: the big one, and worse every time. Past the last it stays there, still under the dearest gifts. */
const ROOM_HITS: ReadonlyArray<readonly [Tier, number]> = [[2, 1], [2, 1.5], [3, 1], [3, 1.5], [4, 1]];

const EACH_FIRST = 100;
const EACH_MIN = 30;
const EACH_MAX = 2_000;
/** A goal is about this many minutes of the room's keenest tapping. */
const EACH_MINUTES = 2;
/** Likes from people land on the game at most this often; whoever gets there meanwhile lands together. */
const EACH_GAP_MS = 20_000;
const TUNE_EVERY_MS = 15_000;
/** Past this without a like, a person's stretch of tapping is over; and past this, so is their progress. */
const STRETCH_MS = 45_000;
const FORGET_MS = 10 * 60_000;
const TAPPERS_MAX = 3_000;

const ROOM_MIN = 60;
const ROOM_MAX = 1_000_000;
/** How long the room's first goal should take, how much longer each next one, and the longest. */
const ROOM_MINUTES = 2.5;
const ROOM_MINUTES_MORE = 0.5;
const ROOM_MINUTES_MAX = 5;
/** Asked on top of the pace: a goal in sight makes people tap faster. */
const STRETCH = 1.2;
const PACE_MS = 3 * 60_000;
const ROOM_GAP_MS = 45_000;

/**
 * Likes against the robot (ADR-0053): everyone has a goal of their own, and
 * the room has one together. A fixed number would be a joke in a big room and
 * out of reach in a small one, so both follow how this room is tapping right
 * now: as high as it can still get to. A goal never goes up under someone
 * who's on their way to it; it comes down when it turns out to be too much.
 */
export class LikeRace {
  private readonly tappers = new Map<string, Tapper>();
  private each = EACH_FIRST;
  /** Learned from how often people get there. */
  private ease = 1;
  private reachedAt: number[] = [];
  private tunedAt: number;
  private struckAt = -Infinity;
  /** Who got there since the last hit, once each. */
  private winners = new Map<string, { name: string; level: number; likes: number }>();

  private readonly pace: Array<{ at: number; count: number }> = [];
  private room: { value: number; target: number; level: number; since: number };
  private readonly startedAt: number;

  constructor(now: number, viewers: number) {
    this.startedAt = now;
    this.tunedAt = now;
    this.room = { value: 0, target: firstRoomGoal(viewers), level: 1, since: now };
  }

  /** `count` from this person, as TikTok reported it; `room`, how much the room's own count moved (it hears more than each person's). */
  like(id: string, name: string, count: number, room: number, now: number): void {
    const last = this.pace.at(-1);
    if (last && now - last.at < 1_000) last.count += room;
    else this.pace.push({ at: now, count: room });
    while (this.pace.length && now - (this.pace[0] as { at: number }).at > PACE_MS) this.pace.shift();
    this.room.value += room;

    let tapper = this.tappers.get(id);
    if (!tapper || now - tapper.last > FORGET_MS) {
      if (!tapper && this.tappers.size >= TAPPERS_MAX) this.forget(now);
      tapper = { name, value: 0, goal: this.each, level: 1, since: now, likes: 0, last: now };
      this.tappers.set(id, tapper);
    }
    if (now - tapper.last > STRETCH_MS) {
      tapper.since = now;
      tapper.likes = 0;
    }
    tapper.name = name;
    tapper.last = now;
    tapper.likes += count;
    tapper.value += count;
    if (tapper.value < tapper.goal) return;
    this.reachedAt.push(now);
    this.winners.set(id, { name, level: tapper.level, likes: tapper.goal });
    tapper.level += 1;
    tapper.value = 0;
    tapper.goal = this.goalAt(tapper.level);
  }

  /** What's due on the game now. Only asked while there's a run to hit, so nothing is lost between two. */
  strike(now: number): LikeStrike | null {
    this.tune(now);
    const { room } = this;
    if (room.value >= room.target && now - room.since >= ROOM_GAP_MS) {
      const [tier, power] = ROOM_HITS[Math.min(room.level, ROOM_HITS.length) - 1] as (typeof ROOM_HITS)[number];
      const likes = room.target;
      const level = room.level + 1;
      this.room = { value: 0, target: this.roomGoal(level, now), level, since: now };
      return { room: true, by: "a sala", tier, power, likes };
    }
    if (!this.winners.size || now - this.struckAt < EACH_GAP_MS) return null;
    this.struckAt = now;
    const winners = [...this.winners.values()];
    this.winners.clear();
    const best = winners.reduce((most, winner) => (winner.level > most.level ? winner : most));
    const others = winners.length - 1;
    const [tier, power] = EACH_HITS[Math.min(best.level, EACH_HITS.length) - 1] as (typeof EACH_HITS)[number];
    return { room: false, by: others ? `${best.name} e mais ${others}` : best.name, tier, power: Math.min(1.5, power + others * 0.1), likes: best.likes };
  }

  /** What the next goal of the room does. */
  roomHit(): Tier {
    return (ROOM_HITS[Math.min(this.room.level, ROOM_HITS.length) - 1] as (typeof ROOM_HITS)[number])[0];
  }

  view(now: number): { room: { value: number; target: number; level: number }; each: { goal: number; name: string; value: number; target: number } } {
    // Whoever is closest and still at it.
    let lead: Tapper | null = null;
    for (const tapper of this.tappers.values()) {
      if (now - tapper.last > STRETCH_MS || !tapper.value) continue;
      if (!lead || tapper.value / tapper.goal > lead.value / lead.goal) lead = tapper;
    }
    const { value, target, level } = this.room;
    return { room: { value: Math.min(value, target), target, level }, each: { goal: this.each, name: lead?.name ?? "", value: lead?.value ?? 0, target: lead?.goal ?? this.each } };
  }

  // ---- internals ------------------------------------------------------------------

  /** Likes a minute lately. */
  private rate(now: number): number {
    const total = this.pace.reduce((sum, entry) => sum + (now - entry.at <= PACE_MS ? entry.count : 0), 0);
    return total / (Math.max(30_000, Math.min(PACE_MS, now - this.startedAt)) / 60_000);
  }

  private roomGoal(level: number, now: number): number {
    const minutes = Math.min(ROOM_MINUTES_MAX, ROOM_MINUTES + ROOM_MINUTES_MORE * (level - 1));
    return niceTarget(Math.min(ROOM_MAX, Math.max(ROOM_MIN, this.rate(now) * minutes * STRETCH)));
  }

  private goalAt(level: number): number {
    return niceTarget(Math.min(EACH_MAX * 1.5, this.each * (1 + 0.5 * (Math.min(level, 5) - 1))));
  }

  private tune(now: number): void {
    if (now - this.tunedAt < TUNE_EVERY_MS) return;
    this.tunedAt = now;
    // The keenest fifth of who's tapping sets the bar for everyone.
    const speeds: number[] = [];
    for (const tapper of this.tappers.values()) {
      if (now - tapper.last <= STRETCH_MS) speeds.push(tapper.likes / Math.max(0.5, (now - tapper.since) / 60_000));
    }
    this.reachedAt = this.reachedAt.filter((at) => now - at < 60_000);
    if (speeds.length) {
      if (this.reachedAt.length > 3) this.ease = Math.min(4, this.ease * 1.2);
      else if (!this.reachedAt.length && !this.winners.size && now - Math.max(this.struckAt, this.startedAt) > 90_000) this.ease = Math.max(0.3, this.ease * 0.85);
      speeds.sort((a, b) => a - b);
      const keen = speeds[Math.min(speeds.length - 1, Math.floor(speeds.length * 0.8))] as number;
      this.each = niceTarget(Math.min(EACH_MAX, Math.max(EACH_MIN, keen * EACH_MINUTES * this.ease)));
      for (const tapper of this.tappers.values()) tapper.goal = Math.min(tapper.goal, this.goalAt(tapper.level));
    }

    // The room's goal comes down once it's plain that it was too much: to what a minute and a half more can do.
    const { room } = this;
    const minutes = Math.min(ROOM_MINUTES_MAX, ROOM_MINUTES + ROOM_MINUTES_MORE * (room.level - 1));
    if (now - room.since > minutes * 1.4 * 60_000) {
      const near = niceTarget(Math.max(ROOM_MIN / 2, room.value + this.rate(now) * 1.5));
      if (near < room.target && near > room.value) room.target = near;
    }
  }

  private forget(now: number): void {
    for (const [id, tapper] of this.tappers) if (now - tapper.last > STRETCH_MS) this.tappers.delete(id);
    // Still full of people tapping: the one furthest from their goal starts over.
    if (this.tappers.size >= TAPPERS_MAX) {
      let worst: [string, number] | null = null;
      for (const [id, tapper] of this.tappers) if (!worst || tapper.value < worst[1]) worst = [id, tapper.value];
      if (worst) this.tappers.delete(worst[0]);
    }
  }
}

/** Before anyone has tapped, all there is to go by is how many are watching. */
function firstRoomGoal(viewers: number): number {
  return niceTarget(Math.min(3_000, Math.max(100, viewers * 12)));
}
