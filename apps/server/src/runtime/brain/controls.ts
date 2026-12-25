import { GAME_KINDS, type GameKind, type LiveEvent, type Sound } from "@tik-live/shared";
import type { Logger } from "../../log";
import { ChatVote } from "../games/vote";
import { checkChatInput, containsBlockedTerm, containsContactInfo, looksLikeInjection } from "../safety/rules";
import { ANNOUNCED, plain, type ControlName, type HostControl } from "./control-tags";
import { displayName, type TurnKind, type TurnPlan } from "./prompt";

/**
 * The host's hand on its own show (ADR-0059). It asks with a tag in a line of
 * speech; this decides. Every request is looked at twice: when the line is
 * written, and again as it goes on stage, which is when it takes effect. One
 * that can't happen anymore takes the line that announced it with it, so the
 * host is never left promising something the stage doesn't do.
 *
 * What the show does by itself stays underneath: a host that asks for nothing
 * gets the show it always had. Gifts, prizes, goals, scores and safety aren't
 * here, and never go here.
 */

/** Vote, game and challenge change what the whole room is doing: this long apart, whichever they are. */
const BIG_GAP_MS = 90_000;
const VOTE_GAP_MS = 3 * 60_000;
const GAME_GAP_MS = 2 * 60_000;
const SHOW_GAP_MS = 45_000;
const LATER_GAP_MS = 90_000;
/** A kept idea comes back once it's had time to be forgotten. */
export const LATER_REST_MS = 2 * 60_000;
/** How long chat has to vote: what viewers see is a few seconds behind, and typing takes a few more. */
export const VOTE_MS = 40_000;
export const HOST_GAME_ROUNDS = 3;
/** `[stay]`: this much longer on the segment, and no automatic game or challenge for a while. */
export const STAY_MS = 2 * 60_000;
export const HOLD_MS = 90_000;
/** `[next]`: a subject gets this long before it can be called dead. */
const NEXT_MIN_MS = 2 * 60_000;
/** A message goes on screen only if it fits there, and only while it's part of the conversation. */
const SHOW_CHARS = 60;
const SHOW_AGE_MS = 90_000;
const VOTE_MIN_VIEWERS = 2;
/**
 * The host takes the lead (ADR-0070): with nothing for the room to do for
 * this long, a turn that's up to the host is told to start something, and
 * again after a while if it didn't.
 */
const LEAD_AFTER_MS = 75_000;
const LEAD_AGAIN_MS = 60_000;
/** What gives the whole room something to do. */
const MOVES: ReadonlySet<ControlName> = new Set(["vote", "game", "challenge", "robot"]);

/** Turns where the choice of what comes next is the host's. Gifts, game rounds and announcements have their own. */
const FREE_TURNS: ReadonlySet<TurnKind> = new Set(["react", "show", "filler", "thread", "request", "segment_change"]);

/** The show as the controls see it, and what they can do to it. */
export interface ControlRoom {
  /** The creator lets the host do this, and the show is on. */
  on(): boolean;
  viewers(): number;
  /** The robot is playing (ADR-0053): it has the stage. */
  arcade(): boolean;
  /** The robot may come in for a visit now, as far as the show goes; or the one here may be sent off after this run (ADR-0060). */
  robotMayCome(): boolean;
  robotMayGo(): boolean;
  callRobot(): void;
  sendRobotOff(): void;
  /** Something with a clock has the room: a game, the podium, a challenge, the final vote, a viewer's pick, a gift waiting. */
  busy(): boolean;
  /** Nothing is under the character, so a message can go there. */
  stageFree(): boolean;
  challengesOn(): boolean;
  /** When the last challenge started, whoever started it. */
  lastChallengeAt(): number;
  gamesOn(): boolean;
  lastGame(): { kind: GameKind | null; endedAt: number };
  segment(): {
    startedAt: number;
    /** Planned by the show itself, not by the creator (theirs is never cut short, ADR-0044). */
    auto: boolean;
    /** Another segment follows it. */
    more: boolean;
    /** Its game hasn't been played yet. */
    gameDue: boolean;
  };
  startGame(kind: GameKind): boolean;
  startChallenge(kind: "likes" | "chat", word: string | undefined): void;
  putUp(text: string, by: string): void;
  stretch(ms: number): void;
  wrapUp(): void;
  startWith(option: number): void;
  keepIdea(text: string): void;
  /** Something for the host to tell the room. */
  tell(cue: { note: string; line: string; history: string; at: number }): void;
  sound(sound: Sound): void;
  blocklist(): readonly string[];
  /** A viewer's message, before it's printed on stage. */
  reviewMessage(text: string): Promise<boolean>;
  random(): number;
  log?: Logger;
}

