/**
 * The king of the live (ADR-0057): whoever gave the most lately, by the same
 * five-minute sum the prizes use. Anyone who gives more takes the crown, but
 * a new king is safe for a few minutes first, so paying for it is worth it.
 */
export const KING_MIN = 20;
export const REIGN_MS = 10 * 60_000;
export const SAFE_MS = 3 * 60_000;

export interface King {
  id: string;
  name: string;
  /** The sum that took the crown, or a higher one since: what it takes to beat them is one more. */
  sum: number;
  until: number;
  safeUntil: number;
}

export interface Challenger {
  id: string;
  name: string;
  sum: number;
}

export class Throne {
  private king: King | null = null;
  private challenger: Challenger | null = null;

  /** A viewer's sum moved. Returns the new king when the crown changed hands (or was free). */
  offer(id: string, name: string, sum: number, now: number): King | null {
    this.at(now);
    if (sum < KING_MIN) return null;
    const { king } = this;
    if (!king) return this.crown({ id, name, sum }, now);
    if (king.id === id) {
      // A king who keeps giving keeps reigning.
      king.name = name;
      king.sum = Math.max(king.sum, sum);
      king.until = now + REIGN_MS;
      if (this.challenger && this.challenger.sum <= king.sum) this.challenger = null;
      return null;
    }
    if (sum <= king.sum) return null;
    if (now >= king.safeUntil) return this.crown({ id, name, sum }, now);
    if (!this.challenger || sum > this.challenger.sum || this.challenger.id === id) this.challenger = { id, name, sum };
    return null;
  }

  /** The king now. Whoever passed them while they were safe takes over when that ends. */
  at(now: number): King | null {
    const { king, challenger } = this;
    if (king && challenger && now >= king.safeUntil) this.crown(challenger, king.safeUntil);
    if (this.king && now >= this.king.until) this.king = null;
    return this.king;
  }

  /** Who takes over when the king's safe minutes end. */
  next(now: number): Challenger | null {
    this.at(now);
    return this.challenger;
  }

  clear(): void {
    this.king = null;
    this.challenger = null;
  }

  private crown({ id, name, sum }: Challenger, now: number): King {
    this.challenger = null;
    this.king = { id, name, sum, until: now + REIGN_MS, safeUntil: now + SAFE_MS };
    return this.king;
  }
}
