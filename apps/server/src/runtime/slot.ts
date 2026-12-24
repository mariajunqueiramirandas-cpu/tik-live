/**
 * Something on the show only one viewer holds at a time (the crown, the
 * wall's paint, the host's hat; ADR-0054). Whoever comes gets it at once.
 * The one before isn't robbed: their clock stops, and they get the rest of
 * their time back when it's free again, the dearest gift first.
 */
export interface Holding<T> {
  id: string;
  name: string;
  value: T;
  /** The diamonds of the step that gave it. */
  price: number;
}

export interface Holder<T> extends Holding<T> {
  until: number;
}

/** Less than this left isn't worth coming back for. */
const WORTH_RETURNING_MS = 5_000;
/** People waiting to get it back; past this the cheapest lets go. */
const MAX_WAITING = 12;

export class Slot<T> {
  private current: Holder<T> | null = null;
  private waiting: Array<Holding<T> & { leftMs: number }> = [];

  /**
   * Takes it for `ms`. The holder again: their time adds up. Returns who was
   * pushed aside, if anyone else had it.
   */
  take(next: Holding<T>, ms: number, now: number): Holder<T> | null {
    const holder = this.at(now);
    // Their own leftover, from before someone took it, comes along.
    const own = this.waiting.find((w) => w.id === next.id);
    if (own) this.waiting = this.waiting.filter((w) => w !== own);
    const extra = own?.leftMs ?? 0;
    if (holder?.id === next.id) {
      this.current = { ...holder, name: next.name, price: Math.max(holder.price, next.price), until: holder.until + ms };
      return null;
    }
    if (holder) this.wait(holder, holder.until - now);
    this.current = { ...next, until: now + ms + extra };
    return holder;
  }

  /** Gets it when it's free: now if nobody has it, otherwise in its turn. */
  queue(next: Holding<T>, ms: number, now: number): void {
    if (this.at(now)) this.wait(next, ms);
    else this.current = { ...next, until: now + ms };
  }

  /** Who has it now. When a holder's time is up, the dearest one waiting gets it back. */
  at(now: number): Holder<T> | null {
    while (this.current && this.current.until <= now) {
      const from = this.current.until;
      const next = [...this.waiting].sort((a, b) => b.price - a.price)[0];
      this.waiting = this.waiting.filter((w) => w !== next);
      if (!next) this.current = null;
      else {
        const { leftMs, ...holding } = next;
        // Nobody was looking for a while (the show was off): their time starts when someone does.
        this.current = { ...holding, until: (now - from > 1_000 ? now : from) + leftMs };
      }
    }
    return this.current;
  }

  /** Changes what they put there. False when it isn't theirs right now. */
  change(id: string, value: T, now: number): boolean {
    const holder = this.at(now);
    if (holder?.id !== id) return false;
    this.current = { ...holder, value };
    return true;
  }

  clear(): void {
    this.current = null;
    this.waiting = [];
  }

  private wait(holding: Holding<T>, leftMs: number): void {
    if (leftMs < WORTH_RETURNING_MS) return;
    const { id, name, value, price } = holding;
    this.waiting.push({ id, name, value, price, leftMs });
    if (this.waiting.length > MAX_WAITING) this.waiting = this.waiting.sort((a, b) => b.price - a.price).slice(0, MAX_WAITING);
  }
}