/** A control whose line is on its way to air. */
export interface ReadyControl {
  name: ControlName;
  /** The line told viewers about it: they go together or not at all. */
  announced: boolean;
  /** Words it puts on stage, reviewed with the line that brings them. */
  onScreen?: string;
  stillOpen(): boolean;
  /** Does it. False when it couldn't anymore, and nothing happened. */
  run(): boolean;
}

export class HostControls {
  private vote: { ballot: ChatVote; title: string; closesAt: number } | null = null;
  private bigAt = -Infinity;
  private voteAt = -Infinity;
  private gameAt = -Infinity;
  private showAt = -Infinity;
  private laterAt = -Infinity;
  private holdUntil = -Infinity;
  private openedAt = -Infinity;
  private ledAt = -Infinity;
  /** The segment the host already stretched, and the one it wrapped up (by when each started). */
  private stretched: number | null = null;
  private wrapped: number | null = null;
  private readonly counts = new Map<ControlName, { used: number; refused: number }>();

  constructor(
    private readonly room: ControlRoom,
    private readonly now: () => number,
  ) {}

  // ---- what's open -------------------------------------------------------------------

  /** Adds to a plan what the host may do in it. A plan where nothing is open comes back as it was. */
  offer(plan: TurnPlan | undefined): TurnPlan | undefined {
    if (!plan || !FREE_TURNS.has(plan.kind)) return plan;
    const open = (["vote", "game", "challenge", "show", "stay", "next", "later", "robot", "back"] as const).filter((name) => {
      // The segment's already changing, and only a message in front of the host can go on screen.
      if (plan.kind === "segment_change" && (name === "stay" || name === "next")) return false;
      if (name === "show" && !plan.items.some((item) => item.event.kind === "chat" || item.event.kind === "question")) return false;
      // Told to do something now, not later. Staying on a talk that's going well, or leaving a dead one, is doing something.
      if (plan.lead && name === "later") return false;
      return this.isOpen(name);
    });
    return open.length ? { ...plan, controls: open } : plan;
  }

  /** The show just opened: the room has its first minutes before anything is asked of the host. */
  showOpened(now = this.now()): void {
    this.openedAt = now;
  }

  /**
   * It's time the host started something: the room has had nothing to do for
   * a while, whoever started the last thing, and there's a move open. True
   * once, then not again for a minute, so the turns between stay its own.
   */
  takeLead(now = this.now()): boolean {
    const last = Math.max(this.openedAt, this.bigAt, this.room.lastGame().endedAt, this.room.lastChallengeAt());
    if (now - last < LEAD_AFTER_MS || now - this.ledAt < LEAD_AGAIN_MS || this.holding(now)) return false;
    if (![...MOVES].some((name) => this.isOpen(name))) return false;
    this.ledAt = now;
    this.room.log?.debug("nothing going on for a while: the host is told to start something");
    return true;
  }

