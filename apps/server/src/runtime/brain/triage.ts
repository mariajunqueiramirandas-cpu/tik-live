import type { LiveEvent } from "@tik-live/shared";
import { checkChatInput } from "../safety/rules";
import { fade } from "./floor";
import type { ViewerMemory } from "./memory";

export interface QueueItem {
  event: LiveEvent;
  /** The events folded into this item, oldest first (several when gifts from one viewer were merged). */
  events: LiveEvent[];
  priority: number;
  expiresAt: number;
  /** When it was queued: how old the message is, for coming back to a question. */
  queuedAt: number;
  /** Arrival order, to cover events in the order they happened. */
  seq: number;
  /** What the brief says about it besides its kind: "VIP", "unlocked Dono da live". Trusted text from the director, never a viewer's. */
  tags?: string[];
}

/**
 * How a question starts when chat doesn't bother with the question mark,
 * which in Brazilian chat is most of the time: "qual seu time", "oq vc acha
 * do neymar", "me fala uma curiosidade", "opina sobre pizza doce".
 */
const ASKS =
  /^(?:e\s+)?(?:qual|quais|quem|como|onde|cade|quando|quanto|quanta|quantos|quantas|por\s?que|pq|porque|o\s?que|oq|oque|sera|(?:o\s?que|oq|vc|voce|tu|ce)\s+(?:acha|achou|pensa|prefere|gosta|curte|faria|ja|sabe|conhece|tem|torce)|me\s+(?:fala|diz|conta|explica|responde|da)|fala\s+(?:sobre|uma|um|ai|a[ií])|conta\s+(?:uma|um|sobre|ai)|opina|da\s+(?:sua|tua)\s+opiniao|sua\s+opiniao|tem\s+como|sabe\s+(?:o|a|qual|quem|como|se)|pode\s+(?:me|falar|cantar|fazer|dar)|consegue|explica|what|who|how|why|when|where|do\s+you|are\s+you|can\s+you|tell\s+me)(?:\s|$)/;

/** Lowercase, no accents: how ASKS reads a message. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

/** A message that asks something: a TikTok question, chat with a question mark, or one that reads as a question without it. */
export function isQuestion(event: LiveEvent): boolean {
  if (event.kind === "question") return true;
  if (event.kind !== "chat") return false;
  return event.text.includes("?") || ASKS.test(plain(event.text));
}

export type TriageResult =
  | { queued: true; item: QueueItem }
  /** `overheard`: chat that passed the rules but doesn't need the host. It's in the room for context; nobody asks the host to answer it. */
  | { queued: false; reason: string; overheard?: true };

/** Laughter in Portuguese and English: kkkk, hahaha, rsrs, hehe, lol. */
const LAUGH = /^(?:k{2,}|a?(?:ha|he|hi|hu|ah|eh){2,}h?|(?:rs){2,}|lo+l|lmao|kk+j*)$/;
/** One-word acknowledgements that don't ask anything of the host. */
const ACKS = new Set(["ok", "okay", "okk", "blz", "aff", "affs", "uau", "wow", "omg", "slk", "nss"]);

/**
 * Why a chat message doesn't need an answer from the host, or undefined when
 * it might: viewers talking to each other (an @mention of someone else), or
 * a message that's only laughter, emoji, punctuation or an "ok".
 */
export function asideReason(text: string): string | undefined {
  if (/(^|\s)@[\p{L}\p{N}._]+/u.test(text)) return "talking to another viewer";
  const words = text
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (words.every((word) => LAUGH.test(word))) return "no reply needed";
  if (words.length === 1 && ACKS.has(words[0] as string)) return "no reply needed";
  return undefined;
}

export interface TriageOptions {
  blocklist: readonly string[];
  hostName: string;
  memory: ViewerMemory;
  now?: () => number;
  maxQueue?: number;
}

/**
 * How long each kind of event stays worth reacting to. Old chat is worse than
 * no reply, but a question (or a message to the host by name) is still worth
 * answering a minute later.
 */
