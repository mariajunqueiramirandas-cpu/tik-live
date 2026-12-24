import type { ArcadeKind } from "@tik-live/shared";

/** Who called the robot in. */
export type Caller = "host" | "show" | "owner";

/** From the announcement to the robot's first game: the menu under the character changes, and what gifts do changes with it. */
export const COMING_MS = 8_000;
/**
 * After a switch, in or out, a gift still does what the menu before it said,
 * and what the new one says too. Viewers watch a few seconds behind, and
 * picking a gift takes a few more: nobody pays for one thing and gets another.
 */
export const BOTH_MS = 12_000;
/** A visit ends with the first run that's over after this long. It's how long a game stays up (ADR-0053), so a visit is one game. */
export const VISIT_MS = 4 * 60_000;
/** The host may call the last run from here on. */
const HOST_LEAVE_MS = 2 * 60_000;
/** The host may call the robot this long after the show opened or its last visit. */
const HOST_GAP_MS = 5 * 60_000;
/** If it hasn't, the robot comes by itself at the end of a segment... */
const SHOW_GAP_MS = 12 * 60_000;
/** ...or at the first free moment, when segments are long or viewers' picks fill the show. */
const OVERDUE_MS = 20 * 60_000;

/**
 * The robot's visits to the normal show (ADR-0060): when it may come in, when
 * it goes, and what gifts do around a switch. Only the clock: the director
 * knows what else is on.
 */
export class RobotVisits {
  private call: { at: number; by: Caller; only: ArcadeKind | null } | null = null;
  private startedAt: number | null = null;
  private last = false;
  /** The end of the last visit, or the show's opening. */
  private quietSince = Infinity;
  private bothUntil = -Infinity;

  /** The show opened: the first visit counts from here. */
  open(now: number): void {
    this.quietSince = now;
  }

  // ---- coming in ----------------------------------------------------------------------

  hostMayCall(now: number): boolean {
    return !this.call && this.startedAt === null && now - this.quietSince >= HOST_GAP_MS;
  }

  /** The host never called: time for the show to do it. */
  due(now: number, segmentOver: boolean): boolean {
    return !this.call && this.startedAt === null && now - this.quietSince >= (segmentOver ? SHOW_GAP_MS : OVERDUE_MS);
  }

  announce(by: Caller, only: ArcadeKind | null, now: number): void {
    this.call = { at: now + COMING_MS, by, only };
  }

  /** The robot is announced, and comes in at `at` or as soon as the stage is free. */
  coming(): { at: number; by: Caller; only: ArcadeKind | null } | null {
    return this.call;
  }

  begin(now: number): void {
    this.call = null;
    this.startedAt = now;
    this.last = false;
    this.bothUntil = now + BOTH_MS;
  }

  // ---- while it's here ------------------------------------------------------------------

  visiting(): boolean {
    return this.startedAt !== null;
  }

  since(): number | null {
    return this.startedAt;
  }

  hostMayEnd(now: number): boolean {
    return this.startedAt !== null && !this.last && now - this.startedAt >= HOST_LEAVE_MS;
  }

  /** The run being played is the last one. */
  lastRun(): void {
    this.last = true;
  }

  /** It goes when this run is over. */
  leaving(now: number): boolean {
    return this.startedAt !== null && (this.last || now - this.startedAt >= VISIT_MS);
  }

  /** Off the stage. How long it was on it. */
  end(now: number): number {
    const lasted = this.startedAt === null ? 0 : now - this.startedAt;
    this.call = null;
    this.startedAt = null;
    this.last = false;
    this.quietSince = now;
    this.bothUntil = now + BOTH_MS;
    return lasted;
  }

  /** A switch just happened: a gift does what both menus say. */
  both(now: number): boolean {
    return now < this.bothUntil;
  }

  /** The creator changed how the show runs: whatever is playing isn't a visit anymore. */
  forget(now: number): void {
    this.end(now);
    this.bothUntil = -Infinity;
  }

  /** The stream ended. */
  clear(): void {
    this.forget(Infinity);
  }
}