  private isOpen(name: ControlName): boolean {
    const { room } = this;
    const now = this.now();
    if (!room.on()) return false;
    if (name === "later") return now - this.laterAt >= LATER_GAP_MS;
    if (name === "back") return room.robotMayGo();
    // The robot's game is the show: its rules say who does what to it.
    if (room.arcade()) return false;
    switch (name) {
      case "start":
        return true;
      case "vote":
        return this.clear(now) && now - this.voteAt >= VOTE_GAP_MS && room.viewers() >= VOTE_MIN_VIEWERS;
      case "challenge":
        return this.clear(now) && room.challengesOn() && now - room.lastChallengeAt() >= VOTE_GAP_MS && room.viewers() >= VOTE_MIN_VIEWERS;
      case "game":
        return this.clear(now) && room.gamesOn() && room.viewers() >= 1 && now - Math.max(this.gameAt, room.lastGame().endedAt) >= (this.gameAt === -Infinity ? BIG_GAP_MS : GAME_GAP_MS);
      case "robot":
        return this.clear(now) && room.viewers() >= 1 && room.robotMayCome();
      case "show":
        return !room.busy() && room.stageFree() && now - this.showAt >= SHOW_GAP_MS;
      case "stay":
        return room.segment().more && ![this.stretched, this.wrapped].includes(room.segment().startedAt);
      case "next": {
        const segment = room.segment();
        return this.wrapped !== segment.startedAt && !room.busy() && !this.vote && segment.auto && segment.more && !segment.gameDue && now - segment.startedAt >= NEXT_MIN_MS;
      }
    }
  }

  /** The room is free for something new. */
  private clear(now: number): boolean {
    return !this.room.busy() && this.vote === null && now - this.bigAt >= BIG_GAP_MS;
  }

  // ---- a request ----------------------------------------------------------------------

  /**
   * A tag the host wrote: ready to go with its line, or null when it can't
   * happen. `offered` is what this turn's brief said was open; `message`
   * finds what a viewer wrote by the id the host saw.
   */
  request(control: HostControl | { name: ControlName; unreadable: true }, offered: readonly ControlName[], message: (id: number) => LiveEvent | undefined): ReadyControl | null {
    const { name } = control;
    const refuse = (why: string): null => {
      this.count(name).refused += 1;
      this.room.log?.debug(`the host asked for ${name} and didn't get it: ${why}`);
      return null;
    };
    if ("unreadable" in control) return refuse("the tag couldn't be read");
    if (!offered.includes(name) || !this.isOpen(name)) return refuse("it isn't open now");
    const act = this.prepare(control, message);
    if (typeof act === "string") return refuse(act);
    return {
      name,
      announced: ANNOUNCED.has(name),
      ...(act.onScreen ? { onScreen: act.onScreen } : {}),
      stillOpen: () => this.isOpen(name),
      run: () => {
        if (!this.isOpen(name) || act.run() === false) {
          this.count(name).refused += 1;
          return false;
        }
        this.count(name).used += 1;
        this.room.log?.info(`the host used ${name}`);
        return true;
      },
    };
  }