const TTL_MS: Partial<Record<LiveEvent["kind"], number>> = {
  chat: 25_000,
  question: 60_000,
  // A gift waits up to ten minutes for its thank-you: one is never let go just because the host was busy (ADR-0046).
  gift: 10 * 60_000,
  follow: 60_000,
  share: 60_000,
  join: 20_000,
};

/**
 * How fast each kind fades (ADR-0051): its worth halves this often, so a new
 * message goes before an equal one from half a minute ago. Gifts don't fade.
 */
const HALF_LIFE_MS: Partial<Record<LiveEvent["kind"], number>> = {
  chat: 12_000,
  question: 20_000,
  follow: 25_000,
  share: 25_000,
  join: 12_000,
};

const FLOOD_WINDOW_MS = 15_000;
const FLOOD_MAX_MESSAGES = 3;
const DUPLICATE_WINDOW_MS = 60_000;
/** A viewer who shares again this soon isn't thanked again: one thank-you per sharer, not one per tap. */
const SHARE_THANKS_MS = 5 * 60_000;
/**
 * Gifts come first, every time (ADR-0046): their scores start here, above
 * anything a message can reach (a "dono da live" question to the host by
 * name tops out under 200), so no chat ever goes ahead of a gift.
 */
export const GIFT_PRIORITY = 1_000;

/**
 * Decides which audience events deserve the host's attention, and in what
 * order. Filters spam, links and injection attempts; scores the rest; and
 * expires anything that got stale while the host was talking.
 */
export class Triage {
  private queue: QueueItem[] = [];
  private seq = 0;
  private readonly history = new Map<string, Array<{ text: string; at: number }>>();
  private readonly shared = new Map<string, number>();
  /** Viewers whose messages go first for a while (gift powers, ADR-0039), and until when. */
  private readonly promoted = new Map<string, { rank: "boss" | "vip"; until: number }>();
  private readonly now: () => number;
  readonly dropped = new Map<string, number>();

  constructor(private readonly options: TriageOptions) {
    this.now = options.now ?? Date.now;
  }

  /**
   * A gift power: this viewer's messages go first until `until`, and the
   * brief marks them, so the host knows who's who. The "dono da live" ranks
   * above someone who cut the line.
   */
  promote(viewerId: string, rank: "boss" | "vip", until: number): void {
    const now = this.now();
    const current = this.promoted.get(viewerId);
    const keep = current && current.until > now && current.rank === "boss" && rank === "vip";
    this.promoted.set(viewerId, keep ? { rank: "boss", until: Math.max(current.until, until) } : { rank, until: Math.max(until, current?.rank === rank ? current.until : 0) });
    if (this.promoted.size > 5_000) this.promoted.delete(this.promoted.keys().next().value as string);
  }

  /** A "dono da live" lost the crown: they still cut the line until their time runs out. */
  demote(viewerId: string): void {
    const entry = this.promoted.get(viewerId);
    if (entry?.rank === "boss") this.promoted.set(viewerId, { rank: "vip", until: entry.until });
  }

  /** "boss", "vip", or undefined for everyone else. */
  rankOf(viewerId: string): "boss" | "vip" | undefined {
    const entry = this.promoted.get(viewerId);
    if (!entry) return undefined;
    if (entry.until <= this.now()) {
      this.promoted.delete(viewerId);
      return undefined;
    }
    return entry.rank;
  }

  /** Applies new safety settings or a renamed host without restarting the show. */
  reconfigure(update: { blocklist?: readonly string[]; hostName?: string }): void {
    if (update.blocklist) this.options.blocklist = update.blocklist;
    if (update.hostName) this.options.hostName = update.hostName;
  }

