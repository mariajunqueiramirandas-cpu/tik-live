import type { Side } from "@tik-live/shared";

/** What anyone can type, for free, to push the robot's game. */
export const PUSH_WORDS: Record<Side, string> = { hurt: "FERRA", help: "AJUDA" };

const TYPED: Record<Side, RegExp> = { hurt: /^ferra+(\s+ferra+)*[!.\s]*$/i, help: /^ajuda+(\s+ajuda+)*[!.\s]*$/i };
/** One person counts this many times toward a bar, at most this often. */
const EACH_MAX = 3;
const EACH_GAP_MS = 2_000;
/** After a bar fills, both start over, and rest this long. */
const REST_MS = 45_000;
/** Pushes that are this old don't count: the bar is for a room that moves together. */
const FADE_MS = 90_000;

/**
 * Chat against the robot, for free (ADR-0053): two bars, one for each word.
 * The first to fill does something small to the game, in chat's name. How
 * many it takes grows with the room.
 */
export class ChatPush {
  private pushes: Array<{ side: Side; viewer: string; at: number }> = [];
  private restUntil = -Infinity;
  private target = 5;

  /** Null when the message isn't one of the words. */
  type(viewer: string, text: string, viewers: number, now: number): { side: Side; full: boolean } | null {
    const side = TYPED.hurt.test(text) ? "hurt" : TYPED.help.test(text) ? "help" : null;
    if (!side) return null;
    if (now < this.restUntil) return { side, full: false };
    this.target = pushTarget(viewers);
    this.pushes = this.pushes.filter((push) => now - push.at < FADE_MS);
    const own = this.pushes.filter((push) => push.viewer === viewer);
    if (own.length >= EACH_MAX || own.some((push) => now - push.at < EACH_GAP_MS)) return { side, full: false };
    this.pushes.push({ side, viewer, at: now });
    const full = this.count(side) >= this.target;
    if (full) {
      this.pushes = [];
      this.restUntil = now + REST_MS;
    }
    return { side, full };
  }

  status(): { hurt: number; help: number; target: number } {
    return { hurt: this.count("hurt"), help: this.count("help"), target: this.target };
  }

  clear(): void {
    this.pushes = [];
    this.restUntil = -Infinity;
  }

  private count(side: Side): number {
    return this.pushes.reduce((sum, push) => sum + (push.side === side ? 1 : 0), 0);
  }
}

/** Two people can fill it; a full room needs a crowd. */
export function pushTarget(viewers: number): number {
  return Math.round(Math.min(40, Math.max(4, viewers * 0.2)));
}
