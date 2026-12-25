import { type GoalKind, type GoalView, ROOM_EVENT_INFO, ROOM_MARKS, type RoomEvent, type RoomView } from "@tik-live/shared";
import { normalize } from "./games/answers";

const MIN = 60_000;
/** The stage stops for a goal this long, then the event starts. */
export const LAND_MS = 6_000;
/** The event diamonds open, and the taste of it that likes do. */
export const EVENT_MS = 3 * MIN;
export const TASTE_MS = 45_000;
export const ROBOT_EVENT_MS = MIN;
export const VOTE_MS = 30_000;
/** During an event likes keep it going: this much for each time they fill their bar, up to this much in all. */
const LIKES_ADD_MS = 30_000;
const LIKES_ADD_MAX_MS = 2 * MIN;
/** One gift worth several goals opens one event, this much longer for each goal more, up to this much. */
const OVER_ADD_MS = MIN;
const OVER_ADD_MAX_MS = 3 * MIN;
/** One person's words count this often. */
const SHOUT_GAP_MS = 1_200;

/** What each kind's bar aims at. A fixed number is a joke in a big room and out of reach in a small one, so it follows the room. */
interface Pace {
  /** How long the bar should take at the pace the room has. */
  minutes: number;
  /** Before there's a pace, all there is to go by is how many are watching. */
  perViewer: number;
  min: number;
  max: number;
  /** What one event counts toward the pace, at most: one lion isn't what the room does. */
  spike: number;
  windowMs: number;
  /** After this long without getting there, the bar comes down to what the room can still do. */
  easeMs: number;
}
const PACES: Record<GoalKind, Pace> = {
  likes: { minutes: 6, perViewer: 25, min: 100, max: 1_000_000, spike: Infinity, windowMs: 5 * MIN, easeMs: 9 * MIN },
  gifts: { minutes: 10, perViewer: 1.5, min: 30, max: 10_000, spike: 500, windowMs: 20 * MIN, easeMs: 14 * MIN },
};
/** Asked on top of the pace: a goal in sight makes people push. */
const STRETCH = 1.2;
const EASE_EVERY_MS = MIN;

/** A target people can hold in their heads. */
export function roundTarget(n: number): number {
  const step = n <= 100 ? 10 : n <= 1_000 ? 50 : n <= 10_000 ? 500 : 5_000;
  return Math.max(10, Math.ceil(n / step - 1e-9) * step);
}

class Meter {
  value = 0;
  level = 1;
  target: number;
  private since: number;
  private easedAt: number;
  private readonly log: Array<{ at: number; n: number }> = [];

  constructor(
    private readonly pace: Pace,
    private step: number | undefined,
    private readonly startedAt: number,
  ) {
    this.since = this.easedAt = startedAt;
    this.target = step ?? pace.min;
  }

  add(n: number, now: number): void {
    this.value += n;
    const last = this.log.at(-1);
    const counted = Math.min(n, this.pace.spike);
    if (last && now - last.at < 1_000) last.n += counted;
    else this.log.push({ at: now, n: counted });
    while (this.log.length && now - (this.log[0] as { at: number }).at > this.pace.windowMs) this.log.shift();
  }

  full(): boolean {
    return this.value >= this.target;
  }

  /** The bar was reached: a new one, with what was left over already in it (never enough to look half done). */
  next(over: number, viewers: number, now: number): void {
    this.level += 1;
    this.aim(viewers, now);
    this.value = Math.min(over, Math.floor(this.target / 2));
  }

  aim(viewers: number, now: number): void {
    this.since = this.easedAt = now;
    if (this.step) this.target = this.step;
    else this.target = roundTarget(Math.min(this.pace.max, Math.max(this.pace.min, this.log.length ? this.rate(now) * this.pace.minutes * STRETCH : viewers * this.pace.perViewer)));
  }

  /** It never goes up under people who are on their way. It comes down when it turns out to be too much. */
  ease(now: number): boolean {
    if (this.step || now - this.since < this.pace.easeMs || now - this.easedAt < EASE_EVERY_MS) return false;
    this.easedAt = now;
    const near = roundTarget(Math.max(this.pace.min, this.value * 1.1, this.value + this.rate(now) * 2));
    if (near >= this.target || near <= this.value) return false;
    this.target = near;
    return true;
  }

  setStep(step: number | undefined, viewers: number, now: number): boolean {
    if (step === this.step) return false;
    this.step = step;
    this.aim(viewers, now);
    return true;
  }

