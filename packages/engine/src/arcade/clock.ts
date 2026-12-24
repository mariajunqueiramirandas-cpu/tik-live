import { ARCADE_HZ, stepArcade, type ArcadeEvent, type ArcadeState } from "@tik-live/shared";

/** How far behind the server the stage plays: what it's told about has time to arrive before its moment. */
export const BEHIND_TICKS = 15;
/** More than this far off, it jumps instead of catching up. */
const SNAP_TICKS = 90;

/**
 * Keeps the stage's copy of the game in step with the server's (ADR-0053).
 * It plays the same code from the last state it got, a quarter of a second
 * behind; a new state waits until its own tick comes up, so a gift lands on
 * the frame it landed on over there and nothing ever jumps.
 */
export class ArcadeClock {
  state: ArcadeState | null = null;
  private waiting: ArcadeState[] = [];
  /** Local time at which the game's tick 0 would have played. */
  private zero = 0;

  set(state: ArcadeState | null, now: number): void {
    if (!state) {
      this.state = null;
      this.waiting = [];
      return;
    }
    const zero = now - (state.tick - BEHIND_TICKS) / ARCADE_HZ;
    const off = (zero - this.zero) * ARCADE_HZ;
    if (!this.state || Math.abs(off) > SNAP_TICKS || state.tick < this.state.tick - SNAP_TICKS) {
      this.state = state;
      this.waiting = [];
      this.zero = zero;
      return;
    }
    // Network jitter moves the clock a little at a time.
    this.zero += (zero - this.zero) * 0.1;
    this.waiting.push(state);
  }

  /** Plays up to `now`; `each` gets what happened in every step. */
  advance(now: number, each: (events: readonly ArcadeEvent[], state: ArcadeState) => void): void {
    if (!this.state) return;
    const target = Math.floor((now - this.zero) * ARCADE_HZ);
    this.adopt();
    for (let i = 0; i < SNAP_TICKS && this.state.tick < target; i++) {
      each(stepArcade(this.state), this.state);
      this.adopt();
    }
  }

  private adopt(): void {
    while (this.waiting.length && this.state && (this.waiting[0] as ArcadeState).tick <= this.state.tick) this.state = this.waiting.shift() as ArcadeState;
  }
}