  ingest(event: LiveEvent): TriageResult {
    const priority = this.score(event);
    if (typeof priority === "string") return this.drop(priority);
    const rank = "viewer" in event && (event.kind === "chat" || event.kind === "question") ? this.rankOf(event.viewer.id) : undefined;
    // A TikTok "question" is always for the host; plain chat may be for someone else. A VIP's message is always for the host.
    if (event.kind === "chat" && !rank && !this.mentionsHost(event)) {
      const aside = asideReason(event.text);
      if (aside) return this.drop(aside, true);
    }

    const ttl = TTL_MS[this.patience(event)];
    if (ttl === undefined) return this.drop("not queueable");

    if ((event.kind === "chat" || event.kind === "question") && this.isDuplicateQueued(event.text)) {
      return this.drop("duplicate of queued message");
    }

    if (event.kind === "gift") {
      const merged = this.mergeGift(event, ttl);
      if (merged) return { queued: true, item: merged };
    }

    const item: QueueItem = {
      event,
      events: [event],
      priority,
      expiresAt: this.now() + ttl,
      queuedAt: this.now(),
      seq: ++this.seq,
      ...(rank ? { tags: [rank === "boss" ? "the dono da live" : "VIP: cut the line"] } : {}),
    };
    this.queue.push(item);
    this.rank();
    const max = this.options.maxQueue ?? 50;
    if (this.queue.length > max) this.queue.length = max;
    return { queued: true, item };
  }

  /** Removes and returns up to `max` of the most important live items. */
  take(max: number): QueueItem[] {
    this.prune();
    return this.queue.splice(0, max);
  }

  /** Removes and returns all pending items of the given kinds (e.g. to batch thank-yous). */
  takeKinds(kinds: ReadonlyArray<LiveEvent["kind"]>, max = Infinity): QueueItem[] {
    this.prune();
    const taken: QueueItem[] = [];
    this.queue = this.queue.filter((item) => {
      if (taken.length < max && kinds.includes(item.event.kind)) {
        taken.push(item);
        return false;
      }
      return true;
    });
    return taken;
  }

  /** Removes and returns the pending items that match (chat the host has moved past, for example). */
  discard(match: (item: QueueItem) => boolean): QueueItem[] {
    this.prune();
    const removed: QueueItem[] = [];
    this.queue = this.queue.filter((item) => {
      if (!match(item)) return true;
      removed.push(item);
      return false;
    });
    return removed;
  }

  pending(): number {
    this.prune();
    return this.queue.length;
  }

  /** What an item is worth right now: its priority, faded by how long ago it came in. */
  worth(item: QueueItem): number {
    const halfLife = HALF_LIFE_MS[this.patience(item.event)];
    return halfLife === undefined ? item.priority : fade(item.priority, this.now() - item.queuedAt, halfLife);
  }

  peek(): readonly QueueItem[] {
    this.prune();
    return this.queue;
  }

  clear(): void {
    this.queue = [];
  }

  /** Drops what expired and puts what's worth most now first. */
  private prune(): void {
    const now = this.now();
    this.queue = this.queue.filter((item) => item.expiresAt > now);
    this.rank();
  }

  private rank(): void {
    const worth = new Map(this.queue.map((item) => [item, this.worth(item)]));
    this.queue.sort((a, b) => (worth.get(b) as number) - (worth.get(a) as number));
  }

  /** How long a message keeps: one that asks something, names the host or comes from a VIP keeps like a question. */
  private patience(event: LiveEvent): LiveEvent["kind"] {
    if (event.kind !== "chat") return event.kind;
    return isQuestion(event) || this.mentionsHost(event) || this.rankOf(event.viewer.id) ? "question" : "chat";
  }

  private mentionsHost(event: LiveEvent): boolean {
    return (event.kind === "chat" || event.kind === "question") && event.text.toLowerCase().includes(this.options.hostName.toLowerCase());
  }

  private drop(reason: string, overheard = false): TriageResult {
    this.dropped.set(reason, (this.dropped.get(reason) ?? 0) + 1);
    return overheard ? { queued: false, reason, overheard } : { queued: false, reason };
  }