  shift(ms: number): void {
    this.since += ms;
    this.easedAt += ms;
  }

  private rate(now: number): number {
    const total = this.log.reduce((sum, entry) => sum + (now - entry.at <= this.pace.windowMs ? entry.n : 0), 0);
    return total / (Math.max(2 * MIN, Math.min(this.pace.windowMs, now - this.startedAt)) / MIN);
  }
}

/** What just happened to the room's goal, for the stage and the host. */
export type RoomHappening =
  | { type: "land"; event: RoomEvent; taste: boolean; by: string; lastsMs: number }
  | { type: "start"; event: RoomEvent; taste: boolean }
  | { type: "end"; event: RoomEvent; taste: boolean; counts: number[] }
  | { type: "vote"; options: RoomEvent[] }
  | { type: "next"; event: RoomEvent; votes: number };

type Phase = RoomView["phase"];

/**
 * The room's goal (ADR-0058): one event at a time that everyone watching
 * unlocks together. Diamonds open it, likes open a taste of it, and while
 * it's on, likes make it last. Either way, chat then votes, for free, on
 * the next; what's in the diamond bar stays in it.
 * It all runs on the clock: no model and no chance.
 */
export class RoomGoals {
  private phase: Phase = "fill";
  private event: RoomEvent;
  private until = 0;
  private lasts = 0;
  private taste = false;
  private added = 0;
  private waiting = false;
  private counts: number[] = [];
  private deck: RoomEvent[];
  private options: RoomEvent[] = [];
  private votes = new Map<string, { event: RoomEvent; weight: number }>();
  private readonly helpers: Record<GoalKind, Map<string, { name: string; n: number }>> = { likes: new Map(), gifts: new Map() };
  private thanks: string[] = [];
  private others = 0;
  private readonly shoutedAt = new Map<string, number>();
  private meters: Record<GoalKind, Meter>;
  private pausedAt: number | null = null;

  constructor(
    private readonly events: readonly RoomEvent[],
    private steps: Partial<Record<GoalKind, number>>,
    private readonly fullMs: number,
    now: number,
    /** Where this show's turn starts, so every stream doesn't open with the same one. */
    first = 0,
  ) {
    this.deck = events.map((_, i) => events[(i + first) % events.length] as RoomEvent);
    this.event = this.draw();
    this.meters = this.newMeters(now);
  }

  /** The stream really began, and this is who's watching: the first targets follow. */
  open(viewers: number, now: number): void {
    for (const kind of ["likes", "gifts"] as const) if (this.meters[kind].value === 0) this.meters[kind].aim(viewers, now);
  }

  /** Diamonds came in. Returns how many marks on the way they passed. */
  gift(id: string, name: string, diamonds: number, now: number): number {
    const meter = this.meters.gifts;
    const before = meter.value / meter.target;
    meter.add(diamonds, now);
    this.credit("gifts", id, name, diamonds);
    const after = meter.value / meter.target;
    // Reaching the goal is its own moment.
    return after >= 1 || this.phase !== "fill" ? 0 : ROOM_MARKS.filter((mark) => before < mark && after >= mark).length;
  }

  like(id: string, name: string, likes: number, now: number): void {
    if (likes <= 0) return;
    this.meters.likes.add(likes, now);
    this.credit("likes", id, name, likes);
  }

  /** A vote for the next event, by its word. One each, worth more when they gave (ADR-0057), and they can change their mind. */
  vote(id: string, text: string, weight = 1): boolean {
    if (this.phase !== "vote") return false;
    const word = normalize(text);
    const pick = this.options.find((event) => normalize(ROOM_EVENT_INFO[event].vote) === word);
    if (!pick) return false;
    this.votes.set(id, { event: pick, weight });
    return true;
  }

  /**
   * The event's word, typed while it's on. Undefined when it isn't one; null
   * when it is, but this person just typed it (it still isn't a message for the host).
   */
  shout(id: string, text: string, now: number): number | null | undefined {
    if (this.phase !== "on") return undefined;
    // "TOMATE TOMATE", "gooool": once each message, however it's stretched.
    const said = normalize(text).split(" ").map(squeeze);
    const words = ROOM_EVENT_INFO[this.event].words.map((word) => squeeze(normalize(word)));
    const index = words.indexOf(said[0] ?? "");
    if (index < 0 || said.some((word) => word !== said[0])) return undefined;
    if (now - (this.shoutedAt.get(id) ?? -Infinity) < SHOUT_GAP_MS) return null;
    this.shoutedAt.set(id, now);
    this.counts[index] = (this.counts[index] ?? 0) + 1;
    return index;
  }