  /** What a control does, or why it can't. */
  private prepare(control: HostControl, message: (id: number) => LiveEvent | undefined): { onScreen?: string; run(): boolean | void } | string {
    const { room } = this;
    switch (control.name) {
      case "start":
        return { run: () => room.startWith(control.option) };
      case "vote": {
        const words = [control.title, ...control.options].join(" ");
        if (!this.isClean(words)) return "its words don't pass the rules";
        return { onScreen: `${control.title} ${control.options.join(" / ")}`, run: () => this.openVote(control.title, control.options) };
      }
      case "game": {
        const last = room.lastGame().kind;
        const pool = GAME_KINDS.filter((kind) => kind !== last);
        const kind = control.kind ?? (pool[Math.floor(room.random() * pool.length)] as GameKind);
        return {
          run: () => {
            if (!room.startGame(kind)) return false;
            this.gameAt = this.bigAt = this.now();
          },
        };
      }
      case "challenge": {
        const word = control.kind === "chat" ? control.word : undefined;
        if (word && !this.isClean(word)) return "its word doesn't pass the rules";
        return {
          ...(word ? { onScreen: word } : {}),
          run: () => {
            this.bigAt = this.now();
            room.startChallenge(control.kind, word);
          },
        };
      }
      case "show":
        return this.prepareMessage(message(control.id));
      case "robot":
        return {
          run: () => {
            this.bigAt = this.now();
            room.callRobot();
          },
        };
      case "back":
        return { run: () => room.sendRobotOff() };
      case "stay":
        return {
          run: () => {
            this.stretched = room.segment().startedAt;
            this.holdUntil = this.now() + HOLD_MS;
            room.stretch(STAY_MS);
          },
        };
      case "next":
        return {
          run: () => {
            this.wrapped = room.segment().startedAt;
            this.holdUntil = -Infinity;
            room.wrapUp();
          },
        };
      case "later": {
        if (!this.isClean(control.idea)) return "the idea doesn't pass the rules";
        return {
          run: () => {
            this.laterAt = this.now();
            room.keepIdea(control.idea);
          },
        };
      }
    }
  }

  /** A viewer's words go up only once the moderator has passed them; it reads them while the line's voice is made. */
  private prepareMessage(event: LiveEvent | undefined): { run(): boolean | void } | string {
    if (!event || (event.kind !== "chat" && event.kind !== "question")) return "there's no such message";
    const blocklist = this.room.blocklist();
    const text = plain(event.text);
    const by = plain(displayName(event.viewer, blocklist));
    if (this.now() - event.at > SHOW_AGE_MS) return "the message is old";
    if (text.length > SHOW_CHARS || !/[\p{L}\p{N}]/u.test(text)) return "the message doesn't fit the screen";
    if (!by || by === "visitante" || !checkChatInput(event.text, blocklist).ok) return "the message or its name doesn't pass the rules";
    let passed = false;
    void this.room
      .reviewMessage(text)
      .then((ok) => (passed = ok))
      .catch(() => {});
    return {
      run: () => {
        if (!passed) return false;
        this.showAt = this.now();
        this.room.putUp(text, by);
      },
    };
  }

  private isClean(text: string): boolean {
    return !containsBlockedTerm(text, this.room.blocklist()) && !containsContactInfo(text) && !looksLikeInjection(text);
  }

  // ---- the quick vote -----------------------------------------------------------------

  private openVote(title: string, options: string[]): void {
    const now = this.now();
    this.vote = { ballot: new ChatVote(options), title, closesAt: now + VOTE_MS };
    this.voteAt = this.bigAt = now;
    this.room.sound("start");
  }

  /** Chat is voting on something the host asked. */
  voting(): boolean {
    return this.vote !== null;
  }

  /** Counts a chat message as a ballot, for more when the viewer gave (ADR-0057). True when it was one. */
  cast(viewerId: string, text: string, weight: number): boolean {
    return this.vote?.ballot.cast(viewerId, text, weight) ?? false;
  }

  /** The vote as the stage and the studio show it. */
  voteView(): { title: string; options: string[]; tally: number[]; closesAt: number } | null {
    const vote = this.vote;
    return vote && { title: vote.title, options: [...vote.ballot.labels], tally: vote.ballot.tally(), closesAt: vote.closesAt };
  }

  /** The vote as the host may see it. */
  context(now = this.now()): string | undefined {
    const vote = this.vote;
    if (!vote) return undefined;
    return `Your vote is on screen, ${Math.max(0, Math.ceil((vote.closesAt - now) / 1000))} s left (type the number): "${vote.title}" ${tallied(vote.ballot)}.`;
  }

