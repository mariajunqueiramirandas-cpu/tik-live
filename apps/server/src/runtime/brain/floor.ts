import type { TurnPlan } from "./prompt";

/**
 * The floor (ADR-0051): everything the host could say right now, each with
 * what it's worth at this very moment. Nothing waits its turn in a line:
 * worth fades as the moment passes, so what the host says next is whatever
 * matters most now, and something that has faded is simply let go.
 */
export interface Moment {
  /** What it is, for the log and the tests. */
  name: string;
  /** What it's worth now (see WORTH and `fade`). */
  worth: number;
  /** Turns it into the host's next beat. Undefined when there was nothing in it after all: the next best goes. */
  take(): TurnPlan | undefined;
}

/** What each kind of moment is worth when it's fresh. Chat brings its own score (triage: about 25 to 125). */
export const WORTH = {
  /** A gift, on channels where gifts always go first (ADR-0046), and any big gift. */
  gift: 1_000,
  /** The show's clockwork, time-bound and in this order: a game round, chat's vote, a pick or a challenge, the owner, an anthem. */
  game: 600,
  vote: 590,
  event: 580,
  request: 570,
  anthem: 560,
  /** The creator picked a segment, or chat kept the host talking past the end of one. */
  segmentNow: 500,
  /** After a few answers in a row, the show gets a beat. */
  show: 400,
  /** A goal reached, a level-up. */
  milestone: 38,
  /** The host's own unfinished thought. */
  thread: 34,
  /** The next segment, on time, in a quiet moment. */
  segment: 20,
  /** Nothing else going on. */
  filler: 10,
} as const;

/** Below this a moment has passed: staying quiet beats saying it. */
export const WORTH_SAYING = 8;

/** What's left of `worth` after `ageMs`, halving every `halfLifeMs`. */
export function fade(worth: number, ageMs: number, halfLifeMs: number): number {
  return worth * 2 ** (-Math.max(0, ageMs) / halfLifeMs);
}

/** The best moment that turns into a beat, or undefined: the host stays quiet. */
export function takeFloor(moments: readonly Moment[]): TurnPlan | undefined {
  // Stable: between equals, the one listed first.
  const best = moments.filter((moment) => moment.worth >= WORTH_SAYING).sort((a, b) => b.worth - a.worth);
  for (const moment of best) {
    const plan = moment.take();
    if (plan) return plan;
  }
  return undefined;
}

/** A gift this big (diamonds) is always a big moment, whatever the channel's setting. */
export const GIFT_MOMENT_DIAMONDS = 30;

/**
 * A small gift's worth on channels that balance gifts with chat: it starts
 * under a fresh question and grows as it waits, so a stream of roses is
 * thanked together every so often and nobody is forgotten. Right after a
 * thank-you, chat gets the next beat.
 */
export function smallGiftWorth(waitedMs: number, justThanked: boolean): number {
  return Math.min(130, 35 + (waitedMs / 1_000) * 3) - (justThanked ? 25 : 0);
}

/**
 * What the rest of a beat is still worth once it's been going for `ageMs`:
 * the end of a thought keeps the floor for a few seconds, then anyone
 * waiting takes it.
 */
export function restWorth(ageMs: number): number {
  return fade(100, ageMs, 8_000);
}