  /** Moves things along. `free`: nothing else has the stage, so an event may start. */
  tick(free: boolean, viewers: number, now: number): RoomHappening[] {
    if (this.pausedAt !== null) return [];
    const happened: RoomHappening[] = [];
    const { likes, gifts } = this.meters;
    if (this.phase === "land" && now >= this.until) {
      this.phase = "on";
      this.until = now + this.lasts;
      happened.push({ type: "start", event: this.event, taste: this.taste });
    } else if (this.phase === "on") {
      // Somebody opened the real thing in the middle of its taste.
      if (this.taste && gifts.full() && free) return this.land(false, viewers, now);
      if (likes.full()) {
        if (this.added < LIKES_ADD_MAX_MS) {
          this.added += LIKES_ADD_MS;
          this.until += LIKES_ADD_MS;
          this.lasts += LIKES_ADD_MS;
        }
        likes.next(0, viewers, now);
        this.helpers.likes.clear();
      }
      if (now >= this.until) {
        happened.push({ type: "end", event: this.event, taste: this.taste, counts: [...this.counts] });
        this.shoutedAt.clear();
        // After a taste too: a room that likes and rarely gives would unlock the same event all night (ADR-0069).
        this.deck.push(this.event);
        this.options = [this.draw(), this.draw()];
        this.votes.clear();
        this.phase = "vote";
        this.until = now + VOTE_MS;
        happened.push({ type: "vote", options: this.options });
      }
    } else if (this.phase === "vote" && now >= this.until) {
      const [first, second] = this.tally() as [Tally, Tally];
      const winner = second.votes > first.votes ? second : first;
      const loser = winner === first ? second : first;
      // What lost comes back before the rest have all had a turn.
      this.deck.splice(Math.min(2, this.deck.length), 0, loser.event);
      this.event = winner.event;
      this.options = [];
      this.phase = "fill";
      happened.push({ type: "next", event: winner.event, votes: winner.votes });
    }
    if (this.phase === "fill") {
      const due = gifts.full() ? "gifts" : likes.full() ? "likes" : null;
      this.waiting = due !== null && !free;
      if (due && free) return [...happened, ...this.land(due === "likes", viewers, now)];
      if (!due) {
        gifts.ease(now);
        likes.ease(now);
      }
    }
    return happened;
  }

  /** An event has the stage: the show's other things wait for it. */
  busy(): boolean {
    return this.phase === "land" || this.phase === "on" || this.waiting;
  }

  /** The event that's on right now, if one is. */
  on(): RoomEvent | null {
    return this.phase === "on" ? this.event : null;
  }

  /** Something else took the show over for a while: every clock stops until `resume`. */
  pause(now: number): void {
    this.pausedAt ??= now;
  }

  resume(now: number): void {
    if (this.pausedAt === null) return;
    const away = now - this.pausedAt;
    this.pausedAt = null;
    this.until += away;
    for (const meter of Object.values(this.meters)) meter.shift(away);
  }

  setSteps(steps: Partial<Record<GoalKind, number>>, viewers: number, now: number): boolean {
    this.steps = steps;
    const likes = this.meters.likes.setStep(steps.likes, viewers, now);
    return this.meters.gifts.setStep(steps.gifts, viewers, now) || likes;
  }

  reset(viewers: number, now: number): void {
    if (this.phase === "vote") {
      this.deck.push(...this.options);
      this.options = [];
      this.event = this.draw();
    }
    this.phase = "fill";
    this.waiting = this.taste = false;
    this.pausedAt = null;
    this.votes.clear();
    this.shoutedAt.clear();
    this.helpers.likes.clear();
    this.helpers.gifts.clear();
    this.thanks = [];
    this.others = 0;
    this.meters = this.newMeters(now);
    this.open(viewers, now);
  }

  bars(): GoalView[] {
    return (["likes", "gifts"] as const).map((kind) => {
      const { value, target, level } = this.meters[kind];
      return { kind, value: Math.floor(value), target, level };
    });
  }