  /** Closes the vote when its time is up, and has the host say how it went. */
  tick(now = this.now()): void {
    const vote = this.vote;
    if (!vote || now < vote.closesAt) return;
    this.vote = null;
    const winner = vote.ballot.leader();
    if (winner === null) {
      this.room.tell({
        at: now,
        note: `Nobody voted on "${vote.title}". Joke about it in one line, decide it yourself, and move on.`,
        line: "Ninguém votou? Então decido eu!",
        history: `Nobody voted on "${vote.title}".`,
      });
      return;
    }
    const label = vote.ballot.labels[winner] as string;
    this.room.sound("reveal");
    this.room.tell({
      at: now,
      note: `Chat voted on "${vote.title}": ${tallied(vote.ballot)}. Say what won and react like it matters to you: gloat if they're with you, protest if they aren't.`,
      line: `O chat decidiu: ${label}!`,
      history: `Chat voted on "${vote.title}": ${tallied(vote.ballot)}.`,
    });
  }

  // ---- the rest of the show -------------------------------------------------------------

  /** The host is keeping the talk going, or chat is voting: the show's own game and challenge wait. */
  holding(now = this.now()): boolean {
    return this.vote !== null || (now < this.holdUntil && this.room.on());
  }

  /** The robot took the stage: chat's messages are its pushes now. */
  closeVote(): void {
    this.vote = null;
  }

  /** How often the host used each control and how often it was told no, this stream. */
  usage(): Record<string, { used: number; refused: number }> {
    return Object.fromEntries([...this.counts].map(([name, count]) => [name, { ...count }]));
  }

  /** A stream's controls belong to it. */
  clearStream(): void {
    const usage = Object.entries(this.usage());
    if (usage.length) this.room.log?.info(`host controls: ${usage.map(([name, { used, refused }]) => `${name} ${used} used, ${refused} refused`).join("; ")}`);
    this.counts.clear();
    this.vote = null;
    this.bigAt = this.voteAt = this.gameAt = this.showAt = this.laterAt = this.holdUntil = this.openedAt = this.ledAt = -Infinity;
    this.stretched = this.wrapped = null;
  }

  private count(name: ControlName): { used: number; refused: number } {
    let count = this.counts.get(name);
    if (!count) this.counts.set(name, (count = { used: 0, refused: 0 }));
    return count;
  }
}

function tallied(ballot: ChatVote): string {
  const tally = ballot.tally();
  return ballot.labels.map((label, i) => `${i + 1}) ${label}: ${tally[i] ?? 0}`).join(", ");
}

// ---- opening the show -------------------------------------------------------------------

/** Ways into a show that aren't "welcome, everyone". The show draws a few, so two streams don't open alike; the host picks. */
const OPENINGS: readonly string[] = [
  "in the middle of a thought, as if the camera caught you mid-sentence",
  "with a hot take nobody asked for, ready to fight for it",
  "with a dare for whoever is watching right now",
  "with a tiny story about something absurd that just happened in here",
  "acting like you didn't notice you were already live",
  "with silly breaking news, read like it's the end of the world",
  "with a bold prediction about how tonight's live ends",
  "with a question anyone can answer in one word",
  "complaining, with love, about something in your character's life",
  "confessing a harmless secret in a low voice",
];
const LAST_STREAM_OPENING = "picking up something from last stream (a joke, a promise, a fight you lost)";

/** How the host may open this stream: a few ways in, and the segments it may start from. */
export function openingNote(options: { random: () => number; lastStream: boolean; segments: ReadonlyArray<{ title: string }> }): string {
  const pool = [...OPENINGS];
  const ways = options.lastStream ? [LAST_STREAM_OPENING] : [];
  while (ways.length < 3) ways.push(pool.splice(Math.floor(options.random() * pool.length), 1)[0] as string);
  const others = options.segments.slice(1).map((segment, i) => `[start: ${i + 2}] "${segment.title}"`);
  const start = others.length ? ` You may begin with another segment instead, if it suits you more: ${others.join(", ")}. Put its tag in the line that introduces it.` : "";
  return `How you begin is your call: ${ways.join("; ")}; or something better. Never a stock welcome. Let people know who you are along the way.${start}`;
}