  /** Returns a priority, or a string explaining why the event is dropped. */
  private score(event: LiveEvent): number | string {
    const memory = this.options.memory;
    switch (event.kind) {
      case "gift":
        return GIFT_PRIORITY + 15 * Math.log10(event.diamonds + 1);
      case "share":
        return this.isRepeatShare(event.viewer.id) ? "repeated share" : 50;
      case "follow":
        return 45;
      case "join":
        return memory.isReturning(event.viewer.id) ? 25 : "join from new viewer";
      case "question":
      case "chat": {
        const verdict = checkChatInput(event.text, this.options.blocklist);
        if (!verdict.ok) return verdict.reason;
        const flood = this.checkFlood(event.viewer.id, event.text);
        if (flood) return flood;
        let priority = event.kind === "question" ? 70 : 40;
        // A question without its "?" is still a question.
        if (event.kind === "chat" && !event.text.includes("?") && isQuestion(event)) priority += 15;
        // A gift power: their messages go before everyone else's chat (gifts still come first: GIFT_PRIORITY).
        const rank = this.rankOf(event.viewer.id);
        if (rank) priority += rank === "boss" ? 55 : 45;
        const text = event.text.toLowerCase();
        if (text.includes("?")) priority += 15;
        if (this.mentionsHost(event)) priority += 15;
        const record = memory.get(event.viewer.id);
        if (record && record.visits > 1) priority += 10;
        if (record && record.messages <= 1) priority += 5;
        if (text.replace(/[^\p{L}\p{N}]/gu, "").length < 4) priority -= 15;
        return priority;
      }
      default:
        return "not queueable";
    }
  }

  private checkFlood(viewerId: string, text: string): string | undefined {
    const now = this.now();
    const normalized = text.trim().toLowerCase();
    const recent = (this.history.get(viewerId) ?? []).filter((m) => now - m.at < DUPLICATE_WINDOW_MS);
    const inWindow = recent.filter((m) => now - m.at < FLOOD_WINDOW_MS);
    const repeated = recent.some((m) => m.text === normalized);
    recent.push({ text: normalized, at: now });
    this.history.set(viewerId, recent);
    if (this.history.size > 5_000) this.history.delete(this.history.keys().next().value as string);
    if (repeated) return "repeated message";
    if (inWindow.length >= FLOOD_MAX_MESSAGES) return "flooding";
    return undefined;
  }

  /**
   * Folds a gift into one already waiting from the same viewer (same gift),
   * so a burst of roses becomes one "ten roses" thank-you, not ten.
   */
  private mergeGift(event: Extract<LiveEvent, { kind: "gift" }>, ttl: number): QueueItem | undefined {
    this.prune();
    const index = this.queue.findIndex(
      (item) => item.event.kind === "gift" && item.event.viewer.id === event.viewer.id && item.event.giftName === event.giftName,
    );
    const item = this.queue[index];
    if (!item || item.event.kind !== "gift") return undefined;
    const combined: LiveEvent = { ...item.event, count: item.event.count + event.count, diamonds: item.event.diamonds + event.diamonds };
    const merged: QueueItem = {
      event: combined,
      events: [...item.events, event],
      priority: this.score(combined) as number,
      expiresAt: this.now() + ttl,
      queuedAt: item.queuedAt,
      seq: item.seq,
      ...(item.tags ? { tags: item.tags } : {}),
    };
    this.queue[index] = merged;
    this.rank();
    return merged;
  }

  private isRepeatShare(viewerId: string): boolean {
    const now = this.now();
    const last = this.shared.get(viewerId);
    if (last !== undefined && now - last < SHARE_THANKS_MS) return true;
    this.shared.set(viewerId, now);
    if (this.shared.size > 5_000) this.shared.delete(this.shared.keys().next().value as string);
    return false;
  }

  private isDuplicateQueued(text: string): boolean {
    const normalized = text.trim().toLowerCase();
    return this.queue.some(
      (item) =>
        (item.event.kind === "chat" || item.event.kind === "question") &&
        item.event.text.trim().toLowerCase() === normalized,
    );
  }
}