  view(now: number): RoomView {
    const { phase } = this;
    return {
      phase,
      event: this.event,
      leftMs: phase === "fill" ? 0 : Math.max(0, this.until - (this.pausedAt ?? now)),
      lastsMs: phase === "land" || phase === "on" ? this.lasts : this.fullMs,
      taste: this.taste && (phase === "land" || phase === "on"),
      waiting: this.waiting,
      counts: phase === "on" ? this.counts : [],
      thanks: this.thanks,
      others: this.others,
      options: phase === "vote" ? this.tally() : [],
    };
  }

  /** Changes when the stage needs to hear about it: not with the seconds going by, or the bars. */
  key(): string {
    return [this.phase, this.event, this.phase === "fill" ? "" : this.until, this.taste, this.waiting, this.counts.join("/"), this.votes.size, this.tally().map((option) => option.votes).join("/")].join("|");
  }

  /** For the host's brief: what's being filled, with what, and for what. */
  describe(now: number, likesToo = true): string {
    const info = ROOM_EVENT_INFO[this.event];
    const en = (n: number) => n.toLocaleString("en-US");
    const left = (kind: GoalKind) => en(Math.max(0, Math.ceil(this.meters[kind].target - this.meters[kind].value)));
    const seconds = Math.max(0, Math.round((this.until - now) / 1000));
    if (this.phase === "vote") {
      return `chat is voting for free on the next room event, ${seconds} s left: ${this.tally().map((option) => `type ${ROOM_EVENT_INFO[option.event].vote} for "${ROOM_EVENT_INFO[option.event].name}" (${option.votes})`).join(" or ")}`;
    }
    if (this.phase === "on" || this.phase === "land") {
      const typed = info.words.map((word, i) => `${word} ${this.counts[i] ?? 0} times`).join(", ");
      return `the room event "${info.name}" is on, ${seconds} s left${typed ? `; chat has typed ${typed}` : ""}`;
    }
    if (this.waiting) return `the room just unlocked "${info.name}": it starts as soon as this game is over`;
    return `the room is unlocking the event "${info.name}" (${info.about}): ${left("gifts")} more diamonds from everyone together open it for ${Math.round(this.fullMs / MIN)} min${likesToo ? `, and ${left("likes")} more likes open a ${TASTE_MS / 1000}-second taste of it` : ""}`;
  }

  // ---- internals ------------------------------------------------------------------

  private land(taste: boolean, viewers: number, now: number): RoomHappening[] {
    const kind: GoalKind = taste ? "likes" : "gifts";
    const meter = this.meters[kind];
    const over = meter.value - meter.target;
    const extra = taste ? 0 : Math.min(OVER_ADD_MAX_MS, Math.floor(over / meter.target) * OVER_ADD_MS);
    const helpers = [...this.helpers[kind].values()].sort((a, b) => b.n - a.n);
    this.helpers[kind].clear();
    this.thanks = helpers.slice(0, 3).map((helper) => helper.name);
    this.others = Math.max(0, helpers.length - this.thanks.length);
    meter.next(taste ? 0 : over % meter.target, viewers, now);
    this.phase = "land";
    this.taste = taste;
    this.waiting = false;
    this.added = 0;
    this.counts = ROOM_EVENT_INFO[this.event].words.map(() => 0);
    this.lasts = taste ? TASTE_MS : this.fullMs + extra;
    this.until = now + LAND_MS;
    return [{ type: "land", event: this.event, taste, by: this.thanksLine(), lastsMs: this.lasts }];
  }

  private thanksLine(): string {
    if (!this.thanks.length) return "everyone";
    return `${this.thanks.join(", ")}${this.others ? ` and ${this.others} more` : ""}`;
  }

  private tally(): Tally[] {
    return this.options.map((event) => ({ event, votes: [...this.votes.values()].reduce((sum, vote) => sum + (vote.event === event ? vote.weight : 0), 0) }));
  }

  private draw(): RoomEvent {
    return this.deck.shift() as RoomEvent;
  }

  private credit(kind: GoalKind, id: string, name: string, n: number): void {
    const helpers = this.helpers[kind];
    const before = helpers.get(id);
    if (!before && helpers.size >= 5_000) return;
    helpers.set(id, { name, n: (before?.n ?? 0) + n });
  }

  private newMeters(now: number): Record<GoalKind, Meter> {
    return { likes: new Meter(PACES.likes, this.steps.likes, now), gifts: new Meter(PACES.gifts, this.steps.gifts, now) };
  }
}

interface Tally {
  event: RoomEvent;
  votes: number;
}

/** "goooool" is "gol". */
function squeeze(word: string): string {
  return word.replace(/(.)\1+/gu, "$1");
}
