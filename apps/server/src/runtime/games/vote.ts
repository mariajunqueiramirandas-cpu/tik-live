import { GAME_LABELS, type GameKind } from "@tik-live/shared";
import { normalize } from "./answers";

/** Games chat can pick for the loop's last segment (a poll has no winners, so it's not one). */
export const VOTABLE: readonly GameKind[] = ["trivia", "riddle", "potato", "fastest", "scramble", "tug", "truefalse", "math", "number"];
export const VOTE_OPTIONS = 3;

/** "2", "#2", "2!", or the option's name ("charadas"); undefined for anything else. */
export function readBallot(text: string, labels: readonly string[]): number | undefined {
  const digit = /^#?\s*([1-9])\s*!*$/.exec(text.trim());
  if (digit) {
    const index = Number(digit[1]) - 1;
    return index < labels.length ? index : undefined;
  }
  const said = normalize(text);
  if (!said) return undefined;
  const index = labels.findIndex((label) => normalize(label) === said);
  return index === -1 ? undefined : index;
}

/** The options for a loop: a different trio of games each loop, in a fixed rotation. */
export function voteOptions(loop: number): GameKind[] {
  const out: GameKind[] = [];
  for (let i = 0; i < VOTE_OPTIONS; i++) out.push(VOTABLE[(loop * VOTE_OPTIONS + i) % VOTABLE.length] as GameKind);
  return out;
}

/**
 * A vote by chat: one ballot per viewer (the first counts, for more when
 * they gave, ADR-0057), read from a number or the option's name.
 */
export class ChatVote {
  private readonly ballots = new Map<string, number>();
  private readonly counts: number[];

  constructor(readonly labels: readonly string[]) {
    this.counts = labels.map(() => 0);
  }

  /** Counts a chat message as a ballot. True when it was one (so it isn't queued for the host). */
  cast(viewerId: string, text: string, weight = 1): boolean {
    const choice = readBallot(text, this.labels);
    if (choice === undefined) return false;
    if (!this.ballots.has(viewerId)) {
      this.ballots.set(viewerId, choice);
      this.counts[choice] = (this.counts[choice] ?? 0) + weight;
    }
    return true;
  }

  tally(): number[] {
    return [...this.counts];
  }

  total(): number {
    return this.ballots.size;
  }

  /** The most-voted option (a tie goes to the first listed), or null when nobody voted. */
  leader(): number | null {
    return this.ballots.size === 0 ? null : this.counts.indexOf(Math.max(...this.counts));
  }
}

/**
 * Chat picks the minigame the loop's last segment plays (ADR-0029). A game
 * round's own answers are the game's first.
 */
export class FinalVote extends ChatVote {
  constructor(readonly options: readonly GameKind[]) {
    super(options.map((kind) => GAME_LABELS[kind]));
  }

  /** The most-voted game, or null when nobody voted. */
  winner(): GameKind | null {
    const leader = this.leader();
    return leader === null ? null : (this.options[leader] ?? null);
  }
}

/** Party games: a viewer's own pick always offers one of them (ADR-0039). */
const PARTY: readonly GameKind[] = ["tug", "potato"];

/** Three different games for a viewer to pick from, one of them a party game, never the one that just played. */
export function pickOptions(random: () => number, exclude?: GameKind): GameKind[] {
  const pool = VOTABLE.filter((kind) => kind !== exclude);
  const party = PARTY.filter((kind) => kind !== exclude);
  const first = party[Math.floor(random() * party.length)] as GameKind;
  const rest = pool.filter((kind) => kind !== first);
  const out = [first];
  while (out.length < VOTE_OPTIONS && rest.length) out.push(rest.splice(Math.floor(random() * rest.length), 1)[0] as GameKind);
  // The party game isn't always first.
  return out.sort(() => random() - 0.5);
}

/**
 * One viewer picks the next game (ADR-0039): a gift power, or the raffle's
 * prize. Only their message counts, by number or by the game's name.
 */
export class SoloPick {
  choice: GameKind | null = null;

  constructor(
    readonly viewerId: string,
    readonly name: string,
    readonly options: readonly GameKind[],
    readonly reason: "gift" | "raffle" | "king",
  ) {}

  get labels(): string[] {
    return this.options.map((kind) => GAME_LABELS[kind]);
  }

  /** Their choice, if this is it. True when the message was their pick (so it isn't queued for the host). */
  cast(viewerId: string, text: string): boolean {
    if (viewerId !== this.viewerId || this.choice) return false;
    const index = readBallot(text, this.labels);
    if (index === undefined) return false;
    this.choice = this.options[index] ?? null;
    return true;
  }
}
