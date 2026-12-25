import {
  autoShow,
  type Challenge,
  clip,
  GAME_KINDS,
  GAME_LABELS,
  hostPicksMusic,
  isAutoSegment,
  LEADER_BOARDS,
  LEADERS_MAX,
  UP_NEXT_MAX,
  type ArcadeKind,
  type ArcadeState,
  type Effect,
  type GameConfig,
  type GameKind,
  type GiftAsks,
  type GiftPowers,
  type GiftSumView,
  type KingView,
  type GoalView,
  ROBOT_EVENTS,
  ROOM_EVENT_INFO,
  type RoomEvent,
  type RoomView,
  SHOW_EVENTS,
  type LeaderBoard,
  type LeaderRow,
  type LikeRaceView,
  type LiveEvent,
  type Persona,
  RETIRED_GAME_KINDS,
  festiveAt,
  festiveNote,
  giftSound,
  type PerksCard,
  runOfShow,
  seededRandom,
  type Segment,
  segmentKey,
  type ShowFocus,
  showMode,
  type ShowMode,
  type Sound,
  type SupportCard,
  type Ticker,
  type UpNextItem,
  type UpNextKind,
  type Viewer,
} from "@tik-live/shared";
import type { Logger } from "../../log";
import { ArcadeSession } from "../arcade/session";
import { type Caller, RobotVisits } from "../arcade/visits";
import type { GameMaster } from "../games/master";
import type { LoopRanking } from "../games/ranking";
import { FinalVote, pickOptions, SoloPick, voteOptions } from "../games/vote";
import { niceTarget, RoomChallenge } from "../challenges";
import { EVENT_MS, ROBOT_EVENT_MS, RoomGoals, type RoomHappening } from "../goals";
import { ROBOT_STORMS, ROOM_NOTES } from "../room-events";
import { KING_MIN, Throne } from "../king";
import { GiftPerks, PATRON_MS, perksCard, perksSummary, type Unlock, voteWeight } from "../perks";
import { nicknameAllowed, StagePowers } from "../stage-powers";
import { arcadeTicker, supportTicker } from "../ticker";
import { levelOf } from "./fans";
import { HostControls, LATER_REST_MS, openingNote, HOST_GAME_ROUNDS } from "./controls";
import { fade, GIFT_MOMENT_DIAMONDS, type Moment, restWorth, smallGiftWorth, takeFloor, WORTH, WORTH_SAYING } from "./floor";
import { GIFT_WINDOW_MS, LIKE_WINDOW_MS, RollingBoard } from "../leaderboards";
import { SegmentMeter, type SegmentScores } from "../segment-scores";
import type { CueMeta, SpeechPipeline } from "../voice/pipeline";
import type { Chronicler } from "./chronicle";
import type { RoomEntry } from "./conversation";
import type { HostActions, HostBrain } from "./host";
import type { HostFacts } from "./host-facts";
import type { ViewerMemory } from "./memory";
import { describeClock, displayName, type TurnKind, type TurnPlan } from "./prompt";
import { isQuestion, type QueueItem, type Triage, type TriageResult } from "./triage";
import { TurnEngine } from "./turns";

export interface StreamStats {
  viewers: number;
  likes: number;
  diamonds: number;
  messages: number;
  follows: number;
  shares: number;
  joins: number;
  gifts: number;
  peakViewers: number;
  uptimeMinutes: number;
}

/** Visual side effects the director triggers directly, without waiting for speech. */
export interface StageNotifier {
  /** `debut`: the first gift this viewer ever sent here (ADR-0054). */
  alert(event: LiveEvent, extra?: { debut?: boolean }): void;
  segment(segment: Segment): void;
  stats(stats: { viewers: number; likes: number }): void;
  fx?(fx: Effect, intensity?: number): void;
  sfx?(sound: Sound): void;
  /** What's coming up on the show, soonest first (ADR-0028). */
  schedule?(items: UpNextItem[]): void;
  /** Chat's vote on the last segment's game, or null when it closes (ADR-0029). With `by`, one viewer's pick (ADR-0039). */
  vote?(vote: { title: string; options: string[]; tally: number[]; by?: string } | null): void;
  /** A ranking: the top likers over the last 15 minutes, or gifters over the last hour. */
  leaders?(board: LeaderBoard, rows: LeaderRow[], windowMin: number): void;
  /** The "how to support the show" card, or null to put the rankings back (ADR-0032). */
  support?(card: SupportCard | null): void;
  /** How full the room's bars are; an empty list hides them (ADR-0058). */
  goals?(goals: GoalView[]): void;
  /** What they unlock and where that stands, or null when goals are off (ADR-0058). */
  room?(room: RoomView | null): void;
  /** Things of the event on stage fly at the host: chat typed its word (ADR-0058). */
  toss?(event: RoomEvent, word: number, n: number, by?: string): void;
  /** A viewer just reached a new fan level (ADR-0037). */
  fanLevel?(name: string, level: number): void;
  /** A big call to people scrolling past, or null to take it down (ADR-0037). With `by`, what that viewer wrote (ADR-0059). */
  hook?(text: string | null, by?: string): void;
  /** What each gift unlocks, big under the character, or null to take it down (ADR-0039, ADR-0041). */
  perks?(card: PerksCard | null): void;
  /** The always-on support ticker, or null to take it down (ADR-0041). */
  ticker?(ticker: Ticker | null): void;
  /** The king of the live and how long their reign has left, or null when it ends (ADR-0039). */
  /** What the last gifter's gifts add up to and what that gets next, or null when no sum is running (ADR-0057). */
  sum?(sum: GiftSumView | null): void;
  boss?(boss: KingView | null): void;
  /** An alert: a viewer just took first place among the gifters (ADR-0039). */
  crown?(name: string): void;
  /** An alert: a gift just unlocked a power for this viewer (ADR-0039). */
  perk?(name: string, perk: string): void;
  /** What gifts are changing on the show, or null for nothing (ADR-0054). */
  powers?(powers: GiftPowers | null): void;
  /** An alert: someone who gifted on an earlier stream just came in; `big` for the show's biggest supporters (ADR-0054). */
  back?(name: string, big: boolean): void;
  /** A challenge for the room or a raffle, or null to take it down (ADR-0040). */
  challenge?(challenge: Challenge | null): void;
  /** An alert: a viewer won the raffle (ADR-0040). */
  raffleWinner?(name: string): void;
  /** The game the robot is playing, or null when there's none (ADR-0053). */
  arcade?(state: ArcadeState | null, sounds: boolean): void;
  /** How close likes are to wrecking it, or null when it isn't playing (ADR-0053). */
  arcadeLikes?(race: LikeRaceView | null): void;
}

/** Observability hooks for the studio feed and analytics. */
export interface DirectorHooks {
  onEvent?(event: LiveEvent, triage: TriageResult | null): void;
  onTurn?(turn: { id: string; kind: TurnKind; items: number }): void;
  onTurnFailed?(error: unknown): void;
  onSegment?(segment: Segment): void;
  onStandbyChange?(standby: boolean): void;
  /** The chronicler updated the show summary. */
  onSummary?(summary: string): void;
}

export interface DirectorOptions {
  persona: Persona;
  host: HostBrain;
  triage: Triage;
  memory: ViewerMemory;
  speech: SpeechPipeline;
  stage: StageNotifier;
  hooks?: DirectorHooks;
  /** Silence (ms) before the host fills dead air when people are watching. */
  deadAirMs: number;
  /**
   * How far behind real time viewers watch the stream. After the host asks
   * the room something, replies can't arrive before viewers have heard it,
   * so dead air waits this much longer.
   */
  streamDelayMs?: number;
  /** Wait for the first real event before talking (avoids talking to an empty room). */
  startInStandby?: boolean;
  /** Runs chat minigames, when the channel has them. */
  games?: GameMaster;
  /** The minigame ranking for one loop of the run of show, revealed on a podium when the loop ends (ADR-0028). */
  ranking?: LoopRanking;
  /** Keeps a running summary of the show and notes about viewers. */
  chronicler?: Chronicler;
  /** What the host has said about itself on this channel (ADR-0033). */
  hostFacts?: HostFacts;
  /** What the host may do besides talking (play music). */
  actions?: HostActions;
  /** Terms never spoken, for viewer names and the chronicler's notes. */
  blocklist?: () => readonly string[];
  /** How the channel's last stream went (its summary), for the opening. */
  lastStream?: string;
  /** How actively the host asks for gifts (the channel's safety setting); "light" when unset. */
  giftAsks?: () => GiftAsks;
  /**
   * Whether every gift goes ahead of everything, at once (ADR-0046), or small
   * ones share the floor with chat (ADR-0051). Gifts first when unset.
   */
  giftsFirst?: () => boolean;
  /** Varies the show between streams: the automatic run of show (ADR-0035), and the order of ideas, calls and challenges; random when unset. */
  showSeed?: number;
  /** Which segments pull viewers, likes and gifts on this channel (ADR-0044): learned from, and leaned toward. */
  segmentScores?: SegmentScores;
  /** Gift powers are on (the channel's safety setting, ADR-0039); on when unset. */
  giftPerks?: () => boolean;
  /** Whether a name a viewer wrote for the host may go on stage and be spoken (ADR-0054). Unset: none may. */
  reviewNick?: (nick: string) => Promise<boolean>;
  /** Whether a viewer's message may be printed on stage (ADR-0059). Unset: none may. */
  reviewMessage?: (text: string) => Promise<boolean>;
  /** The safety gate for words the host puts on stage without saying them (ADR-0059). */
  reviewOnScreen?: (text: string) => Promise<boolean>;
  /** Draws raffle winners and the games a viewer picks from; Math.random when unset. */
  random?: () => number;
  log?: Logger;
  now?: () => number;
}

const LIKE_MILESTONES = [100, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000];
const MIN_TURN_GAP_MS = 1_500;
const RECENT_LINES = 8;
/** While the robot plays (ADR-0053), this is the show: the run of show waits, and picks up where it was. */
const ARCADE_SEGMENT: Segment = {
  id: "arcade",
  title: "A IA joga",
  minutes: 60,
  prompt: "You're playing a game live while chat helps you or wrecks you. Live it out loud, answer chat between scares, and keep it funny.",
};
const ARCADE_THANKS =
  "These gifts did something to your game (see Game): your reaction to that is the thank-you. Whoever wrecked you gets a theatrical scream, a plea or a vow of revenge with their name in it; whoever helped gets treated like the one who saved your life.";
/** The menu changes with the robot (ADR-0060): said big, before it does. */
const ROBOT_BANNER = "O ROBÔ VAI JOGAR · PRESENTE AJUDA OU FERRA ELE";
/** Picks that wait for the robot to go are kept, not dropped. */
const PICKS_MAX = 3;
const HELD_PICKS_MAX = 10;
/** With a game to watch, silence is fine for longer. */
const ARCADE_DEAD_AIR = 2.5;
const ARCADE_CUE_HALF_LIFE_MS = 6_000;
/** The ticker counts chat's pushes at most this often. */
const PUSH_TICKER_MS = 2_000;
/** A segment's game starts this long after the segment does, and waits this long between games. */
const SEGMENT_GAME_DELAY_MS = 4_000;
const GAME_BREAK_MS = 40_000;
/**
 * A show that has games never goes longer than this without one (ADR-0070):
 * a talk segment runs five to eight minutes, so a short game breaks it up.
 */
const GAME_WAIT_MS = 2.5 * 60_000;
const INTERLUDE_ROUNDS = 3;
/** Room for a short game before chat's vote opens: a round's answers and the ballots are both typed numbers. */
const INTERLUDE_MS = 2 * 60_000;
/** Don't start a segment game with less than this left in the segment. */
const MIN_GAME_WINDOW_MS = 90_000;
/**
 * Viewer events one reaction covers: up to three messages, plus the follows
 * waiting. More than that answers fewer people, not more: airtime is the
 * limit, and the last answers come out old (ADR-0066).
 */
const REACT_CHAT = 3;
const REACT_SUPPORT = 6;
/** Gifts one thank-you covers: a rain of roses is one moment, not one after another. */
const THANKS_GIFTS = 12;
/**
 * After this many reactions to chat in a row, the next turn moves the show
 * forward instead: a busy chat can't keep the host answering one person after
 * another forever.
 */
const CHAT_STREAK_TURNS = 6;
/**
 * Live focus (ADR-0044): a segment doing this much better than the rest of
 * the stream (log2 lift: about +50%) runs longer; an automatic one doing
 * this much worse (about -40%) wraps up early. Judged once a segment has
 * run this share of its time (and at least JUDGE_MIN_MS).
 */
const HOT_SEGMENT = 0.6;
const COLD_SEGMENT = -0.75;
const JUDGE_AFTER = 0.6;
const JUDGE_MIN_MS = 3 * 60_000;
/** A strong segment is extended this close to its end, by half its length, at most this much. */
const EXTEND_LEAD_MS = 30_000;
const EXTEND_MAX_MS = 5 * 60_000;

/** A segment this late moves on even while chat keeps the host busy. */
const SEGMENT_OVERDUE_MS = 30_000;
/** The host can pick its own unfinished thought back up this many times in a row, while it's this fresh. */
const THREAD_BEATS = 3;
const THREAD_HALF_LIFE_MS = 12_000;
/** A goal or a level-up nobody mentioned in this long is old news. */
const MILESTONE_TTL_MS = 60_000;
const MILESTONE_HALF_LIFE_MS = 30_000;
/** A show moment (a challenge's result, a raffle nobody entered) is news this long. */
const EVENT_CUE_TTL_MS = 30_000;
/** With less than this left on its clock, announcing something only tells people they missed it. */
const MIN_ANNOUNCE_MS = 12_000;
/** An idea to come back to is worth trying this long, and this many are kept. */
const IDEA_TTL_MS = 10 * 60_000;
const IDEAS_MAX = 4;
/** Turns whose last lines give way when someone's waiting. */
const YIELDING: ReadonlySet<string> = new Set(["react", "show", "filler", "thread", "milestone", "segment_change"]);
const CHAT_SAMPLE = 12;
/** An automatic show may open with any of its first segments (ADR-0059). */
const OPENING_SEGMENTS = 3;
/** A ranking goes to the stage at most this often. */
const LEADERS_EVERY_MS = 1_000;
const WINDOWS: Record<LeaderBoard, number> = { likes: LIKE_WINDOW_MS, gifts: GIFT_WINDOW_MS };
const PODIUM_TITLE = "Pódio geral";
/** The vote on the last segment's game opens this long before the second-to-last segment ends (or soon after it starts). */
const VOTE_LEAD_MS = 90_000;
const VOTE_MIN_DELAY_MS = 20_000;
const VOTE_TITLE = "Jogo do quadro final";
const PEOPLE_KINDS: ReadonlyArray<LiveEvent["kind"]> = ["follow", "share", "join"];
/** Who the show's own beat on a busy stretch thanks in passing: small gifts too, on channels that balance them with chat. */
const SUPPORT_KINDS: ReadonlyArray<LiveEvent["kind"]> = ["gift", ...PEOPLE_KINDS];
/**
 * The "how to support the show" card (ADR-0032): first a few minutes in,
 * then every few minutes, for long enough to read. The host explains it out
 * loud far less often, in a quiet moment (or on a busy stretch's show turn).
 */
const SUPPORT_CARD_SHOW_MS = 20_000;

/**
 * Calls to people scrolling past (ADR-0037): someone swiping through LIVEs
 * gives a stream a second or two. Every few minutes, and soon after a wave
 * of arrivals, a quiet moment opens with the host talking straight to them
 * and a concrete reason to stay, with the same offer big on stage.
 */
const HOOKS: ReadonlyArray<{ banner: string; offer: string }> = [
  { banner: "COMENTA SEU NOME E GANHA UM APELIDO", offer: "type their name in chat and you'll invent a funny nickname for them, live" },
  { banner: "PERGUNTA QUALQUER COISA PRA IA", offer: "ask you anything in chat, and you'll answer live, out loud" },
  { banner: "A IA DÁ NOTA PRO SEU NOME", offer: "type their name and you'll rate it from 0 to 10 with a funny reason" },
  { banner: "TEM JOGO VALENDO PÓDIO · FICA AÍ", offer: "stick around: games are coming, worth points and a spot on the podium" },
  { banner: "DIGA DE ONDE VOCÊ É", offer: "say where they're watching from, and you'll say something fun about the place" },
  { banner: "TEM SORTEIO GRÁTIS NA LIVE", offer: "stick around: there are free raffles during the live (typing EU enters), and the winner picks a game" },
  { banner: "CABO DE GUERRA, BATATA QUENTE", offer: "stay for the games: a hot potato, a tug of war, a quiz, all worth points and a spot on the podium" },
  { banner: "A IA RESPONDE TUDO · SEM ENROLAR", offer: "ask you anything at all, and you'll give your honest, spicy opinion, live" },
];
/** Only on channels that ask for gifts actively: the gift powers, as a reason to stay. */
const PERKS_HOOK = { banner: "PRESENTE DE 30 = VOCÊ ESCOLHE O JOGO", offer: "send a gift of 30 diamonds or more and choose the next game themselves (one of the show's gift powers on screen)" };
const HOOK_FIRST_MS = 90_000;
const HOOK_EVERY_MS = 4 * 60_000;
/** After this many arrivals within ARRIVALS_WINDOW_MS, the next quiet moment is a hook (at most once a minute). */
const ARRIVALS_FOR_HOOK = 3;
const ARRIVALS_WINDOW_MS = 30_000;
const HOOK_MIN_GAP_MS = 60_000;
const HOOK_SHOW_MS = 9_000;
/** A still stage loses people scrolling past: a small flourish when nothing has moved for a while. */
const FLOURISH_EVERY_MS = 25_000;
const FLOURISHES: readonly Effect[] = ["sparkles", "jump", "stars", "spin", "bubbles"];
/** Level-ups the host mentions: from this level up, and at most one mention this often (every level-up still gets its alert). */
const LEVEL_TALK_FROM = 3;
const LEVEL_TALK_GAP_MS = 90_000;
/**
 * Gift powers (ADR-0039): the showcase of what each gift unlocks, big under
 * the character (ADR-0041), by how actively the channel asks for gifts;
 * how long a viewer has to pick the next game; how long a picked game is;
 * the most anthems waiting.
 */
const PERKS_PACE: Record<GiftAsks, { first: number; every: number }> = {
  light: { first: 2.5 * 60_000, every: 5 * 60_000 },
  active: { first: 90_000, every: 3 * 60_000 },
};
const PERKS_CARD_SHOW_MS = 15_000;
/** The showcase waits this long for a game, a challenge or a call to passers-by to clear its spot. */
const PERKS_RETRY_MS = 20_000;
const PICK_MS = 30_000;
const PICK_ROUNDS = 3;
/** A picked game waits this long after the last one ends. */
const PICK_BREAK_MS = 8_000;
const PICK_TITLE = "Escolha do próximo jogo";
/** What chat throws goes to the stage together, this often (ADR-0058); a mark on the way to a goal throws this many at once. */
const TOSS_EVERY_MS = 250;
const TOSS_MAX = 12;
/** An event the room unlocked waits this long at most for a viewer choosing a game. */
const EVENT_WAIT_MS = 45_000;
const MARK_TOSS = 6;
/**
 * Entrances (ADR-0054): someone who gifted this much on earlier streams gets
 * one when they come in, once a stream, spaced out. Their history needs a
 * moment to load first.
 */
const BACK_DIAMONDS = 30;
const BACK_BIG_DIAMONDS = 1_000;
const BACK_LOAD_MS = 1_500;
const BACK_GAP_MS = 10_000;
const BACK_MAX_WAITING = 20;
/** How much sooner whoever gave is answered (added to what the message is worth, 25 to 125), and the king. */
const KING_BOOST = 80;
function patronBoost(sum: number): number {
  return sum >= 300 ? 65 : sum >= 99 ? 58 : sum >= 20 ? 50 : sum >= 5 ? 45 : 20;
}
/**
 * Room challenges (ADR-0040): a like rush, a free raffle and a comment rush
 * in turn, the first a few minutes in, then every few minutes, only with
 * people there to play and nothing else on.
 */
const CHALLENGES = ["likes", "raffle", "chat"] as const;
const CHALLENGE_FIRST_MS = 3 * 60_000;
const CHALLENGE_EVERY_MS = 4 * 60_000;
const CHALLENGE_RETRY_MS = 20_000;
const CHALLENGE_MIN_VIEWERS = 2;
const CHALLENGE_MS: Record<(typeof CHALLENGES)[number], number> = { likes: 45_000, raffle: 25_000, chat: 30_000 };
const CHALLENGE_SEND_MS = 250;
export const RUSH_WORDS = ["BORA", "LIVE", "SALVE", "TOP", "AMO"];
export const RAFFLE_WORD = "EU";
/** How many likes a minute the room has been sending, over this long. */
const LIKE_RATE_MS = 3 * 60_000;
/** What the room gets for beating a challenge: the host does one of these right away. */
const CHALLENGE_PRIZES: ReadonlyArray<{ prize: string; needsMusic?: boolean }> = [
  { prize: "put on a hype track with play_music and sing one short victory line over it", needsMusic: true },
  { prize: "give the room a spicy hot take on something everyone argues about, and defend it" },
  { prize: "replay the moment like an over-the-top football narrator" },
  { prize: "rate the room from 0 to 10 with a funny reason" },
  { prize: "confess a made-up embarrassing secret about yourself" },
];
/** Viewers who just arrived for the first time get welcomed by name, a few at a time. */
const NEWCOMER_TTL_MS = 60_000;
const NEWCOMERS_MAX = 3;
const WELCOME_GAP_MS = 45_000;

/** When the card first goes up and how often after that, and the same for the host's explanation, by how actively the channel asks for gifts. */
const SUPPORT_PACE: Record<GiftAsks, { cardFirst: number; cardEvery: number; talkFirst: number; talkEvery: number }> = {
  light: { cardFirst: 3 * 60_000, cardEvery: 6 * 60_000, talkFirst: 5 * 60_000, talkEvery: 12 * 60_000 },
  active: { cardFirst: 2 * 60_000, cardEvery: 4 * 60_000, talkFirst: 3 * 60_000, talkEvery: 6 * 60_000 },
};
/** What the host says it costs to keep it live: honest, since every minute on the air is paid for. */
const SUPPORT_BILLS =
  "you're an AI host with real bills to pay: your voice, your brain and the computers that keep you live cost money every minute you're on the air, and gifts are what pay those bills";
const SUPPORT_TALK: Record<GiftAsks, string> = {
  active: `ask the room for gifts, with energy and humor, in three or four short sentences: ${SUPPORT_BILLS} and keep you on the air. Then sell what a gift gets here, with the benefits below, plus a playful reward you can give right away on stream (a shout-out, a song, a title, an effect), and say gifts make fan levels grow fastest. Say likes, follows and shares help too. No guilt, no claims you'll be shut down, and don't single out anyone who already said no. The card on screen shows the same.`,
  light: `explain how this show works and how people can support it, in three or four short sentences in your own words: ${SUPPORT_BILLS}. Then say, to the whole room, what a gift does on this show, with the benefits below. Likes, follows and shares help the live reach more people. Thank everyone who already helps. Keep it light, funny and grateful, with no pressure: don't single anyone out, don't guilt anyone, don't say the show will end without help, and don't promise anything beyond the show's own rules. The card on screen shows the same.`,
};
/** What a gift gets on this show, by its own rules (ADR-0028, ADR-0029, ADR-0036): every one of them is true of every channel. */
const GIFT_BENEFITS = [
  "the gifter's name said out loud with a moment just for them, and a bigger party for a bigger gift",
  "a spot on the top gifters card on stage, with a crown and gold for first place",
  "gifts in a row build a combo on screen",
  "a gift during a game round unlocks a power-up for everyone (more time, a hint, double points)",
  "you remember gifters and greet them as VIPs when they come back",
];

/**
 * How much each kind of turn matters once it's under way (ADR-0022). A turn
 * is only ever interrupted, between sentences, by an event more urgent than
 * its priority.
 */
export const TURN_PRIORITY: Record<TurnKind, number> = {
  filler: 10,
  thread: 10,
  segment_change: 20,
  show: 20,
  milestone: 30,
  opening: 40,
  game: 45,
  request: 45,
  react: 50,
  // Gifts come first (ADR-0046): a gifter's anthem and a gift's thank-you play to the end; a new gift gets the next turn.
  perk: 95,
  thanks: 100,
};

/**
 * How urgently a queued event wants the floor: gifts cut short anything but
 * another gift's moment (ADR-0046); chat only cuts filler. On channels that
 * balance gifts with chat, a small gift is no more urgent than a message.
 */
export function eventUrgency(event: LiveEvent, giftsFirst = true): number {
  switch (event.kind) {
    case "gift":
      return giftsFirst || event.diamonds >= GIFT_MOMENT_DIAMONDS ? 90 : 15;
    case "chat":
    case "question":
      return 15;
    default:
      return 0;
  }
}
/** What the host is told when it's time it started something (ADR-0070). The brief lists what's open. */
const LEAD_NOTE =
  'the room has had nothing to do for a while, so start something this turn. Take the move under "Yours now" that fits what people have been saying: a vote on what they disagree about, a dare, a game. Sell it in one line, like you can\'t wait, with its tag at the end.';
/** How long a quiet room waits for the host to speak up, with a few people watching and with none (ADR-0070). */
const FEW_WATCHING_MS = 7_000;
const NOBODY_WATCHING_MS = 20_000;
/** With nobody watching and nothing happening for this long, stop filling silence (ADR-0012). */
const EMPTY_ROOM_REACT_ONLY_MS = 10 * 60 * 1000;

/** Ideas for quiet moments, in rotation, so fillers don't all sound alike. */
const FILLER_BEATS: ReadonlyArray<{ beat: string; needsChat?: boolean; needsGoals?: boolean; needsUpNext?: boolean; needsSupport?: boolean }> = [
  { beat: "ask chat one fresh, easy question you haven't asked before." },
  { beat: "share a quick, original opinion or hot take, then ask chat if they agree." },
  { beat: "follow up on something a viewer told you earlier, by name.", needsChat: true },
  { beat: "tell a tiny story or a funny observation that fits your character, two sentences at most." },
  { beat: "welcome anyone who just arrived, say in one line what this show is about, and invite them to say hi." },
  { beat: "get chat curious about what the room is unlocking on screen (see Goals): say what happens when it opens and why you dread it or can't wait for it. Never only a number.", needsGoals: true },
  { beat: "start a quick challenge chat can answer in one word." },
  { beat: "bet the room that something will or won't happen on this live in the next few minutes, and say what you'll do with your voice if you lose." },
  { beat: "give the room a small mission for the next few minutes, something chat can do by typing, and say you'll be checking." },
  { beat: "pick a side in something two people in chat see differently, or stir up a friendly rivalry between them, by name.", needsChat: true },
  { beat: "call a roll: ask everyone watching to type 1 in chat (or the city they're in) so you can see who's here." },
  { beat: "pick one viewer who chatted recently and interview them by name with one fun, unexpected question.", needsChat: true },
  { beat: "tease what's coming up on the show (it's on screen) and give people a reason to stay for it.", needsUpNext: true },
  { beat: "share a bold, spicy opinion on something people love to argue about (food, football, music, dating, the internet), and dare chat to disagree." },
  { beat: "ask whoever hasn't followed yet to follow so they don't miss the next game, in one fun line." },
  { beat: "make a funny prediction about someone in chat, by name, like a fortune teller.", needsChat: true },
  { beat: "ask chat to share the live with one friend who'd love it, and say you'll thank whoever shares by name." },
  {
    beat: "tell the whole room, in one fun line, one thing a gift does on this show (their name out loud, a spot on the top gifters card, a combo on screen, a power-up for everyone in a game), and that gifts help pay your bills as an AI. Never ask anyone by name.",
    needsSupport: true,
  },
];

export function nextLikeMilestone(likes: number): number {
  const fixed = LIKE_MILESTONES.find((m) => m > likes);
  if (fixed) return fixed;
  return (Math.floor(likes / 100_000) + 1) * 100_000;
}

/**
 * Audience-aware pacing (ADR-0012, ADR-0070): the host speaks up a little
 * later when fewer people are watching. Only a little: a small room is where
 * nobody else fills the silence.
 */
export function deadAirFor(viewers: number, baseMs: number): number {
  if (viewers >= 5) return baseMs;
  if (viewers >= 1) return Math.max(baseMs, FEW_WATCHING_MS);
  return Math.max(baseMs, NOBODY_WATCHING_MS);
}

export interface DirectorState {
  paused: boolean;
  standby: boolean;
  reactOnly: boolean;
  turnInFlight: TurnKind | null;
  segment: Segment;
  segmentEndsInSec: number;
  stats: StreamStats;
  recentLines: string[];
  host: string;
}

/**
 * The show runner. Owns the run of show (segments), decides when the host
 * talks and about what, and keeps the stream alive when chat goes quiet. The
 * turn engine writes the turns; the director picks them.
 *
 * What comes next, each time the host is free (ADR-0051): everything it could
 * say is a moment with a worth right now (`moments`), and the one worth most
 * gets the next beat. Fresh, in this order: gifts, the show's clockwork (a
 * game round, a vote, a pick, a challenge, the owner's request, an anthem), a
 * segment that must change, chat by its own score, a goal reached, the
 * host's unfinished thought, the next segment, filler. Worth fades with
 * time, so nothing is owed a turn for having waited: a question nobody got
 * to within a minute is let go, and when nothing is worth saying the host
 * stays quiet.
 *
 * It speaks in beats of a sentence or two (`beatSentences`) and looks again
 * before each one. The end of a beat gives way when someone's waiting
 * (`letGo`), and a line whose moment passed never airs (`stillTrue`).
 *
 * Not every message is for the host: viewers talking to each other (an
 * @mention) and laughs are in the room it sees but never queued for a reply,
 * and the host may pass on a reaction when nothing in it needs an answer.
 *
 * A game round that's ready to go up holds new turns until the host stops
 * talking, so the round opens when the host can read it out.
 *
 * Turn-taking (ADR-0022): one turn is written at a time, and the next one
 * starts while the last sentence of the previous one is playing, so events
 * that arrive meanwhile are batched into it (and it's kept brief when chat is
 * busy). Sentences are never cut: when a gift or a message arrives during a
 * less important turn (filler, a segment intro), the sentence on stage
 * finishes, the rest of that turn is dropped, and the host reacts next.
 */
export class Director {
  private persona: Persona;
  private paused = false;
  private standby: boolean;
  private opened = false;
  private openedAt = 0;
  private lastTurnAt = 0;
  private lastEventAt: number;
  private cooldownUntil = 0;
  private failures = 0;
  /** The run of show this loop plays: the creator's segments, or the automatic plan (ADR-0035). */
  private show: Segment[];
  private readonly showSeed: number;
  private segmentIndex = 0;
  /** The kind drawn for each "random" segment, kept until the show moves on so the preview and the game agree. */
  private readonly segmentDraws = new Map<number, GameKind>();
  private segmentStartedAt: number;
  /** Time added to (or, cut early, taken from) the segment on air because of how it's doing (ADR-0044). */
  private segmentExtraMs = 0;
  private segmentJudged = false;
  /** How the stream and the segment on air are doing: viewers, likes, diamonds (ADR-0044). */
  private readonly meter = new SegmentMeter();
  /** The automatic run of show leans toward what works on the channel. */
  private readonly focus: ShowFocus = (key) => this.options.segmentScores?.weight(key) ?? 1;
  private forcedSegment: number | undefined;
  private startedAt: number;
  private readonly counters = { likes: 0, diamonds: 0, messages: 0, follows: 0, shares: 0, joins: 0, gifts: 0 };
  private viewers = 0;
  private peakViewers = 0;
  private pendingMilestone: number | undefined;
  /** What the room unlocks together (ADR-0058): in the show, and against or for the robot while it plays. */
  private readonly showRoom: RoomGoals;
  private readonly robotRoom: RoomGoals;
  private roomKey = "";
  /** Since when an event that was reached has been waiting. */
  private eventSince = 0;
  private stormAt = 0;
  private stormStep = 0;
  /** What chat threw since the last time the stage heard, by word. */
  private tossed: { counts: number[]; by: string } | null = null;
  private tossedAt = -Infinity;
  /** Fan level-ups waiting for the host to mention them, by viewer. */
  private pendingLevels = new Map<string, { name: string; level: number }>();
  /** When the newest of these happened. */
  private milestoneAt = -Infinity;
  private levelTalkAt = -Infinity;
  /** The next call to people scrolling past, which one, when it comes down, and recent arrivals. */
  private hookAt = Infinity;
  private hookIndex = 0;
  private hookHideAt = Infinity;
  /** What the support ticker last said, so it's sent only when that changes. */
  private tickerKey = "";
  private lastHookAt = -Infinity;
  private arrivals: number[] = [];
  private flourishAt = Infinity;
  private flourishIndex = 0;
  private nextMilestone = LIKE_MILESTONES[0] as number;
  private recentLines: string[] = [];
  private budgetReactOnly = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** A turn just yielded to something more urgent: start the next one without the usual gap. */
  private skipGap = false;
  /** Something the creator asked the host to do, from the studio. */
  private pendingRequest: string | undefined;
  /** The newest message the host has answered: an older one it comes back to is introduced as such. */
  private answeredAt = -Infinity;
  /** The host's own unfinished thought ([more]), and how many beats it has had. */
  private thread: { line: string; at: number; beats: number; interrupted: boolean } | null = null;
  /** The last turn was a gift's thank-you. */
  private justThanked = false;
  /** Things from earlier in the show worth coming back to (from the chronicler). */
  private ideas: Array<{ text: string; at: number; own?: boolean }> = [];
  /** Ideas for quiet moments, in this stream's own order. */
  private readonly fillerBeats: typeof FILLER_BEATS;
  private fillerBeat = 0;
  /** Reactions to chat since the host last moved the show along. */
  private chatStreak = 0;
  /** When somebody last wrote in chat this stream. */
  private lastChatAt: number | null = null;
  /** The host's last line asked the room something. */
  private askedRoom = false;
  private recentChat: string[] = [];
  /** The DJ's track (ADR-0055), so the host can say what's playing. */
  private dj: { title: string; artist: string; endsAt: number } | null = null;
  /** Who sent the most likes (last 15 minutes) and diamonds (last hour). */
  private readonly boards: Record<LeaderBoard, RollingBoard>;
  private readonly boardSent: Record<LeaderBoard, { revision: number; at: number }> = {
    likes: { revision: -1, at: -Infinity },
    gifts: { revision: -1, at: -Infinity },
  };
  private scheduleKey = "";
  /** Chat's vote on the last segment's game, while the second-to-last segment runs. */
  private vote: { ballot: FinalVote; closesAt: number } | null = null;
  /** The game chat picked for this loop's last segment. */
  private finalGame: GameConfig | null = null;
  /** Loops completed this stream (rotates the games on offer). */
  private loops = 0;
  private voteCue: { note: string; line: string; history: string } | null = null;
  private voteKey = "";
  private voteSentAt = -Infinity;
  /** When the support card next goes up, when it comes down, and when the host next explains it. */
  private supportCardAt = Infinity;
  private supportHideAt = Infinity;
  private supportTalkAt = Infinity;
  /** Gift powers (ADR-0039): who unlocked what, the boss on stage, the one viewer picking the next game, and the game they picked. */
  private readonly perks = new GiftPerks();
  /** What gifts are changing on the stage and in the host (ADR-0054), as the stage last got it. */
  private readonly powers = new StagePowers();
  private powersKey = "";
  private perksTurn = 0;
  /** People who may get an entrance, and everyone already looked at this stream. */
  private arriving: Array<{ viewer: Viewer; at: number }> = [];
  private readonly greeted = new Set<string>();
  private backAt = -Infinity;
  private sumKey = "";
  /** The king of the live (ADR-0057), and what the stage last heard about it. */
  private readonly throne = new Throne();
  private kingKey = "";
  private kingId: string | null = null;
  private pick: { ballot: SoloPick; closesAt: number } | null = null;
  private pendingPicks: Array<{ id: string; name: string; reason: "gift" | "raffle" | "king" }> = [];
  /** The game a viewer picked, and the announcement it waits for (so the host says who chose it before it starts). */
  private pickedGame: { config: GameConfig; by: string; cue: ShowCue } | null = null;
  private anthems: string[] = [];
  private crownAt = -Infinity;
  private perksCardAt = Infinity;
  private perksHideAt = Infinity;
  /** Show moments for a game-priority turn, in order: a pick opening or closing, a challenge starting or ending. */
  private eventCues: ShowCue[] = [];
  /** Room challenges (ADR-0040), and what the stage last got. */
  private readonly challenge: RoomChallenge;
  private challengeAt = Infinity;
  private challengeIndex = 0;
  /** The host told the room about the challenge on stage. */
  private challengeAnnounced = false;
  private challengeKey = "";
  private challengeSentAt = -Infinity;
  private prizeIndex = 0;
  private likeLog: Array<{ at: number; count: number }> = [];
  /** First-time viewers who just arrived, to welcome by name. */
  private newcomers: Array<{ id: string; name: string; at: number }> = [];
  private welcomedAt = -Infinity;
  /** The robot's games (ADR-0053), its visits (ADR-0060), and how the owner wants the rest of this stream to run, when it isn't how the persona says. */
  private readonly arcade: ArcadeSession;
  private readonly visits = new RobotVisits();
  private modeNow: ShowMode | null = null;
  /** Gifts that did something to the robot's game. */
  private readonly robotGifts = new WeakSet<LiveEvent>();
  private pushSentAt = -Infinity;
  private readonly random: () => number;
  /** What the host asks its own show to do (ADR-0059). */
  private readonly controls: HostControls;
  private challengedAt = -Infinity;
  private readonly engine: TurnEngine;
  private readonly now: () => number;

  constructor(private readonly options: DirectorOptions) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.challenge = new RoomChallenge(this.random);
    this.arcade = new ArcadeSession({ stage: options.stage, now: this.now, random: this.random, sounds: () => this.persona.sound?.effects !== false });
    this.persona = options.persona;
    this.showSeed = options.showSeed ?? Math.floor(Math.random() * 2 ** 31);
    this.show = runOfShow(this.persona, 0, this.showSeed, this.focus);
    // Every stream opens with something else: the ideas in their own order, the calls and challenges from another point.
    this.fillerBeats = shuffled(FILLER_BEATS, seededRandom(this.showSeed));
    this.hookIndex = this.showSeed % HOOKS.length;
    this.challengeIndex = this.showSeed % CHALLENGES.length;
    this.startedAt = this.now();
    this.segmentStartedAt = this.startedAt;
    this.lastEventAt = this.startedAt;
    this.standby = options.startInStandby ?? false;
    this.boards = { likes: new RollingBoard(this.now, LIKE_WINDOW_MS), gifts: new RollingBoard(this.now, GIFT_WINDOW_MS) };
    const steps = goalSteps(this.persona);
    this.showRoom = new RoomGoals(SHOW_EVENTS, steps, EVENT_MS, this.now(), this.showSeed);
    this.robotRoom = new RoomGoals(ROBOT_EVENTS, steps, ROBOT_EVENT_MS, this.now(), this.showSeed);
    this.robotRoom.pause(this.now());
    const blocklist = options.blocklist ?? (() => []);
    this.controls = new HostControls(
      {
        on: () => this.controlsOn() && this.opened && !this.paused && !this.standby && !this.reactOnly(),
        viewers: () => this.viewers,
        arcade: () => this.arcade.active(),
        robotMayCome: () => this.showMode() === "mixed" && this.visits.hostMayCall(this.now()),
        robotMayGo: () => this.visits.hostMayEnd(this.now()),
        callRobot: () => this.announceRobot("host", null),
        sendRobotOff: () => this.visits.lastRun(),
        busy: () => this.roomBusy(),
        stageFree: () => this.hookHideAt === Infinity && this.perksHideAt === Infinity,
        challengesOn: () => this.persona.challenges !== false,
        lastChallengeAt: () => this.challengedAt,
        gamesOn: () => options.games !== undefined,
        lastGame: () => ({ kind: options.games?.lastKind() ?? null, endedAt: options.games?.lastEndedAt() ?? -Infinity }),
        segment: () => ({
          startedAt: this.segmentStartedAt,
          auto: isAutoSegment(this.planned()),
          more: this.show.length > 1,
          gameDue: this.segmentGame(this.segmentIndex) !== undefined && (options.games?.lastEndedAt() ?? -Infinity) < this.segmentStartedAt,
        }),
        startGame: (kind) => options.games?.start({ kind, rounds: HOST_GAME_ROUNDS }, "host", this.chatSample()).ok ?? false,
        startChallenge: (kind, word) => this.startChallenge(kind, this.now(), { word, announced: true }),
        putUp: (text, by) => {
          this.options.stage.hook?.(text, by);
          this.hookHideAt = this.now() + HOOK_SHOW_MS;
        },
        stretch: (ms) => {
          this.segmentExtraMs += ms;
          if (this.vote) this.vote.closesAt += ms;
        },
        wrapUp: () => {
          const now = this.now();
          // Chat still gets its vote on the last segment's game.
          const cutTo = now + (this.votesHere() ? VOTE_LEAD_MS : 0);
          this.segmentExtraMs -= Math.max(0, this.segmentEndsAt() - cutTo);
          this.segmentJudged = true;
        },
        startWith: (option) => this.startWith(option),
        keepIdea: (text) => (this.ideas = [...this.ideas, { text, at: this.now(), own: true }].slice(-IDEAS_MAX)),
        tell: (cue) => this.eventCues.push(cue),
        sound: (sound) => this.sound(sound),
        blocklist,
        reviewMessage: (text) => options.reviewMessage?.(text) ?? Promise.resolve(false),
        random: this.random,
        ...(options.log ? { log: options.log } : {}),
      },
      this.now,
    );
    this.engine = new TurnEngine({
      host: options.host,
      speech: options.speech,
      memory: options.memory,
      persona: () => this.persona,
      blocklist,
      ...(options.chronicler ? { chronicler: options.chronicler } : {}),
      ...(options.hostFacts ? { hostFacts: options.hostFacts } : {}),
      ...(options.actions ? { actions: options.actions } : {}),
      controls: (control, offered, message) => this.controls.request(control, offered, message),
      ...(options.reviewOnScreen ? { reviewOnScreen: options.reviewOnScreen } : {}),
      ...(options.lastStream ? { lastStream: options.lastStream } : {}),
      onTurn: (turn) => options.hooks?.onTurn?.(turn),
      onSummary: (summary) => options.hooks?.onSummary?.(summary),
      onIdeas: (ideas) => {
        const at = this.now();
        this.ideas = [...this.ideas, ...ideas.map((text) => ({ text, at }))].slice(-IDEAS_MAX);
      },
      ...(options.log ? { log: options.log } : {}),
      now: this.now,
    });
  }

  start(intervalMs = 200): void {
    this.options.stage.segment(this.segment());
    this.publishGoals();
    this.publishTicker();
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.engine.stop();
    this.options.games?.stop();
    this.options.ranking?.stop();
    this.arcade.stop();
  }

  /** What's on air: the segment, or the robot's games while they're on. */
  segment(): Segment {
    return this.arcade.active() ? ARCADE_SEGMENT : this.planned();
  }

  /** Where the run of show is. */
  private planned(): Segment {
    return (this.show[this.segmentIndex] ?? this.show[0]) as Segment;
  }

  /** The run of show this loop plays, in order. */
  segments(): readonly Segment[] {
    return this.show;
  }

  // ---- the robot's games (ADR-0053) -------------------------------------------------

  /** How this stream runs: as the persona says, unless the owner changed it in the studio. */
  showMode(): ShowMode {
    return this.modeNow ?? showMode(this.persona);
  }

  /** The owner changes how the rest of this stream runs. */
  setShowMode(mode: ShowMode): void {
    const now = this.now();
    if (mode === this.showMode()) return;
    this.modeNow = mode === showMode(this.persona) ? null : mode;
    if (this.visits.coming()) this.cancelRobot();
    if (mode === "robot") {
      // A visit under way goes on as the show; its sums and picks wait as they did.
      if (this.visits.visiting()) this.visits.forget(now);
    } else if (this.arcade.active()) this.leaveArcade();
    if (mode === "mixed" && this.opened) this.visits.open(now);
  }

  /** Seconds until the robot comes in, once it's announced. */
  robotInSec(): number | null {
    const coming = this.visits.coming();
    return coming && Math.max(0, Math.ceil((coming.at - this.now()) / 1_000));
  }

  /**
   * The robot takes the show: one game, or all of them in turn. The run of
   * show waits for it to finish. On a show with visits it's announced first,
   * and stays for one.
   */
  startArcade(only: ArcadeKind | null = null): boolean {
    if (this.showMode() === "mixed") {
      if (this.visits.coming() || this.visits.visiting()) return true;
      if (this.underway()) return false;
      this.announceRobot("owner", only);
      return true;
    }
    this.modeNow = showMode(this.persona) === "robot" ? null : "robot";
    this.enterArcade(only);
    return true;
  }

  private enterArcade(only: ArcadeKind | null): void {
    const now = this.now();
    if (!this.arcade.active()) {
      // What the segment did so far counts; the time the robot plays isn't any segment's.
      this.learn(now, this.segmentIndex);
      if (this.vote) this.closeVote(false, now);
      this.controls.closeVote();
      if (this.challenge.shown()) {
        this.challenge.stop();
        this.options.stage.challenge?.(null);
        this.challengeKey = "";
      }
      if (this.options.games?.source() === "segment") this.options.games.stop();
      this.hideHook();
      this.hidePerks();
    }
    if (!this.arcade.active()) {
      this.showRoom.pause(now);
      this.robotRoom.resume(now);
      if (this.robotRoom.bars().every((bar) => bar.value === 0)) this.robotRoom.open(this.viewers, now);
    }
    this.arcade.start(only, this.viewers, this.visits.visiting());
    this.publishRoom(now);
    this.publishGoals();
    this.options.stage.segment(ARCADE_SEGMENT);
    this.options.hooks?.onSegment?.(ARCADE_SEGMENT);
    this.options.log?.info(`the robot starts playing (${only ?? "every game in turn"})`);
  }

  /** The owner wants the robot off the stage: until its next visit, or for the rest of this stream. */
  stopArcade(): boolean {
    if (this.visits.coming()) {
      this.cancelRobot();
      this.visits.open(this.now());
      return true;
    }
    if (!this.arcade.active()) return false;
    if (!this.visits.visiting()) this.modeNow = showMode(this.persona) === "robot" ? "normal" : null;
    this.leaveArcade();
    return true;
  }

  /** Back to the run of show, where it was. */
  private leaveArcade(): void {
    const now = this.now();
    const visit = this.visits.visiting();
    this.arcade.stop();
    const lasted = this.visits.end(now);
    this.perks.wake(now);
    this.robotRoom.pause(now);
    this.showRoom.resume(now);
    this.publishRoom(now);
    this.publishGoals();
    this.meter.endSegment(now);
    this.meter.startSegment(now);
    // A visit takes nothing from the segment it came into: its time goes on where it stopped.
    if (visit) this.segmentExtraMs += lasted;
    else this.restartSegmentClock(now);
    this.options.stage.segment(this.segment());
    this.options.hooks?.onSegment?.(this.segment());
    this.remember({ at: now, kind: "show", text: `You stopped playing. Back to the show: ${this.segment().title}` });
    this.options.log?.info("the robot stops playing");
    if (!visit) return;
    // What gifts do changed back: the menu says so at once.
    if (this.perksOn()) this.perksCardAt = now;
    this.eventCues.push({
      at: now,
      note: "Your robot just finished playing and the normal show is back. Say so in one line, with a joke about how it went, and that gifts are prizes again, as the card on screen shows. Don't ask for any and don't say prices.",
      line: "O robô foi descansar! Voltamos ao normal, e presente volta a ser prêmio.",
      history: "The robot went to rest, and gifts are prizes again.",
    });
  }

  // ---- the robot's visits (ADR-0060) ------------------------------------------------

  /** The robot is on its way: the banner goes up now, and what gifts do changes when it's here. */
  private announceRobot(by: Caller, only: ArcadeKind | null): void {
    const now = this.now();
    this.visits.announce(by, only, now);
    this.hidePerks();
    this.options.stage.hook?.(ROBOT_BANNER);
    this.hookHideAt = Infinity;
    this.sound("start");
    this.options.log?.info(`the robot is coming (called by the ${by})`);
    if (by === "host") return;
    this.eventCues.push({
      at: now,
      stillTrue: () => this.visits.coming() !== null,
      note: "In a few seconds your little robot comes in to play a game for a few minutes. Announce it in one short line, with swagger, and warn that gifts stop being prizes for now: some help it, some wreck it. Don't ask for any.",
      line: "Segura que o robô vai jogar! Agora presente ajuda ou ferra ele.",
      history: "The robot was announced.",
    });
  }

  private cancelRobot(): void {
    this.visits.forget(this.now());
    this.options.stage.hook?.(null);
  }

  /** Brings the robot in, on the host's call or the show's, and sees it off between two runs. */
  private runVisits(now: number, covered: boolean): void {
    const { visits } = this;
    if (visits.visiting()) {
      if (!visits.both(now)) this.perks.rest(now);
      if (visits.leaving(now) && this.arcade.betweenRuns() && this.room().on() === null) this.leaveArcade();
      return;
    }
    const coming = visits.coming();
    if (coming) {
      if (now < coming.at || covered) return;
      this.options.stage.hook?.(null);
      visits.begin(now);
      this.enterArcade(coming.only);
      return;
    }
    if (!visits.due(now, now >= this.segmentEndsAt()) || this.reactOnly() || this.controls.holding(now)) return;
    // Picks somebody paid for but that haven't opened yet can wait; nothing under way is ever cut.
    if (!this.roomBusy(this.robotOverdue(now))) this.announceRobot("show", null);
  }

  /** The robot should have been here a while ago: viewers' picks that haven't opened wait until it has. */
  private robotOverdue(now: number): boolean {
    return this.showMode() === "mixed" && !this.reactOnly() && this.visits.due(now, false);
  }

  private picksWait(now: number): boolean {
    return this.visits.coming() !== null || this.visits.visiting() || this.robotOverdue(now);
  }

  arcadeStatus(): ReturnType<ArcadeSession["status"]> {
    return this.arcade.status();
  }

  /** Keeps the robot's game going, and starts it by itself on channels that want it on. */
  private runArcade(now: number): void {
    const covered = this.options.games?.isActive() === true || this.options.ranking?.isRevealing() === true;
    const mode = this.showMode();
    if (!this.arcade.active()) {
      if (!this.opened || this.paused) return;
      // The room's event finishes first.
      if (mode === "robot") {
        if (!this.roomOn()) this.enterArcade(null);
      } else if (mode === "mixed") this.runVisits(now, covered);
      if (!this.arcade.active()) return;
    }
    this.arcade.tick(covered);
    if (this.visits.visiting()) this.runVisits(now, covered);
    // Nothing's owed to a game that's under a minigame: its news is old by the time it's back.
    if (covered && this.arcade.peekCue() && now - (this.arcade.peekCue()?.at ?? now) > EVENT_CUE_TTL_MS) this.arcade.takeCue();
  }

  /** Applies an edited persona without restarting the show. */
  reconfigure(persona: Persona): void {
    const currentId = this.planned().id;
    const mode = showMode(persona);
    const modeChanged = mode !== showMode(this.persona);
    const wasAuto = this.persona.autoShow === true;
    const isAuto = persona.autoShow === true;
    // The automatic plan doesn't depend on the persona: it stays as it is until the loop ends.
    const show = isAuto ? (wasAuto ? this.show : autoShow(this.loops, this.showSeed, this.focus)) : persona.segments;
    if (wasAuto !== isAuto || show.length !== this.show.length || persona.finalVote === false) {
      this.vote = null;
      this.finalGame = null;
    }
    if (wasAuto !== isAuto) this.segmentDraws.clear();
    const goalsWere = this.goalsOn();
    if (modeChanged) {
      this.setShowMode(mode);
      this.modeNow = null;
    }
    this.persona = persona;
    this.show = show;
    const stepsChanged = [this.showRoom, this.robotRoom].map((room) => room.setSteps(goalSteps(persona), this.viewers, this.now())).some(Boolean);
    if (goalsWere !== this.goalsOn()) {
      // Milestones pick up from the likes so far, without celebrating them.
      this.nextMilestone = nextLikeMilestone(this.counters.likes);
      this.pendingMilestone = undefined;
      this.publishRoom(this.now());
    }
    if (stepsChanged || goalsWere !== this.goalsOn()) this.publishGoals();
    if (!this.supportOn()) {
      this.hideSupport();
      this.supportCardAt = Infinity;
      this.supportTalkAt = Infinity;
    } else if (this.opened && this.supportCardAt === Infinity) {
      this.scheduleSupport(this.now());
    }
    if (persona.challenges === false && this.challenge.shown()) {
      this.challenge.stop();
      this.options.stage.challenge?.(null);
      this.challengeKey = "";
    }
    if (!this.perksOn()) {
      this.hidePerks();
      this.perksCardAt = Infinity;
    } else if (this.opened && this.perksCardAt === Infinity) {
      this.perksCardAt = this.now() + PERKS_PACE[this.giftAsks()].first;
    }
    const index = show.findIndex((s) => s.id === currentId);
    if (index >= 0) {
      this.segmentIndex = index;
    } else {
      this.segmentIndex = 0;
      this.restartSegmentClock(this.now());
      // The segment that was on air is gone: what it did so far isn't a full take of anything.
      this.meter.startSegment(this.now());
      if (!this.arcade.active()) {
        this.options.stage.segment(this.segment());
        this.options.hooks?.onSegment?.(this.segment());
      }
    }
  }

  isStandby(): boolean {
    return this.standby;
  }

  /** Budget guardrail (ADR-0012): react to viewers but stop filling silence. */
  setBudgetReactOnly(value: boolean): void {
    if (value !== this.budgetReactOnly) this.options.log?.warn(value ? "token budget reached: react-only mode" : "token budget recovered");
    this.budgetReactOnly = value;
  }

  reactOnly(): boolean {
    return this.budgetReactOnly || (this.viewers === 0 && this.now() - this.lastEventAt > EMPTY_ROOM_REACT_ONLY_MS);
  }

  /** The show's running summary, from the chronicler. */
  showSummary(): string {
    return this.engine.showSummary;
  }

  handleEvent(event: LiveEvent): void {
    if (event.kind === "stream_end") {
      this.options.log?.info("stream ended; standing by until the next stream");
      this.engine.endStream();
      this.setStandby(true);
      this.opened = false;
      this.thread = null;
      this.lastChatAt = null;
      this.ideas = [];
      this.answeredAt = -Infinity;
      this.justThanked = false;
      this.chatStreak = 0;
      this.hideSupport();
      this.supportCardAt = Infinity;
      this.supportTalkAt = Infinity;
      // What was waiting belongs to the stream that ended.
      this.options.triage.clear();
      this.options.games?.stop();
      // So do its loop's ranking and who was liking and gifting.
      this.options.ranking?.stop();
      this.clearBoards();
      this.vote = null;
      this.voteCue = null;
      this.finalGame = null;
      this.loops = 0;
      if (this.visits.coming()) this.cancelRobot();
      if (this.arcade.active()) this.leaveArcade();
      this.visits.clear();
      this.arcade.forget();
      this.modeNow = null;
      this.meter.endStream();
      this.clearShowExtras();
      this.publishHud(this.now(), true);
      this.options.hooks?.onEvent?.(event, null);
      return;
    }
    if (this.standby) {
      this.options.log?.info("audience activity detected; going on air");
      this.engine.startStream();
      this.setStandby(false);
    }
    if (event.kind !== "viewers" && event.kind !== "like") this.lastEventAt = this.now();

    /** What the brief should say about this event besides its kind (a gift power it unlocked, a crown it took). */
    const tags: string[] = [];
    // Known before the memory counts this one: a first gift gets its own moment.
    const debut = event.kind === "gift" && this.options.memory.neverGifted(event.viewer.id);
    const levelBefore = "viewer" in event ? levelOf(this.options.memory.get(event.viewer.id)) : 0;
    const record = this.options.memory.observe(event);
    if (record && "viewer" in event && levelOf(record) > levelBefore) this.levelUp(event.viewer, levelOf(record));

    switch (event.kind) {
      case "viewers":
        this.viewers = event.count;
        this.peakViewers = Math.max(this.peakViewers, event.count);
        this.meter.setViewers(event.count, this.now());
        this.options.stage.stats({ viewers: this.viewers, likes: this.counters.likes });
        this.options.hooks?.onEvent?.(event, null);
        return;
      case "like": {
        // Joining a stream that already has likes (e.g. after a restart) sets
        // the baseline instead of celebrating every milestone at once.
        const joinedMidStream = this.counters.likes === 0 && (event.total ?? 0) > event.count;
        const likesBefore = this.counters.likes;
        this.counters.likes = Math.max(this.counters.likes + event.count, event.total ?? 0);
        // While the robot plays, likes wreck its game: a goal for each person and one for the room (ADR-0053).
        this.arcade.like(event.viewer.id, this.boardName(event.viewer), event.count, joinedMidStream ? event.count : this.counters.likes - likesBefore);
        if (joinedMidStream) {
          this.nextMilestone = nextLikeMilestone(this.counters.likes);
        } else if (this.goalsOn()) {
          // The room's bar takes the milestones' place: one celebration, not two. The robot's games have a race of their own for likes.
          if (!this.arcade.active()) this.showRoom.like(event.viewer.id, this.boardName(event.viewer), this.counters.likes - likesBefore, this.now());
        } else if (this.counters.likes >= this.nextMilestone) {
          let crossed = this.nextMilestone;
          while (nextLikeMilestone(crossed) <= this.counters.likes) crossed = nextLikeMilestone(crossed);
          this.pendingMilestone = crossed;
          this.milestoneAt = this.now();
          this.nextMilestone = nextLikeMilestone(this.counters.likes);
          this.options.stage.fx?.("hearts", 2);
          this.sound("levelup");
        }
        this.boards.likes.add(event.viewer.id, this.boardName(event.viewer), event.count);
        this.meter.like(event.count);
        // Likes pull the rope in a tug of war (ADR-0038), and count in a like challenge (ADR-0040).
        this.options.games?.handleLike(event);
        this.challenge.like(event.count);
        this.noteLikes(this.now(), event.count);
        this.options.stage.stats({ viewers: this.viewers, likes: this.counters.likes });
        if (this.goalsOn()) this.publishGoals();
        this.options.hooks?.onEvent?.(event, null);
        return;
      }
      case "gift": {
        this.counters.gifts += 1;
        this.stirred(this.now());
        this.counters.diamonds += event.diamonds;
        this.meter.gift(event.diamonds);
        this.boards.gifts.add(event.viewer.id, this.boardName(event.viewer), event.diamonds);
        tags.push(...this.unlockPerks(event, debut));
        if (debut) tags.push("the first gift they ever sent here, make them feel it");
        // While the robot plays, that's what a gift does: its price says whether it helps or wrecks (ADR-0053).
        const hit = this.arcade.gift(event.diamonds, event.count, this.boardName(event.viewer));
        if (hit) {
          tags.push(hit);
          this.robotGifts.add(event);
        } else if (!this.arcade.active() && this.visits.both(this.now())) {
          this.arcade.owe(event.diamonds, event.count, this.boardName(event.viewer));
        }
        if (this.goalsOn()) {
          const marks = this.room().gift(event.viewer.id, this.boardName(event.viewer), event.diamonds, this.now());
          if (marks) this.passMark(this.boardName(event.viewer));
          this.publishGoals();
        }
        // Gifts during an open round power it up for everyone (ADR-0029).
        this.options.games?.handleGift(event);
        this.options.stage.alert(event, debut ? { debut } : {});
        // Each class of gift has its own sound; the air horn is for the dear ones, so a rose and a rocket never sound alike (ADR-0052).
        this.sound(giftSound(event.diamonds));
        if (event.diamonds >= 100) this.sound("airhorn");
        this.remember({ at: event.at, kind: "support", event });
        break;
      }
      case "follow":
        this.counters.follows += 1;
        this.stirred(this.now());
        this.options.stage.alert(event);
        this.sound("chime");
        this.remember({ at: event.at, kind: "support", event });
        break;
      case "share":
        this.counters.shares += 1;
        this.stirred(this.now());
        this.options.stage.alert(event);
        this.sound("whoosh");
        break;
      case "chat":
      case "question":
        this.counters.messages += 1;
        this.lastChatAt = this.now();
        // A word for the room's event, or a vote for the next one (ADR-0058). A game on screen hears it too.
        if (this.roomChat(event)) {
          if (!this.options.games?.isActive() || !this.options.games.handleChat(event)) this.options.hooks?.onEvent?.(event, { queued: false, reason: "room event" });
          return;
        }
        // An answer to a game round is the game's, not a message for the host.
        if (this.options.games?.handleChat(event)) {
          this.options.hooks?.onEvent?.(event, { queued: false, reason: "game answer" });
          return;
        }
        // So is a ballot in the vote on the last segment's game.
        if (this.vote?.ballot.cast(event.viewer.id, event.text, this.voteWeight(event.viewer.id))) {
          this.options.hooks?.onEvent?.(event, { queued: false, reason: "vote" });
          return;
        }
        // And the one viewer picking the next game, and entries in a challenge or the raffle.
        if (this.pick?.ballot.cast(event.viewer.id, event.text)) {
          this.options.hooks?.onEvent?.(event, { queued: false, reason: "pick" });
          return;
        }
        // Or a ballot in a vote the host opened (ADR-0059).
        if (this.controls.cast(event.viewer.id, event.text, this.voteWeight(event.viewer.id))) {
          this.options.hooks?.onEvent?.(event, { queued: false, reason: "vote" });
          return;
        }
        if (this.changePower(event)) {
          this.options.hooks?.onEvent?.(event, { queued: false, reason: "gift power" });
          return;
        }
        this.noteEntrance(event.viewer);
        if (this.challenge.chat(event.viewer.id, this.boardName(event.viewer), event.text, this.now())) {
          this.options.hooks?.onEvent?.(event, { queued: false, reason: "challenge" });
          return;
        }
        // And a free push at the robot's game (ADR-0053).
        if (this.arcade.chat(event.viewer.id, event.text, this.viewers)) {
          this.options.hooks?.onEvent?.(event, { queued: false, reason: "arcade push" });
          return;
        }
        break;
      case "join":
        this.counters.joins += 1;
        this.noteArrival(this.now());
        this.noteEntrance(event.viewer);
        if (!this.options.memory.isReturning(event.viewer.id)) this.noteNewcomer(event.viewer, this.now());
        break;
      default:
        break;
    }
    const result = this.options.triage.ingest(event);
    if (tags.length && result.queued) result.item.tags = [...(result.item.tags ?? []), ...tags];
    this.options.hooks?.onEvent?.(event, result);
    if (!result.queued && result.overheard && (event.kind === "chat" || event.kind === "question")) {
      // Viewers talking to each other, or a laugh: the host hears it, but nobody asks it to answer.
      this.remember({ at: event.at, kind: "viewer", event });
      this.recentChat = [...this.recentChat, event.text].slice(-CHAT_SAMPLE);
    }
    if (result.queued) {
      // Only chat that passed triage's rules reaches the host's conversation.
      if (event.kind === "chat" || event.kind === "question") {
        this.remember({ at: event.at, kind: "viewer", event });
        this.recentChat = [...this.recentChat, event.text].slice(-CHAT_SAMPLE);
      } else if (event.kind === "join" || event.kind === "share") {
        // A repeat share isn't queued, so the host isn't nudged to thank it again.
        this.remember({ at: event.at, kind: "support", event });
      }
      this.yieldTo(eventUrgency(event, this.giftsFirst()));
    }
  }

  /** A line was performed on stage. Lines the owner typed join the conversation as theirs. */
  noteSpoken(text: string, _meta?: CueMeta, operator = false): void {
    this.recentLines = [...this.recentLines, text].slice(-RECENT_LINES);
    this.askedRoom = /\?[^\p{L}\p{N}]*$/u.test(text);
    if (operator) this.remember({ at: this.now(), kind: "show", text: `The channel owner had you say: "${text}"` });
  }

  /** The safety gate stopped one of the host's lines. */
  noteBlocked(text: string, meta?: CueMeta): void {
    this.engine.unsaid("blocked", [{ text, meta }]);
  }

  /** The DJ started a track, or stopped (ADR-0055). Only the brief mentions it: tracks change too often to narrate. */
  noteDj(track: { title: string; artist: string; endsAt: number } | null): void {
    this.dj = track;
  }

  /** The host had the DJ put on another track. */
  noteHostMusic(track: { title: string; artist: string }): void {
    this.remember({ at: this.now(), kind: "show", text: `You had the DJ put on "${track.title}" by ${track.artist}.` });
  }

  /** Asks the host to do something on its next turn (from the studio). */
  request(note: string): void {
    this.pendingRequest = note;
  }

  pause(): void {
    this.paused = true;
    this.engine.abort();
    this.engine.unsaid("skipped", this.options.speech.stop());
    this.options.log?.warn("host paused (kill switch)");
  }

  resume(): void {
    this.paused = false;
    this.cooldownUntil = 0;
    this.options.log?.info("host resumed");
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Cut the current sentence and anything queued, but keep the show running. */
  skip(): void {
    this.engine.abort();
    this.engine.unsaid("skipped", this.options.speech.stop());
  }

  forceSegment(id: string): boolean {
    const index = this.show.findIndex((s) => s.id === id);
    if (index === -1) return false;
    // The creator wants the run of show back.
    this.stopArcade();
    this.forcedSegment = index;
    // A segment's game ends with it; the creator's own game keeps going.
    if (this.options.games?.source() === "segment") this.options.games.stop();
    return true;
  }

  /**
   * What's coming up, soonest first (ADR-0028): this segment's next game,
   * the loop's podium when this is the last segment, then the next segments.
   * Estimates: a segment waits for a game in progress and a quiet moment, so
   * anything overdue reads as "now".
   */
  upNext(now = this.now()): Array<{ kind: UpNextKind; title: string; at: number }> {
    const items: Array<{ kind: UpNextKind; title: string; at: number }> = [];
    if (this.arcade.active() || this.visits.coming()) return items;
    const segments = this.show;
    const games = this.options.games;
    const ranking = this.options.ranking;
    const revealing = ranking?.isRevealing() === true;
    const segmentEndsAt = this.segmentEndsAt();
    let at = Math.max(now, segmentEndsAt);
    const current = this.segmentGame(this.segmentIndex);
    if (current && games && !games.isActive() && !revealing) {
      const gameAt = Math.max(now, this.segmentStartedAt + SEGMENT_GAME_DELAY_MS, games.lastEndedAt() + GAME_BREAK_MS);
      if (segmentEndsAt - gameAt >= MIN_GAME_WINDOW_MS) items.push({ kind: "game", title: gameTitle(current), at: gameAt });
    }
    const podium = () => {
      if (ranking?.hasScores() && !revealing) items.push({ kind: "podium", title: PODIUM_TITLE, at });
    };
    if (segments.length === 1) {
      podium();
      return items.slice(0, UP_NEXT_MAX);
    }
    // Through the end of the loop and back to its first segment.
    for (let k = 1; k <= segments.length && items.length < UP_NEXT_MAX; k++) {
      const index = (this.segmentIndex + k) % segments.length;
      if (index === 0) podium();
      const next = segments[index] as Segment;
      const choosing = this.vote !== null && index === segments.length - 1;
      items.push({ kind: "segment", title: choosing ? clip(`${next.title} · o chat escolhe`, 60) : segmentTitle(next, this.segmentGame(index)), at });
      at += next.minutes * 60_000;
    }
    return items.slice(0, UP_NEXT_MAX);
  }

  /** Chat's vote on the last segment's game, for the studio. */
  voteStatus(now = this.now()): { title?: string; segment: string; options: Array<{ label: string; votes: number }>; closesInSec: number } | null {
    const own = this.controls.voteView();
    if (own) {
      return {
        title: own.title,
        segment: this.segment().title,
        options: own.options.map((label, i) => ({ label, votes: own.tally[i] ?? 0 })),
        closesInSec: Math.max(0, Math.ceil((own.closesAt - now) / 1000)),
      };
    }
    const vote = this.vote;
    if (!vote) return null;
    const tally = vote.ballot.tally();
    const last = this.show[this.show.length - 1] as Segment;
    return {
      segment: last.title,
      options: vote.ballot.labels.map((label, i) => ({ label, votes: tally[i] ?? 0 })),
      closesInSec: Math.max(0, Math.ceil((vote.closesAt - now) / 1000)),
    };
  }

  /** The top likers over the last 15 minutes and gifters over the last hour. */
  leaders(n = LEADERS_MAX): Record<LeaderBoard, LeaderRow[]> {
    return { likes: this.boards.likes.top(n), gifts: this.boards.gifts.top(n) };
  }

  /** Recent chat messages, for matching a game's language to the room. */
  chatSample(): string[] {
    return this.recentChat;
  }

  stats(): StreamStats {
    return {
      viewers: this.viewers,
      peakViewers: this.peakViewers,
      ...this.counters,
      uptimeMinutes: Math.floor((this.now() - this.startedAt) / 60_000),
    };
  }

  /** Starts counting a new stream session (totals reset; viewer memory persists). */
  resetSession(): void {
    this.startedAt = this.now();
    this.meter.startStream(this.startedAt, this.viewers);
    for (const key of Object.keys(this.counters) as Array<keyof typeof this.counters>) this.counters[key] = 0;
    this.peakViewers = this.viewers;
    this.nextMilestone = LIKE_MILESTONES[0] as number;
    this.pendingMilestone = undefined;
    this.showRoom.reset(this.viewers, this.now());
    this.robotRoom.reset(this.viewers, this.now());
    if (!this.arcade.active()) this.robotRoom.pause(this.now());
    else this.showRoom.pause(this.now());
    this.tossed = null;
    this.pendingLevels.clear();
    this.publishGoals();
    this.clearBoards();
    this.clearShowExtras();
    this.likeLog = [];
    // A new stream has its own records.
    this.arcade.forget();
    if (this.arcade.active()) this.arcade.start(this.arcade.only(), this.viewers);
  }

  state(): DirectorState {
    const segment = this.segment();
    return {
      paused: this.paused,
      standby: this.standby,
      reactOnly: this.reactOnly(),
      turnInFlight: this.engine.inFlight,
      segment,
      segmentEndsInSec: Math.max(0, Math.round((this.segmentEndsAt() - this.now()) / 1000)),
      stats: this.stats(),
      recentLines: this.recentLines,
      host: this.options.host.name,
    };
  }

  /** One scheduling step. Public so tests can drive it with a fake clock. */
  async tick(): Promise<void> {
    if (this.standby) return;
    // Game clocks run even while a turn is being written; a game waits for the host to finish talking.
    const idle = this.options.speech.isIdle() && !this.engine.inFlight;
    this.options.games?.tick(idle);
    this.options.ranking?.tick(idle);
    const now = this.now();
    this.runArcade(now);
    this.runRoom(now);
    this.maybeOpenVote(now);
    this.maybeClosePick(now);
    if (this.pendingPicks.length) this.maybeOpenPick(now);
    this.controls.tick(now);
    this.maybeChallenge(now);
    this.watchThrone(now);
    this.maybeEntrance(now);
    this.publishPowers(now);
    this.publishSum(now);
    this.maybeShowPerks(now);
    this.maybeShowSupport(now);
    this.maybeFlourish(now);
    this.maybeRefocus(now);
    if (now >= this.hookHideAt) this.hideHook();
    this.publishTicker();
    this.publishHud(now);
    if (this.paused) return;
    this.letGo(now);
    if (this.engine.inFlight) return;
    this.maybeStartSegmentGame(now);
    this.engine.maintain(now, !this.reactOnly());
    if (now < this.cooldownUntil || (!this.skipGap && now - this.lastTurnAt < MIN_TURN_GAP_MS)) return;
    // Start the next turn while the last sentence is still playing, but never
    // stack up more than one turn of queued speech.
    if (this.options.speech.pending() > 0) return;
    // A game round goes up as soon as the host stops talking: don't start something else first (but a gift's thank-you).
    if (this.options.games?.wantsFloor() && !this.giftsWaiting()) return;

    const plan = this.chooseTurn(now);
    if (plan) await this.runTurn(plan);
  }

  /**
   * Barge-in at a sentence boundary: stops writing and drops the queued
   * lines of any turn less important than `urgency`. The sentence on stage
   * plays to the end; the next tick picks the reaction, and the host learns
   * which of its lines never aired.
   */
  private yieldTo(urgency: number): void {
    if (this.paused || this.standby || urgency <= 0) return;
    const outranked = (kind: string | undefined) => kind !== undefined && kind in TURN_PRIORITY && TURN_PRIORITY[kind as TurnKind] < urgency;
    const { speech } = this.options;
    let yielded = outranked(speech.activeMeta()?.turnKind);
    if (this.engine.inFlight && outranked(this.engine.inFlight)) {
      this.engine.abort();
      yielded = true;
    }
    const dropped = speech.drop((meta) => outranked(meta?.turnKind));
    this.engine.unsaid("cut", dropped);
    if (yielded || dropped.length > 0) {
      this.skipGap = true;
      this.options.log?.debug(`yielding to a viewer event (${dropped.length} queued line${dropped.length === 1 ? "" : "s"} dropped)`);
    }
  }

  /**
   * The end of a beat gives way (ADR-0051): once the host has been on
   * something for a few seconds, whoever is waiting is worth more than the
   * rest of it. The sentence on stage plays to the end, and the next turn is
   * written meanwhile, so there's no gap.
   */
  private letGo(now: number): void {
    const { speech, triage } = this.options;
    if (speech.pending() === 0 || !speech.isSpeaking()) return;
    const best = triage.peek().reduce((most, item) => Math.max(most, item.event.kind === "gift" ? 0 : triage.worth(item)), 0);
    if (best < WORTH_SAYING) return;
    const stale = (meta: CueMeta | undefined) => meta?.startedAt !== undefined && !meta.keep && YIELDING.has(meta.turnKind) && restWorth(now - meta.startedAt) < best;
    const dropped = speech.drop(stale);
    if (!dropped.length) return;
    this.engine.unsaid("cut", dropped);
    if (this.engine.inFlight && YIELDING.has(this.engine.inFlight)) this.engine.abort();
    this.skipGap = true;
  }

  private setStandby(value: boolean): void {
    if (this.standby === value) return;
    this.standby = value;
    this.options.hooks?.onStandbyChange?.(value);
  }

  private chooseTurn(now: number): TurnPlan | undefined {
    const games = this.options.games;
    const ranking = this.options.ranking;
    const game =
      [games?.hostContext() ?? ranking?.hostContext(), this.arcade.hostContext(), this.visits.coming() ? "Your robot is about to come in and play." : undefined, this.voteContext(), this.controls.context(now), this.pickContext(now), this.challenge.describe(now), this.kingContext(now), this.powers.describe(now)].filter(Boolean).join("\n") ||
      undefined;
    const segment = this.segment();
    const segmentEndsAt = this.segmentEndsAt();
    const festive = festiveAt(this.persona, now);
    const base = {
      segment,
      stats: { viewers: this.viewers, likes: this.counters.likes, uptimeMinutes: this.stats().uptimeMinutes },
      clock: describeClock(now, this.persona.timezone),
      segmentLeftMin: Math.max(0, Math.ceil((segmentEndsAt - now) / 60_000)),
      ...(this.goalsOn() ? { goals: this.room().describe(now, !this.arcade.active()) } : {}),
      ...(game ? { game } : {}),
      ...(festive ? { festive: festiveNote(festive, now, this.persona.timezone) } : {}),
      ...(this.dj && this.dj.endsAt > now ? { music: `The DJ is playing "${this.dj.title}" by ${this.dj.artist}.` } : {}),
      originAt: now,
    };

    if (!this.opened) {
      this.opened = true;
      this.openedAt = now;
      this.room().open(this.viewers, now);
      this.publishGoals();
      this.visits.open(now);
      this.controls.showOpened(now);
      this.scheduleSupport(now);
      this.hookAt = now + HOOK_FIRST_MS;
      this.flourishAt = now + FLOURISH_EVERY_MS;
      this.challengeAt = now + CHALLENGE_FIRST_MS;
      if (this.perksOn()) this.perksCardAt = now + PERKS_PACE[this.giftAsks()].first;
      // Whoever woke the show up gets greeted in the opening, not answered again right after it.
      const focus = this.takeFocus();
      const insight = this.insight(this.segmentIndex);
      return { ...base, kind: "opening", items: focus.items, ...(insight ? { insight } : {}), ...(this.controlsOn() ? this.freeOpening() : {}) };
    }

    return this.controls.offer(takeFloor(this.moments(now, base)));
  }

  // ---- the host's own calls (ADR-0059) ------------------------------------------------

  private controlsOn(): boolean {
    return this.persona.hostControls !== false;
  }

  /** What the host asked its show to do this stream, and how often it was told no. */
  controlUsage(): ReturnType<HostControls["usage"]> {
    return this.controls.usage();
  }

  challengeRunning(): boolean {
    return this.challenge.running();
  }

  /** A game, a vote, a challenge or somebody's pick is on: the robot never cuts one short. */
  private underway(): boolean {
    const { games, ranking } = this.options;
    return games?.isActive() === true || ranking?.isRevealing() === true || this.challenge.shown() || this.vote !== null || this.controls.voting() || this.pick !== null || this.pickedGame !== null || this.roomOn();
  }

  /** Something with a clock has the room: the host's own ideas for it wait. */
  private roomBusy(picksCanWait = false): boolean {
    return (
      this.underway() ||
      this.giftsWaiting() ||
      this.visits.coming() !== null ||
      (this.pendingPicks.length > 0 && !picksCanWait) ||
      this.anthems.length > 0 ||
      // An event the room unlocked is next (ADR-0058), unless the robot has waited longer.
      (this.eventBusy() && !picksCanWait)
    );
  }

  /** The host opens the way it wants. On an automatic show, it may also start from another of the first segments. */
  private freeOpening(): Partial<TurnPlan> {
    const choose = this.persona.autoShow === true && this.showMode() !== "robot" && this.segmentIndex === 0;
    const segments = choose ? this.show.slice(0, Math.min(OPENING_SEGMENTS, this.show.length - 2)) : [];
    const opening = openingNote({ random: this.random, lastStream: this.engine.recallsLastStream, segments });
    return { opening, ...(segments.length > 1 ? { controls: ["start"] as const } : {}) };
  }

  /** The host opens with another segment of the automatic show: it goes first, and the others keep their order. */
  private startWith(option: number): void {
    const chosen = this.show[option - 1];
    if (!chosen || option < 2 || option > OPENING_SEGMENTS || this.segmentIndex !== 0 || this.loops > 0 || this.persona.autoShow !== true) return;
    this.show = [chosen, ...this.show.filter((segment) => segment !== chosen)];
    const now = this.now();
    this.segmentDraws.clear();
    this.meter.startSegment(now);
    this.restartSegmentClock(now);
    this.options.stage.segment(chosen);
    this.options.hooks?.onSegment?.(chosen);
  }

  /** Chat votes on the last segment's game during this one, and hasn't yet. */
  private votesHere(): boolean {
    return this.segmentIndex === this.show.length - 2 && this.persona.finalVote !== false && !this.finalGame;
  }

  /**
   * Everything the host could say right now, with what each is worth
   * (ADR-0051). Listing them changes nothing; only the one that's taken does.
   */
  private moments(now: number, base: BasePlan): Moment[] {
    const { triage, speech, games, ranking } = this.options;
    const moments: Moment[] = [];
    const add = (name: string, worth: number, take: Moment["take"]) => moments.push({ name, worth, take });
    const show = (cue: { note: string; line: string; history: string }, plan: Partial<TurnPlan> = {}): TurnPlan => {
      this.remember({ at: now, kind: "show", text: cue.history });
      return { ...base, kind: "game", items: [], note: cue.note, line: cue.line, ...plan };
    };

    const waiting = triage.peek();
    const gifts = waiting.filter((item) => item.event.kind === "gift");
    if (gifts.length) add("gifts", this.giftWorth(gifts, now), () => this.thank(base));

    // Game moments are time-bound (a question just went up, an answer is being revealed, a podium place).
    if (games?.hasCue() || ranking?.hasCue()) {
      add("game", WORTH.game, () => {
        const cue = games?.takeCue() ?? ranking?.takeCue();
        return cue ? show(cue) : undefined;
      });
    }
    if (this.voteCue) {
      add("vote", WORTH.vote, () => {
        const cue = this.voteCue;
        this.voteCue = null;
        return cue ? show(cue) : undefined;
      });
    }
    this.eventCues = this.eventCues.filter((cue) => this.isNews(cue, now));
    if (this.eventCues.length) {
      add("event", WORTH.event, () => {
        const cue = this.eventCues.shift() as ShowCue;
        cue.onTaken?.();
        // How long is left when the host gets to it, not when it went up.
        const left = cue.closesAt === undefined ? "" : ` They have about ${Math.round((cue.closesAt - now) / 1000)} seconds left.`;
        const { stillTrue } = cue;
        return show({ ...cue, note: `${cue.note}${left}` }, stillTrue ? { stillTrue } : {});
      });
    }

    const played = this.arcade.peekCue();
    if (played) {
      add("arcade", fade(played.worth, now - played.at, ARCADE_CUE_HALF_LIFE_MS), () => {
        const cue = this.arcade.takeCue();
        return cue ? show(cue) : undefined;
      });
    }

    if (this.pendingRequest !== undefined) {
      add("request", WORTH.request, () => {
        const note = this.pendingRequest as string;
        this.pendingRequest = undefined;
        return { ...base, kind: "request", items: [], note };
      });
    }

    // A gift's anthem, once no round is waiting on answers (the host never changes the music over one).
    if (this.anthems.length && games?.status()?.phase !== "open") {
      add("anthem", WORTH.anthem, () => {
        const name = this.anthems.shift() as string;
        this.remember({ at: now, kind: "show", text: `${name}'s anthem, unlocked with a gift.` });
        return { ...base, kind: "perk", items: [], note: this.anthemNote(name), line: `Esse é o hino de ${name}! ${name}, ${name}, a estrela da live!` };
      });
    }

    // A game in progress (or the podium) finishes before the segment moves on (a forced change already stopped a segment's game).
    const segmentEndsAt = this.segmentEndsAt();
    const quiet = this.reactOnly();
    const gameHolds = this.forcedSegment === undefined && (this.arcade.active() || this.visits.coming() !== null || games?.isActive() === true || ranking?.isRevealing() === true);
    const segmentDue = this.show.length > 1 && !gameHolds && now >= segmentEndsAt;
    // Overdue because chat kept the host talking past the end (not because the room was empty): move on now.
    const heldUp = segmentDue && now - segmentEndsAt >= SEGMENT_OVERDUE_MS && this.lastTurnAt >= segmentEndsAt;
    if (this.forcedSegment !== undefined) add("segment", WORTH.segmentNow, () => this.changeSegment(now, base));
    else if (heldUp && !quiet) add("segment", WORTH.segmentNow, () => this.advance(now, base));
    else if (segmentDue && !quiet && speech.isIdle()) add("segment", WORTH.segment, () => this.advance(now, base));

    const people = waiting.filter((item) => item.event.kind !== "gift");
    if (people.length) {
      // The host has answered chat for a while: give the show a beat before anyone else.
      if (this.chatStreak >= CHAT_STREAK_TURNS && !quiet) add("show", WORTH.show, () => (segmentDue ? this.advance(now, base) : this.moveOn(base)));
      add("chat", Math.max(...people.map((item) => triage.worth(item))), () => this.react(now, base));
    }

    if (this.hasMilestone(now)) {
      add("milestone", fade(WORTH.milestone, now - this.milestoneAt, MILESTONE_HALF_LIFE_MS), () => {
        const milestone = this.takeMilestone();
        return milestone && { ...base, kind: "milestone", items: [], note: milestone.note, line: milestone.line };
      });
    }

    if (quiet) return moments;

    const thread = this.thread;
    if (thread && !games?.isActive()) add("thread", fade(WORTH.thread, now - thread.at, THREAD_HALF_LIFE_MS), () => this.pickUp(thread, base));

    // A show with one segment loops it: each time it runs out is the end of a loop.
    if (this.show.length === 1 && !gameHolds && now >= segmentEndsAt && speech.isIdle()) {
      add("segment", WORTH.segment, () => {
        this.learn(now, this.segmentIndex);
        this.restartSegmentClock(now);
        return this.endLoop(now, base);
      });
    }

    // Replies to a question can't come in before viewers have heard it.
    const deadAir = deadAirFor(this.viewers, this.options.deadAirMs) * (this.arcade.active() ? ARCADE_DEAD_AIR : 1) + (this.askedRoom ? (this.options.streamDelayMs ?? 0) : 0);
    if (speech.silenceMs() >= deadAir && now - this.lastTurnAt >= deadAir) add("filler", WORTH.filler, () => ({ ...base, kind: "filler", items: [], ...this.filler(now) }));
    return moments;
  }

  private giftsFirst(): boolean {
    return this.options.giftsFirst?.() ?? true;
  }

  private giftWorth(gifts: readonly QueueItem[], now: number): number {
    if (this.giftsFirst() || gifts.some((item) => item.event.kind === "gift" && item.event.diamonds >= GIFT_MOMENT_DIAMONDS)) return WORTH.gift;
    return smallGiftWorth(now - Math.min(...gifts.map((item) => item.queuedAt)), this.justThanked);
  }

  /** The gifts waiting get a turn of their own (ADR-0046), together. */
  private thank(base: BasePlan): TurnPlan | undefined {
    const gifts = this.options.triage.takeKinds(["gift"], THANKS_GIFTS);
    if (!gifts.length) return undefined;
    const milestone = this.takeMilestone();
    // The run a gift just ended is part of its thank-you, not a turn of its own.
    const played = this.arcade.takeCue();
    const also = [milestone && `${milestone.note}: celebrate it in a few words.`, played?.note].filter(Boolean).join(" ");
    return {
      ...base,
      kind: "thanks",
      items: gifts,
      ...(this.arcade.hostContext() && gifts.some((item) => item.events.some((event) => this.robotGifts.has(event))) ? { note: ARCADE_THANKS } : {}),
      ...(also ? { also } : {}),
      originAt: Math.min(...gifts.map((item) => item.event.at)),
    };
  }

  /** A reaction to the people waiting. */
  private react(now: number, base: BasePlan): TurnPlan | undefined {
    const focus = this.takeFocus();
    if (!focus.items.length) return undefined;
    const also = this.takeMilestone();
    const first = Math.min(...focus.items.map((item) => item.event.at));
    // With nobody else waiting, an answer is as good a place as any to get the room going.
    const lead = !focus.brief && !focus.late && !also && this.controls.takeLead(now);
    return {
      ...base,
      kind: "react",
      items: focus.items,
      brief: focus.brief,
      ...(lead ? { lead } : {}),
      ...(focus.late ? { note: "It came in a bit earlier: say who asked, and keep it quick." } : {}),
      ...(also ? { also: `${also.note}: celebrate it in a few words.` } : {}),
      originAt: Number.isFinite(first) ? first : now,
    };
  }

  /** The host goes on with its own unfinished thought, or comes back to it after answering someone. */
  private pickUp(thread: NonNullable<typeof this.thread>, base: BasePlan): TurnPlan {
    const last = thread.beats + 1 >= THREAD_BEATS;
    const land = last ? "land it now: this is its last beat, so no [more]." : "go on from there, or land it.";
    return {
      ...base,
      kind: "thread",
      items: [],
      note: thread.interrupted ? `you were interrupted. Come back to it with a natural bridge, only if it still fits the mood, and ${land} If it doesn't, write only [pass].` : land,
      line: "E continuando o que eu estava falando...",
    };
  }

  /** A show moment is still news: its clock leaves time to act on it, or it only just happened. */
  private isNews(cue: ShowCue, now: number): boolean {
    if (cue.stillTrue?.() === false) return false;
    if (cue.closesAt !== undefined) return cue.closesAt - now >= MIN_ANNOUNCE_MS;
    return cue.keeps === true || now - cue.at < EVENT_CUE_TTL_MS;
  }

  /**
   * The people a reaction covers: the follows and returning viewers waiting,
   * then the few messages worth most right now, oldest first. Plain
   * messages older than the newest one picked are let go (they're still in
   * the room the host saw); questions stay, fading, unless the host already
   * got to them: it sees everyone's messages and often answers one it wasn't
   * pointed at.
   */
  private takeFocus(): { items: QueueItem[]; brief: boolean; late: boolean } {
    const triage = this.options.triage;
    const conversation = this.engine.conversation;
    triage.discard((item) => conversation.addressed(item.event));
    const inOrder = (a: QueueItem, b: QueueItem) => a.event.at - b.event.at || a.seq - b.seq;
    // On channels that balance gifts with chat, an answer thanks the small gifts waiting in the same breath.
    const support = triage.takeKinds(this.giftsFirst() ? PEOPLE_KINDS : SUPPORT_KINDS, REACT_SUPPORT).sort(inOrder);
    const chat = triage.takeKinds(["chat", "question"], REACT_CHAT).sort(inOrder);
    const newest = chat.at(-1);
    if (newest) triage.discard((item) => item.event.kind === "chat" && !isQuestion(item.event) && inOrder(item, newest) < 0);
    const late = newest !== undefined && newest.event.at < this.answeredAt;
    if (newest) this.answeredAt = Math.max(this.answeredAt, newest.event.at);
    const brief = triage.pending() > 0 || support.length + chat.length > 4;
    return { items: [...support, ...chat], brief, late };
  }

  private hasMilestone(now: number): boolean {
    if (now - this.milestoneAt >= MILESTONE_TTL_MS) {
      this.pendingMilestone = undefined;
      this.pendingLevels.clear();
    }
    return this.pendingMilestone !== undefined || (this.pendingLevels.size > 0 && now - this.levelTalkAt >= LEVEL_TALK_GAP_MS);
  }

  private takeMilestone(): { note: string; line: string } | undefined {
    if (!this.hasMilestone(this.now())) return undefined;
    // The note is for the model (English numbers); the line is spoken by the offline host (Brazilian numbers).
    const moments: Array<{ note: string; line: string }> = [];
    if (this.pendingMilestone !== undefined) {
      const crossed = this.pendingMilestone;
      moments.push({ note: `the stream just passed ${crossed.toLocaleString("en-US")} likes`, line: `Passamos de ${crossed.toLocaleString("pt-BR")} curtidas` });
    }
    this.pendingMilestone = undefined;
    const now = this.now();
    if (this.pendingLevels.size > 0 && now - this.levelTalkAt >= LEVEL_TALK_GAP_MS) {
      const ups = [...this.pendingLevels.values()].sort((a, b) => b.level - a.level).slice(0, 3);
      moments.push({
        note: `fan level-ups: ${ups.map((up) => `${up.name} reached fan level ${up.level}`).join(", ")} (congratulate them by name)`,
        line: ups.map((up) => `Parabéns, ${up.name}, nível ${up.level} de fã`).join(". "),
      });
      this.pendingLevels.clear();
      this.levelTalkAt = now;
    }
    if (moments.length === 0) return undefined;
    return { note: moments.map((m) => m.note).join("; and "), line: moments.map((m) => m.line).join(". ") };
  }

  /** A viewer reached a new fan level: an alert on stage now; from level 3 the host congratulates them when it can. */
  private levelUp(viewer: Viewer, level: number): void {
    if (level < 2) return;
    const name = this.boardName(viewer);
    this.options.stage.fanLevel?.(name, level);
    this.sound("levelup");
    if (level < LEVEL_TALK_FROM) return;
    this.pendingLevels.set(viewer.id, { name, level });
    this.milestoneAt = this.now();
  }

  /** A wave of arrivals brings the next call to people scrolling past forward. */
  private noteArrival(now: number): void {
    this.arrivals = [...this.arrivals.filter((at) => now - at < ARRIVALS_WINDOW_MS), now];
    if (this.arrivals.length >= ARRIVALS_FOR_HOOK && this.opened) this.hookAt = Math.min(this.hookAt, Math.max(now, this.lastHookAt + HOOK_MIN_GAP_MS));
  }

  /** The quiet moment's call to people scrolling past, when one is due: its note for the host, with the offer big on stage. */
  private takeHook(): string | undefined {
    const now = this.now();
    if (now < this.hookAt || this.visits.coming() || this.eventBusy() || this.arcade.active() || this.options.games?.isActive() || this.challenge.shown()) return undefined;
    const hooks = this.perksOn() && this.giftAsks() === "active" ? [...HOOKS, PERKS_HOOK] : HOOKS;
    const hook = hooks[this.hookIndex++ % hooks.length] as (typeof HOOKS)[number];
    this.hookAt = now + HOOK_EVERY_MS;
    this.lastHookAt = now;
    this.arrivals = [];
    this.options.stage.hook?.(hook.banner);
    this.hookHideAt = now + HOOK_SHOW_MS;
    return `People scrolling through LIVEs are passing by and decide in a second or two. Open with a short, punchy line straight to them ("ei, você que tá passando!"), then give them a reason to stay: they can ${hook.offer}. The stage shows it big: "${hook.banner}". Two short sentences.`;
  }

  private hideHook(): void {
    if (this.hookHideAt === Infinity) return;
    this.hookHideAt = Infinity;
    this.options.stage.hook?.(null);
  }

  /** A gift that goes ahead of everything is waiting for its thank-you (ADR-0046). */
  private giftsWaiting(): boolean {
    const gifts = this.options.triage.peek().filter((item) => item.event.kind === "gift");
    return gifts.length > 0 && this.giftWorth(gifts, this.now()) >= WORTH.gift;
  }

  /** Something just moved on stage (a gift, a follow): the next flourish can wait. */
  private stirred(now: number): void {
    if (this.flourishAt !== Infinity) this.flourishAt = Math.max(this.flourishAt, now + FLOURISH_EVERY_MS);
  }

  /** A small move on stage when nothing has moved for a while, so the stream never looks frozen to someone scrolling past. */
  private maybeFlourish(now: number): void {
    if (now < this.flourishAt || this.paused) return;
    this.flourishAt = now + FLOURISH_EVERY_MS;
    if (this.arcade.active() || this.options.games?.isActive() || this.options.ranking?.isRevealing()) return;
    this.options.stage.fx?.(FLOURISHES[this.flourishIndex++ % FLOURISHES.length] as Effect, 0.7);
  }

  // ---- gift powers (ADR-0039) ------------------------------------------------------

  private perksOn(): boolean {
    // While the robot plays, a gift does something to its game instead (ADR-0053).
    return !this.arcade.active() && (this.options.giftPerks?.() ?? true);
  }

  /** Whether a gift gets its prize: not while it does something to the robot's game, except right after a switch (ADR-0060). */
  private prizesOn(): boolean {
    const robotTakesIt = this.arcade.active() && !(this.visits.visiting() && (this.arcade.isCovered() || this.visits.both(this.now())));
    return !robotTakesIt && (this.options.giftPerks?.() ?? true);
  }

  /** The always-on support ticker (ADR-0041), sent again only when what it says changes. */
  private publishTicker(): void {
    const on = this.supportOn();
    const perks = this.perksOn();
    const asks = this.giftAsks();
    const push = this.arcade.pushStatus();
    if (push) {
      const now = this.now();
      const key = `arcade:${push.hurt}:${push.help}:${push.target}`;
      if (key === this.tickerKey || (this.tickerKey.startsWith("arcade:") && now - this.pushSentAt < PUSH_TICKER_MS)) return;
      this.tickerKey = key;
      this.pushSentAt = now;
      this.options.stage.ticker?.(arcadeTicker(push));
      return;
    }
    const key = on ? `${perks}:${asks}` : "off";
    if (key === this.tickerKey) return;
    this.tickerKey = key;
    this.options.stage.ticker?.(on ? supportTicker({ perks, asks }) : null);
  }

  /** What a gift unlocked: on stage now, and what the host should know when it thanks the gift. */
  private unlockPerks(event: Extract<LiveEvent, { kind: "gift" }>, debut: boolean): string[] {
    if (!(this.options.giftPerks?.() ?? true)) return [];
    const now = this.now();
    const name = this.boardName(event.viewer);
    const { id } = event.viewer;
    const unlocked = this.unlock(event, name, debut, now);
    const sum = this.perks.patron(id, now);
    // Whoever gives is answered sooner, the more the sooner.
    if (this.throne.at(now)?.id !== id) this.options.triage.promote(id, sum >= 5 ? "vip" : "patron", patronBoost(sum), now + PATRON_MS);
    const crowned = this.throne.offer(id, name, this.perks.total(id, now), now);
    if (!crowned) {
      this.publishKing(now);
      return unlocked;
    }
    const before = this.kingId && this.kingId !== id ? this.kingName : "";
    this.enthrone(now);
    return [...unlocked, `is the new KING OF THE LIVE, for giving the most right now${before ? `, and took the crown from ${before}` : ""}: bow, and give them a royal title`];
  }

  /** The step or steps a gift gets (ADR-0054). While the robot plays, a gift does something to its game instead. */
  private unlock(event: Extract<LiveEvent, { kind: "gift" }>, name: string, debut: boolean, now: number): string[] {
    const unlock: Unlock | null = this.perks.gift(event.viewer.id, name, event.diamonds, now, debut, this.prizesOn());
    this.publishSum(now);
    if (!unlock) return [];
    const { perk, own, gives } = unlock;
    if (own) this.options.stage.perk?.(name, own.label);
    this.options.stage.perk?.(name, perk.label);
    this.options.stage.fx?.("stars", 1.5);
    this.sound("levelup");
    // The pick opens with the thank-you, which tells them how to choose (one turn, not two).
    const pick = gives.pick ? this.queuePick(event.viewer.id, name, "gift", now, false) : undefined;
    if (gives.anthem) this.anthems = [...this.anthems, name].slice(-2);
    const waits = gives.pick && !pick && this.picksWait(now) ? "; they pick the next game as soon as the robot is done playing" : "";
    const choose = pick ? `; the card on screen shows their pick of the next game (${pick}): tell ${name} to type the number now, they have ${PICK_MS / 1000} seconds` : "";
    const given = this.powers.give(gives, event.viewer.id, name, perk.diamonds, now);
    // Up at once, not on the next tick.
    this.publishPowers(now);
    const what = given.notes.length ? ` (${given.notes.join("; ")})` : "";
    const change = given.words.length ? `; they can type a word to change it, shown on stage (${given.words.slice(0, 4).join(", ")}...)` : "";
    const summed = own ? ` with ${own.label} for this gift, and ${perk.label} because their gifts in the last minutes added up` : ` ${perk.label}`;
    return [`unlocked${summed}: ${name} ${perk.note}${what}${change}; make it a moment${choose}${waits}`];
  }

  // ---- the king of the live (ADR-0057) ---------------------------------------------

  private kingName = "";

  private voteWeight(viewerId: string): number {
    return voteWeight(this.perks.patron(viewerId, this.now()), this.throne.at(this.now())?.id === viewerId);
  }

  /** The crown is on somebody new: their entrance, and what a king gets. */
  private enthrone(now: number): void {
    const king = this.throne.at(now);
    if (!king) return;
    this.options.stage.crown?.(king.name);
    this.options.stage.fx?.("fireworks", 2.5);
    this.sound("fanfare");
    this.dethrone(now);
    this.kingId = king.id;
    this.kingName = king.name;
    this.options.triage.promote(king.id, "king", KING_BOOST, king.until);
    if (!this.arcade.active() || this.visits.visiting()) this.queuePick(king.id, king.name, "king", now);
    this.remember({ at: now, kind: "show", text: `${king.name} is the king of the live now.` });
    this.publishKing(now);
  }

  /** Whoever had the crown is still answered as someone who gave. */
  private dethrone(now: number): void {
    if (!this.kingId) return;
    const sum = this.perks.patron(this.kingId, now);
    this.options.triage.promote(this.kingId, "vip", patronBoost(sum), sum ? now + PATRON_MS : now);
    this.kingId = null;
  }

  /** The crown changes hands on its own when a king's safe minutes end, or comes off when the reign does. */
  private watchThrone(now: number): void {
    const king = this.throne.at(now);
    if (king && king.id !== this.kingId) {
      const before = this.kingName;
      this.enthrone(now);
      this.eventCues.push({
        at: now,
        note: `${king.name} just took the crown${before ? ` from ${before}` : ""} for giving the most: they're the king of the live now. Announce it like a coronation, by name, in one or two short sentences.`,
        line: `Temos um novo rei: ${king.name}!`,
        history: `${king.name} took the crown.`,
      });
    } else if (!king && this.kingId) {
      this.remember({ at: now, kind: "show", text: `${this.kingName}'s reign just ended: the crown is free.` });
      this.dethrone(now);
    }
    this.publishKing(now);
  }

  private publishKing(now: number): void {
    const king = this.throne.at(now);
    const next = this.throne.next(now);
    const key = king ? `${king.id}/${king.sum}/${king.until}/${next?.id ?? ""}/${next?.sum ?? ""}` : "";
    if (key === this.kingKey) return;
    this.kingKey = key;
    this.options.stage.boss?.(king && { name: king.name, leftMs: king.until - now, beat: (next?.sum ?? king.sum) + 1, ...(next ? { next: { name: next.name, inMs: Math.max(0, king.safeUntil - now) } } : {}) });
  }

  // ---- the gift ladder's changes to the show (ADR-0054) ------------------------------

  /** The sum on stage is a fact about the last gift, never something the host brings up. */
  private publishSum(now: number): void {
    const sum = this.perksOn() ? this.perks.sum(now) : null;
    const key = sum ? `${sum.id}/${sum.diamonds}/${sum.until}` : "";
    if (key === this.sumKey) return;
    this.sumKey = key;
    this.options.stage.sum?.(sum && { name: sum.name, diamonds: sum.diamonds, target: sum.next.diamonds, prize: sum.next.card, leftMs: sum.until - now });
  }

  /** Sends the stage what gifts are changing, when that changed. */
  private publishPowers(now: number): void {
    const key = this.powers.key(now);
    if (key === this.powersKey) return;
    this.powersKey = key;
    this.options.stage.powers?.(this.powers.view(now));
  }

  /** A giver's message that changes what they gave: a word from the list, or a name for the host. */
  private changePower(event: Extract<LiveEvent, { kind: "chat" | "question" }>): boolean {
    const now = this.now();
    const { id } = event.viewer;
    if (this.powers.choose(id, event.text, now)) {
      this.publishPowers(now);
      this.sound("whoosh");
      return true;
    }
    const nick = this.powers.nickRequest(id, event.text, now);
    if (nick === undefined) return false;
    if (nick && nicknameAllowed(nick, this.blocklist())) void this.nameHost(id, nick);
    return true;
  }

  /** A name a viewer wrote for the host goes up only once the moderator has passed it; until then the badge stays as it was. */
  private async nameHost(viewerId: string, nick: string): Promise<void> {
    const ok = await (this.options.reviewNick?.(nick) ?? Promise.resolve(false)).catch(() => false);
    const now = this.now();
    if (!ok || !this.powers.setNick(viewerId, nick, now)) return;
    this.publishPowers(now);
    this.sound("reveal");
    this.remember({ at: now, kind: "show", text: `A viewer named you: your badge says "${nick}" now.` });
  }

  /** Someone came in (or spoke for the first time): they may be due an entrance. */
  private noteEntrance(viewer: Viewer): void {
    if (this.greeted.has(viewer.id) || !this.perksOn()) return;
    this.greeted.add(viewer.id);
    if (this.greeted.size > 20_000) this.greeted.delete(this.greeted.values().next().value as string);
    this.arriving = [...this.arriving, { viewer, at: this.now() }];
  }

  /** People who gifted on earlier streams are announced as they come in: nothing to pay, they already did. */
  private maybeEntrance(now: number): void {
    if (!this.arriving.length) return;
    const due = this.arriving.filter(({ at }) => now - at >= BACK_LOAD_MS);
    if (!due.length) return;
    const supporters = due.filter(({ viewer }) => this.options.memory.isReturning(viewer.id) && (this.options.memory.get(viewer.id)?.diamonds ?? 0) >= BACK_DIAMONDS);
    const waiting = this.arriving.filter(({ at }) => now - at < BACK_LOAD_MS);
    if (supporters.length && now - this.backAt >= BACK_GAP_MS && this.perksOn()) {
      const next = supporters.reduce((best, one) => ((this.options.memory.get(one.viewer.id)?.diamonds ?? 0) > (this.options.memory.get(best.viewer.id)?.diamonds ?? 0) ? one : best));
      const big = (this.options.memory.get(next.viewer.id)?.diamonds ?? 0) >= BACK_BIG_DIAMONDS;
      this.backAt = now;
      this.options.stage.back?.(this.boardName(next.viewer), big);
      if (big) this.sound("fanfare");
      supporters.splice(supporters.indexOf(next), 1);
    }
    this.arriving = [...supporters.slice(-BACK_MAX_WAITING), ...waiting];
  }

  private kingContext(now: number): string | undefined {
    const king = this.throne.at(now);
    if (!king) return undefined;
    return `King of the live: ${king.name}, for ${Math.max(1, Math.ceil((king.until - now) / 60_000))} more min (whoever gives the most in five minutes, from ${KING_MIN} diamonds): treat them like royalty, give them a royal title, and do what they ask when it's safe and playful.`;
  }

  /**
   * A viewer gets to pick the next game: theirs opens now, or after the one
   * before it. Returns the options when it opened right away; with `cue`
   * off, the caller's own line announces them.
   */
  private queuePick(id: string, name: string, reason: "gift" | "raffle" | "king", now: number, cue = true): string | undefined {
    if (!this.options.games || this.pick?.ballot.viewerId === id || this.pendingPicks.some((p) => p.id === id)) return undefined;
    this.pendingPicks = [...this.pendingPicks, { id, name, reason }].slice(this.picksWait(now) ? -HELD_PICKS_MAX : -PICKS_MAX);
    return this.maybeOpenPick(now, cue);
  }

  private maybeOpenPick(now: number, cue = true): string | undefined {
    if (this.pick || this.pickedGame || this.picksWait(now)) return undefined;
    const next = this.pendingPicks.shift();
    if (!next) return undefined;
    const ballot = new SoloPick(next.id, next.name, pickOptions(this.random, this.options.games?.status()?.kind), next.reason);
    this.pick = { ballot, closesAt: now + PICK_MS };
    const options = ballot.labels.map((label, i) => `${i + 1}) ${label}`).join(", ");
    this.sound("start");
    if (!cue) return options;
    const pick = this.pick;
    const why = next.reason === "gift" ? "unlocked it with a gift" : next.reason === "king" ? "is the new king of the live" : "won the raffle";
    this.eventCues.push({
      at: now,
      closesAt: pick.closesAt,
      stillTrue: () => this.pick === pick,
      note: `${next.name} ${why} and chooses the next minigame alone: ${options}. Read the options and tell ${next.name}, by name, to type the number in chat now. Make them feel powerful.`,
      line: `${next.name}, você escolhe o próximo jogo! ${ballot.labels.map((label, i) => `${i + 1} para ${label}`).join(", ")}. Digita o número!`,
      history: `${next.name} gets to pick the next game: ${options}.`,
    });
    return options;
  }

  /** The pick is in (or its time ran out and the show drew for them): that game is next. */
  private maybeClosePick(now: number): void {
    const pick = this.pick;
    if (!pick || (!pick.ballot.choice && now < pick.closesAt)) return;
    const chosen = pick.ballot.choice;
    const kind = chosen ?? (pick.ballot.options[Math.floor(this.random() * pick.ballot.options.length)] as GameKind);
    this.pick = null;
    const label = GAME_LABELS[kind];
    const when = this.options.games?.isActive() ? "right after this game" : "right now";
    const cue: ShowCue = {
      at: now,
      // The game they picked waits for this announcement.
      keeps: true,
      note: chosen
        ? `${pick.ballot.name} chose ${label}! Celebrate their choice by name in one line and say it starts ${when}.`
        : `${pick.ballot.name} didn't choose in time, so the show drew ${label} for them. Say so in one playful line, and that it starts ${when}.`,
      line: `${pick.ballot.name} escolheu ${label}!`,
      history: `${pick.ballot.name}'s pick: ${label} (${chosen ? "chosen" : "drawn for them"}), starting ${when}.`,
    };
    this.eventCues.push(cue);
    this.pickedGame = { config: { kind, rounds: PICK_ROUNDS }, by: pick.ballot.name, cue };
    this.options.stage.fx?.("confetti", 1.2);
    this.sound("reveal");
  }

  private pickContext(now: number): string | undefined {
    const pick = this.pick;
    if (!pick) return undefined;
    return `${pick.ballot.name} is choosing the next game (only their message counts, ${Math.max(0, Math.ceil((pick.closesAt - now) / 1000))} s left): ${pick.ballot.labels.map((label, i) => `${i + 1}) ${label}`).join(", ")}.`;
  }

  private canPlayMusic(): boolean {
    return hostPicksMusic(this.persona) && this.options.actions?.playMusic !== undefined;
  }

  private anthemNote(name: string): string {
    return this.canPlayMusic()
      ? `${name} unlocked a personal anthem with a gift. Say one short line introducing "o hino de ${name}", then put on a hype track with play_music as its beat. Rap or sing two short original lines about ${name} as your speech, their name in them.`
      : `${name} unlocked a personal anthem with a gift. Rap or sing two short original lines about ${name}, with their name in them, with all the drama of a stadium anthem.`;
  }

  /** The showcase of what each gift unlocks, now and then, under the character (never over a game, a challenge or a call to passers-by). */
  private maybeShowPerks(now: number): void {
    if (now >= this.perksHideAt) this.hidePerks();
    if (now < this.perksCardAt || this.standby || !this.perksOn() || this.visits.coming()) return;
    if (this.eventBusy() || this.options.games?.isActive() || this.challenge.shown() || this.hookHideAt !== Infinity) {
      this.perksCardAt = now + PERKS_RETRY_MS;
      return;
    }
    this.options.stage.perks?.(perksCard(this.perksTurn++));
    this.perksHideAt = now + PERKS_CARD_SHOW_MS;
    this.perksCardAt = now + PERKS_PACE[this.giftAsks()].every;
  }

  private hidePerks(): void {
    if (this.perksHideAt === Infinity) return;
    this.perksHideAt = Infinity;
    this.options.stage.perks?.(null);
  }

  /** Everything gift powers and challenges put on the show belongs to one stream. */
  private clearShowExtras(): void {
    this.perks.clear();
    this.publishSum(this.now());
    this.powers.clear();
    this.publishPowers(this.now());
    this.arriving = [];
    this.greeted.clear();
    this.throne.clear();
    this.kingId = null;
    this.kingName = "";
    this.publishKing(this.now());
    this.pick = null;
    this.pendingPicks = [];
    this.pickedGame = null;
    this.anthems = [];
    this.eventCues = [];
    this.hidePerks();
    if (this.challenge.shown()) {
      this.challenge.stop();
      this.options.stage.challenge?.(null);
    }
    this.challengeKey = "";
    this.challengedAt = -Infinity;
    this.controls.clearStream();
    this.newcomers = [];
  }

  // ---- room challenges (ADR-0040) --------------------------------------------------

  private noteLikes(now: number, count: number): void {
    const last = this.likeLog.at(-1);
    // One entry a second is plenty for a rate.
    if (last && now - last.at < 1_000) last.count += count;
    else this.likeLog.push({ at: now, count });
    while (this.likeLog.length && now - (this.likeLog[0] as { at: number }).at > LIKE_RATE_MS) this.likeLog.shift();
  }

  /** Likes a minute lately (over the stream so far when it's younger than the window). */
  private likesPerMinute(now: number): number {
    const total = this.likeLog.filter((entry) => now - entry.at <= LIKE_RATE_MS).reduce((sum, entry) => sum + entry.count, 0);
    const minutes = Math.max(1, Math.min(LIKE_RATE_MS, now - this.startedAt) / 60_000);
    return total / minutes;
  }

  /** Starts the next challenge when one is due and the room is free for it; ends the one running when its time is up. */
  private maybeChallenge(now: number): void {
    const ended = this.challenge.tick(now);
    if (ended) this.challengeEnded(ended, now);
    if (now < this.challengeAt || this.challenge.shown() || !this.opened || this.paused || this.standby || this.persona.challenges === false) return;
    // Not while gifts hold the floor either: it would run out before the host could announce it.
    const busy = this.giftsWaiting() || this.options.games?.isActive() || this.options.ranking?.isRevealing() || this.arcade.active() || this.visits.coming() || this.pick || this.vote || this.controls.holding(now) || this.reactOnly() || this.eventBusy();
    if (busy || this.viewers < CHALLENGE_MIN_VIEWERS) {
      this.challengeAt = now + CHALLENGE_RETRY_MS;
      return;
    }
    this.startChallenge(CHALLENGES[this.challengeIndex++ % CHALLENGES.length] as (typeof CHALLENGES)[number], now);
  }

  /** Puts a challenge on stage. One the host called itself (`announced`) needs no announcement. */
  private startChallenge(kind: (typeof CHALLENGES)[number], now: number, own: { word?: string | undefined; announced?: boolean } = {}): void {
    const durationMs = CHALLENGE_MS[kind];
    const seconds = durationMs / 1000;
    const word = own.word ?? (kind === "raffle" ? RAFFLE_WORD : (RUSH_WORDS[Math.floor(this.random() * RUSH_WORDS.length)] as string));
    const target =
      kind === "likes"
        ? niceTarget(Math.min(100_000, Math.max(50, this.viewers * 12, this.likesPerMinute(now) * (seconds / 60) * 1.6)))
        : kind === "chat"
          ? niceTarget(Math.min(300, Math.max(10, this.viewers * 1.2)))
          : 0;
    this.challenge.start({ kind, target, durationMs, word }, now);
    this.challengeAnnounced = own.announced === true;
    this.challengedAt = now;
    this.challengeAt = now + CHALLENGE_EVERY_MS;
    this.hideHook();
    this.sound("start");
    if (own.announced) return;
    const notes = {
      likes: {
        note: `Like challenge, on screen now: ${target.toLocaleString("en-US")} likes in ${seconds} seconds! Rally everyone to tap the screen nonstop, with huge energy, and say there's a prize if they make it.`,
        line: `Desafio das curtidas! ${target.toLocaleString("pt-BR")} curtidas em ${seconds} segundos. Toca na tela sem parar!`,
      },
      chat: {
        note: `Comment rush, on screen now: ${target} messages with "${word}" in ${seconds} seconds! Tell chat to type ${word} as many times as they can, and say there's a prize if they make it.`,
        line: `Chuva de comentários! Digitem ${word} sem parar: ${target} mensagens em ${seconds} segundos!`,
      },
      raffle: {
        note: `Free raffle, on screen now: whoever types ${word} in the next ${seconds} seconds is in, and you'll draw one winner who gets to pick the next game. Entering is free. Say it with energy so people scrolling past join in.`,
        line: `Sorteio relâmpago! Digita ${word} no chat pra participar. Quem ganhar escolhe o próximo jogo!`,
      },
    }[kind];
    this.eventCues.push({
      ...notes,
      at: now,
      closesAt: now + durationMs,
      stillTrue: () => this.challenge.running(),
      onTaken: () => (this.challengeAnnounced = true),
      history: `A ${kind === "likes" ? "like challenge" : kind === "chat" ? "comment rush" : "raffle"} started on stage.`,
    });
  }

  private challengeEnded(ended: NonNullable<ReturnType<RoomChallenge["tick"]>>, now: number): void {
    const stage = this.options.stage;
    if (ended.kind === "raffle") {
      if (!ended.winner) {
        this.sound("fail");
        // The host never got to announce it: nothing to say about it now.
        if (!this.challengeAnnounced) return;
        this.eventCues.push({
          at: now,
          note: "Nobody entered the raffle. Joke about it in one line and say there'll be another one soon, so stick around.",
          line: "Ninguém entrou no sorteio? Vou fazer outro daqui a pouco, hein!",
          history: "Nobody entered the raffle.",
        });
        return;
      }
      const name = ended.winner.name;
      stage.raffleWinner?.(name);
      stage.fx?.("confetti", 2);
      this.sound("fanfare");
      const options = this.queuePick(ended.winner.id, name, "raffle", now, false);
      this.eventCues.push({
        at: now,
        note: `${name} won the raffle (out of ${ended.players})! Congratulate them by name, give them a funny title, and say their prize: they pick the next minigame${options ? `. The card shows their options (${options}): tell ${name} to type the number now, they have ${PICK_MS / 1000} seconds` : ", right after the pick before theirs"}.`,
        line: `${name} ganhou o sorteio! E o prêmio: você escolhe o próximo jogo!`,
        history: `${name} won the raffle, out of ${ended.players}${options ? `, and is picking the next game: ${options}` : ""}.`,
      });
      return;
    }
    const what = ended.kind === "likes" ? `${ended.value.toLocaleString("en-US")} likes` : `${ended.value} messages`;
    if (ended.result === "won") {
      stage.fx?.("fireworks", 3);
      stage.fx?.("confetti", 2);
      this.sound("fanfare");
      const prizes = CHALLENGE_PRIZES.filter((p) => !p.needsMusic || this.canPlayMusic());
      const prize = (prizes[this.prizeIndex++ % prizes.length] as (typeof CHALLENGE_PRIZES)[number]).prize;
      this.eventCues.push({
        at: now,
        note: `The room beat the ${ended.kind === "likes" ? "like challenge" : "comment rush"}: ${what}! Celebrate big and thank everyone, then, as the prize, ${prize}.`,
        line: "Conseguimos! Vocês são demais!",
        history: `The room beat the ${ended.kind === "likes" ? "like challenge" : "comment rush"} with ${what}.`,
      });
    } else {
      this.sound("fail");
      if (!this.challengeAnnounced) return;
      this.eventCues.push({
        at: now,
        note: `The ${ended.kind === "likes" ? "like challenge" : "comment rush"} ended at ${what} of ${ended.target.toLocaleString("en-US")}. So close: tease the room playfully in one line and promise a rematch soon.`,
        line: "Quase! Na próxima a gente consegue.",
        history: `The ${ended.kind === "likes" ? "like challenge" : "comment rush"} fell short: ${what} of ${ended.target}.`,
      });
    }
  }

  // ---- people arriving ---------------------------------------------------------------

  private noteNewcomer(viewer: Viewer, now: number): void {
    const name = this.boardName(viewer);
    if (!name || name === "visitante" || this.newcomers.some((n) => n.id === viewer.id)) return;
    this.newcomers = [...this.newcomers.filter((n) => now - n.at < NEWCOMER_TTL_MS), { id: viewer.id, name, at: now }].slice(-NEWCOMERS_MAX * 2);
  }

  /** Up to three people who just arrived for the first time, to welcome by name (at most every so often). */
  private takeNewcomers(now: number): string[] {
    if (now - this.welcomedAt < WELCOME_GAP_MS) return [];
    const fresh = this.newcomers.filter((n) => now - n.at < NEWCOMER_TTL_MS).slice(-NEWCOMERS_MAX);
    this.newcomers = [];
    if (fresh.length) this.welcomedAt = now;
    return fresh.map((n) => n.name);
  }

  private goalsOn(): boolean {
    return this.persona.goals?.show !== false;
  }

  // ---- what the room unlocks (ADR-0058) --------------------------------------------

  private room(): RoomGoals {
    return this.arcade.active() ? this.robotRoom : this.showRoom;
  }

  /** The room's event has the stage: the show's games and challenges wait for it. */
  private eventBusy(): boolean {
    return this.goalsOn() && this.room().busy();
  }

  /** An event is landing or on, or chat is choosing the next: not just waiting for its turn. */
  private roomOn(): boolean {
    if (!this.goalsOn()) return false;
    const { phase } = this.room().view(this.now());
    return phase !== "fill";
  }

  /** The event waited for a game already (or long enough): nothing else goes ahead of it. */
  private eventTurn(now: number): boolean {
    return (this.options.games?.lastEndedAt() ?? -Infinity) > this.eventSince || now - this.eventSince > EVENT_WAIT_MS;
  }

  private runRoom(now: number): void {
    if (!this.goalsOn()) return;
    const room = this.room();
    const { games, ranking } = this.options;
    // A viewer who gave to pick the next game gets it first. Only one: with gifts coming in all the time, the event would never start.
    if (!room.view(now).waiting) this.eventSince = now;
    const picking = !this.arcade.active() && !this.eventTurn(now) && (this.pick !== null || this.pickedGame !== null || this.pendingPicks.length > 0);
    const free = this.opened && !this.paused && !picking && !this.visits.coming() && !games?.isActive() && !ranking?.isRevealing() && !this.challenge.shown();
    const level = room.bars().map((bar) => `${bar.level}/${bar.target}`).join();
    for (const happened of room.tick(free, this.viewers, now)) this.roomHappened(happened, now);
    if (room.bars().map((bar) => `${bar.level}/${bar.target}`).join() !== level) this.publishGoals();
    const storm = room.on();
    if (storm && this.arcade.active()) this.runStorm(storm, now);
    this.flushToss(now);
    this.publishRoom(now);
  }

  private roomHappened(happened: RoomHappening, now: number): void {
    const { stage } = this.options;
    const say = (note: string, line: string, history: string, extra: Partial<ShowCue> = {}) => this.eventCues.push({ at: now, note, line, history, ...extra });
    const room = this.room();
    if (happened.type === "vote") {
      const [a, b] = happened.options.map((event) => ROOM_EVENT_INFO[event]) as [(typeof ROOM_EVENT_INFO)[RoomEvent], (typeof ROOM_EVENT_INFO)[RoomEvent]];
      this.sound("start");
      say(
        `Chat is choosing the next room event right now, for free: typing ${a.vote} is for "${a.name}" (${a.about}), typing ${b.vote} is for "${b.name}" (${b.about}). Say both words and campaign for the one that's worse for you, or beg against it. Two short sentences.`,
        `Escolham a próxima! Digita ${a.vote} pra ${a.name}, ou ${b.vote} pra ${b.name}!`,
        `Chat is voting on the next room event: "${a.name}" or "${b.name}".`,
        { stillTrue: () => room.view(this.now()).phase === "vote" },
      );
      return;
    }
    const info = ROOM_EVENT_INFO[happened.event];
    const words = info.words.join(info.words.length > 2 ? ", " : " or ");
    if (happened.type === "land") {
      stage.fx?.("fireworks", 3);
      stage.fx?.("confetti", 2);
      this.sound("fanfare");
      this.hideHook();
      this.hidePerks();
      const what = happened.taste ? `a ${happened.lastsMs / 1000}-second taste of "${info.name}", with likes` : `"${info.name}" for ${Math.round(happened.lastsMs / 60_000)} minutes`;
      say(
        `The whole room just unlocked ${what}! Thank them by name (${happened.by}) in a few words, then start it, already in it: ${ROOM_NOTES[happened.event]}${words ? ` Tell chat to type ${words} now.` : ""} Three short sentences at most.`,
        `Vocês liberaram: ${info.name}! ${info.about}.${info.words.length ? ` Digita ${info.words.join(" ou ")}!` : ""}`,
        `The room unlocked the event "${info.name}", thanks to ${happened.by}.`,
        { stillTrue: () => room.busy() },
      );
    } else if (happened.type === "start") {
      this.sound("start");
      this.stormAt = now;
      this.stormStep = 0;
    } else if (happened.type === "end") {
      this.sound("reveal");
      this.tossed = null;
      const verdict = happened.event === "tribunal" ? tribunalVerdict(happened.counts) : "";
      const total = happened.counts.reduce((sum, n) => sum + n, 0);
      if (verdict) {
        say(`The trial is over. The verdict from chat: ${verdict}. React to your sentence in one theatrical line.`, `A sentença saiu: ${verdict.startsWith("CULPADA") ? "culpada" : "inocente"}!`, `The trial ended: ${verdict}.`);
      } else this.remember({ at: now, kind: "show", text: `The event "${info.name}" is over${total ? `; chat typed its word ${total} times` : ""}.` });
    } else this.remember({ at: now, kind: "show", text: `Chat chose the next room event${happened.votes ? `, with ${happened.votes} votes` : ""}: "${info.name}".` });
  }

  /** What happens to the robot during its event: one hit after another, from the whole room. A hit between two runs waits for the next. */
  private runStorm(event: RoomEvent, now: number): void {
    const storm = ROBOT_STORMS[event];
    if (!storm || now < this.stormAt) return;
    const [side, tier] = storm.hits[this.stormStep % storm.hits.length] as (typeof storm.hits)[number];
    if (!this.arcade.roomHit(side, tier)) return;
    this.stormStep += 1;
    this.stormAt = now + storm.everyMs;
  }

  /** On the way to the goal: a small piece of what's coming, at once. */
  private passMark(by: string): void {
    const { event } = this.room().view(this.now());
    this.sound("levelup");
    this.options.stage.fx?.("stars", 1.5);
    const storm = ROBOT_STORMS[event];
    if (storm) this.arcade.roomHit(storm.hits[0]?.[0] ?? "hurt", 1);
    else this.options.stage.toss?.(event, 0, MARK_TOSS, by);
  }

  /** Votes and the event's words are the room's, not messages for the host. */
  private roomChat(event: Extract<LiveEvent, { kind: "chat" | "question" }>): boolean {
    if (!this.goalsOn()) return false;
    const room = this.room();
    const { id } = event.viewer;
    if (room.vote(id, event.text, this.voteWeight(id))) return true;
    const now = this.now();
    const word = room.shout(id, event.text, now);
    if (word === undefined) return false;
    if (word === null) return true;
    this.stirred(now);
    this.tossed ??= { counts: [], by: "" };
    this.tossed.counts[word] = (this.tossed.counts[word] ?? 0) + 1;
    this.tossed.by = this.boardName(event.viewer);
    this.flushToss(now);
    return true;
  }

  private flushToss(now: number): void {
    const { tossed } = this;
    const event = this.room().on();
    if (!tossed || !event || now - this.tossedAt < TOSS_EVERY_MS) return;
    this.tossed = null;
    this.tossedAt = now;
    tossed.counts.forEach((n, word) => {
      if (n) this.options.stage.toss?.(event, word, Math.min(TOSS_MAX, n), tossed.by);
    });
  }

  /** Sends the stage what the room is unlocking, when that changed. */
  private publishRoom(now: number): void {
    const key = this.goalsOn() ? `${this.arcade.active()}|${this.room().key()}` : "";
    if (key === this.roomKey) return;
    this.roomKey = key;
    this.options.stage.room?.(this.roomView(now));
  }

  roomView(now = this.now()): RoomView | null {
    return this.goalsOn() ? this.room().view(now) : null;
  }

  private publishGoals(): void {
    this.options.stage.goals?.(this.goalsView());
  }

  /** The stream's goals as the stage shows them; none when they're turned off. */
  goalsView(): GoalView[] {
    if (!this.goalsOn()) return [];
    // While the robot plays, likes have one job on screen: the room's race against it (ADR-0053).
    return this.arcade.active() ? this.robotRoom.bars().filter((bar) => bar.kind !== "likes") : this.showRoom.bars();
  }

  /** Moves to the next segment in the rotation; the last one ends the loop, and its podium goes first. */
  private advance(now: number, base: BasePlan): TurnPlan {
    if (this.segmentIndex === this.show.length - 1) {
      const podium = this.endLoop(now, base);
      if (podium) return podium;
    }
    return this.changeSegment(now, base);
  }

  /**
   * Every segment has played: reveals the loop's podium (the segment change
   * waits for it) and opens with its first moment. Without scores, the next
   * loop just starts.
   */
  private endLoop(now: number, base: BasePlan): TurnPlan | undefined {
    const ranking = this.options.ranking;
    if (!ranking?.startReveal()) return undefined;
    const cue = ranking.takeCue();
    if (!cue) return undefined;
    this.remember({ at: now, kind: "show", text: cue.history });
    return { ...base, game: ranking.hostContext(), kind: "game", items: [], note: cue.note, line: cue.line };
  }

  private changeSegment(now: number, base: BasePlan): TurnPlan {
    const nextIndex = this.forcedSegment ?? (this.segmentIndex + 1) % this.show.length;
    this.forcedSegment = undefined;
    const previous = this.segment();
    this.learn(now, this.segmentIndex);
    if (this.vote) this.closeVote(nextIndex === this.show.length - 1, now);
    if (nextIndex === 0) {
      this.loops += 1;
      this.finalGame = null;
      // A new loop of the automatic run of show is planned afresh, leaning toward what worked.
      if (this.persona.autoShow) this.show = autoShow(this.loops, this.showSeed, this.focus);
    }
    const nextSegment = this.show[nextIndex] as Segment;
    this.segmentIndex = nextIndex;
    this.segmentDraws.clear();
    this.restartSegmentClock(now);
    this.options.stage.segment(nextSegment);
    this.options.hooks?.onSegment?.(nextSegment);
    this.remember({ at: now, kind: "show", text: `New segment: ${nextSegment.title}` });
    const insight = this.insight(nextIndex);
    return { ...base, segment: previous, kind: "segment_change", items: [], nextSegment, ...(insight ? { insight } : {}) };
  }

  /**
   * A turn for the show on a busy stretch: thank whoever sent gifts, nod to the
   * room as a whole and get on with the segment (or the game). Plain chat that
   * piled up meanwhile is let go: it's in the room the host sees, but nobody
   * waits on an answer. Questions stay queued for the next reaction.
   */
  private moveOn(base: BasePlan): TurnPlan {
    const triage = this.options.triage;
    const support = triage.takeKinds(SUPPORT_KINDS, REACT_SUPPORT).sort((a, b) => a.event.at - b.event.at || a.seq - b.seq);
    triage.discard((item) => item.event.kind === "chat" && !isQuestion(item.event));
    this.chatStreak = 0;
    const segment = this.segment();
    const game = this.options.games?.fillerNote();
    const planned = game ?? (this.takeSupportTalk() ? this.supportTalk() : this.takeIdea(this.now(), true));
    const lead = !planned && this.controls.takeLead();
    const next = planned ?? (lead ? LEAD_NOTE : `get on with "${segment.title}": ${segment.prompt}`);
    return {
      ...base,
      kind: "show",
      items: support,
      note: `Chat is busy and you've been answering people one after another. Don't answer anyone by name this time: one quick line to the whole room, then ${next}`,
      ...(lead ? { lead } : {}),
    };
  }

  /** A quiet moment: something the show has due, a move of the host's own, or the next idea in rotation. */
  private filler(now: number): Partial<TurnPlan> {
    const quiet = this.lastChatAt === null ? {} : { quietSec: Math.round((now - this.lastChatAt) / 1_000) };
    const due = this.dueNote();
    if (due) return { ...quiet, note: due };
    const segment = this.segment();
    if (this.controls.takeLead(now)) return { ...quiet, note: `You're on "${segment.title}" (${segment.prompt}), but ${LEAD_NOTE}`, lead: true };
    return { ...quiet, note: `Keep the show alive for "${segment.title}" (${segment.prompt}). This time, ${this.nextBeat(now)}` };
  }

  /** What the show has for a quiet moment: the game that's on, someone to welcome, a call to passers-by, an idea to come back to. */
  private dueNote(): string | undefined {
    const games = this.options.games?.fillerNote();
    if (games) return games;
    if (this.options.ranking?.isRevealing()) return "The loop's podium is on screen. Celebrate the top players by name in a line or two and invite everyone to play in the next loop.";
    const playing = this.arcade.fillerNote();
    if (playing && !(this.now() >= this.supportTalkAt)) return playing;
    const event = this.goalsOn() && !this.arcade.active() ? this.room().on() : null;
    if (event) return `"${ROOM_EVENT_INFO[event].name}" is on, unlocked by the room. Stay in it, one or two short sentences, something new: ${ROOM_NOTES[event]}`;
    const segment = this.segment();
    // The support explanation is rarer, so it goes first when both are due; the call to passers-by takes the next quiet moment.
    if (this.takeSupportTalk()) return `Keep the show alive for "${segment.title}". This time, ${this.supportTalk()}`;
    // Naming who just arrived beats a call to everyone passing by; the call takes the next quiet moment.
    const now = this.now();
    const newcomers = this.takeNewcomers(now);
    if (newcomers.length) {
      return `Keep the show alive for "${segment.title}". This time, welcome ${newcomers.join(", ")} by name: ${newcomers.length === 1 ? "they're" : "they're all"} here for the first time. One warm, fun line, then tell them one thing they can do right now (play the game on screen, ask you anything, type their name for a nickname).`;
    }
    const hook = this.takeHook();
    if (hook) return hook;
    return this.takeIdea(now);
  }

  private nextBeat(now: number): string {
    const chat = this.engine.conversation.hasViewerChat();
    const upNext = this.upNext(now).length > 0;
    const usable = (beat: (typeof FILLER_BEATS)[number]) =>
      (!beat.needsChat || chat) && (!beat.needsGoals || this.goalsOn()) && (!beat.needsUpNext || upNext) && (!beat.needsSupport || this.supportOn());
    let pick = this.fillerBeats[this.fillerBeat++ % this.fillerBeats.length] as (typeof FILLER_BEATS)[number];
    if (!usable(pick)) pick = this.fillerBeats[this.fillerBeat++ % this.fillerBeats.length] as (typeof FILLER_BEATS)[number];
    return pick.beat;
  }

  /** Something from earlier in this very show beats an idea off a list. It goes in the room, as data: it may retell what a viewer wrote. */
  private takeIdea(now: number, ownOnly = false): string | undefined {
    this.ideas = this.ideas.filter((idea) => now - idea.at < IDEA_TTL_MS);
    // One the host kept for later rests first, or it isn't "later".
    const idea = this.ideas.find((one) => (one.own ? now - one.at >= LATER_REST_MS : !ownOnly));
    if (!idea) return undefined;
    this.ideas = this.ideas.filter((one) => one !== idea);
    this.remember({ at: now, kind: "idea", text: idea.text });
    return "Come back to the newest <idea> in the room, in your own way, as if it had just crossed your mind. If it doesn't fit the mood anymore, say something new instead.";
  }

  /** How the host explains supporting the show and what gifts get; with gift powers on, it names a couple of them too. */
  private supportTalk(): string {
    const benefits = this.goalsOn() ? [...GIFT_BENEFITS, `every diamond brings the whole room closer to "${ROOM_EVENT_INFO[this.room().view(this.now()).event].name}" (${ROOM_EVENT_INFO[this.room().view(this.now()).event].about})`] : GIFT_BENEFITS;
    const talk = `${SUPPORT_TALK[this.giftAsks()]} The benefits of gifting here (name two or three, in your own words): ${benefits.join("; ")}.`;
    if (!this.perksOn()) return talk;
    return `${talk} Then say the show has gift powers, the show's own rules (${perksSummary()}), and name one or two${this.giftAsks() === "active" ? " with energy" : ", to the whole room, without asking anyone by name"}.`;
  }

  private supportOn(): boolean {
    return this.persona.support !== false;
  }

  private giftAsks(): GiftAsks {
    return this.options.giftAsks?.() ?? "light";
  }

  private scheduleSupport(now: number): void {
    if (!this.supportOn()) return;
    const pace = SUPPORT_PACE[this.giftAsks()];
    this.supportCardAt = now + pace.cardFirst;
    this.supportTalkAt = now + pace.talkFirst;
  }

  /** Puts the support card up when it's due (not over an open vote: they share a place), and takes it down after a moment. */
  private maybeShowSupport(now: number): void {
    if (now >= this.supportHideAt) this.hideSupport();
    if (now < this.supportCardAt || this.vote || this.standby) return;
    this.showSupport(now);
  }

  private showSupport(now: number): void {
    this.options.stage.support?.({
      title: `${this.persona.name} é uma IA ao vivo`.slice(0, 60),
      lines: [
        { way: "like", text: "Curta a live" },
        { way: "follow", text: "Siga para não perder" },
        { way: "share", text: "Compartilhe com amigos" },
        { way: "gift", text: "Presentes pagam as contas da IA" },
      ],
    });
    this.supportHideAt = now + SUPPORT_CARD_SHOW_MS;
    this.supportCardAt = now + SUPPORT_PACE[this.giftAsks()].cardEvery;
  }

  private hideSupport(): void {
    if (this.supportHideAt === Infinity) return;
    this.supportHideAt = Infinity;
    this.options.stage.support?.(null);
  }

  /** True when it's time for the host to explain how to support the show; the card goes up with it. */
  private takeSupportTalk(): boolean {
    const now = this.now();
    if (now < this.supportTalkAt) return false;
    this.supportTalkAt = now + SUPPORT_PACE[this.giftAsks()].talkEvery;
    if (!this.vote) this.showSupport(now);
    return true;
  }

  /** When the segment on air ends: its minutes, plus or minus what live focus changed (ADR-0044). */
  private segmentEndsAt(): number {
    if (this.arcade.active()) return this.now() + ARCADE_SEGMENT.minutes * 60_000;
    return this.segmentStartedAt + this.segment().minutes * 60_000 + this.segmentExtraMs;
  }

  private restartSegmentClock(now: number): void {
    this.segmentStartedAt = now;
    this.segmentExtraMs = 0;
    this.segmentJudged = false;
  }

  /** The key a segment's record is kept under: for a game segment, the game it actually played. */
  private keyOf(index: number): string | undefined {
    const segment = this.show[index];
    return segment ? segmentKey(segment, this.segmentGame(index)?.kind) : undefined;
  }

  /** The segment at `index` just ended: folds what it did into the channel's record (ADR-0044). */
  private learn(now: number, index: number): void {
    const ended = this.meter.endSegment(now);
    const scores = this.options.segmentScores;
    const segment = this.show[index];
    const key = this.keyOf(index);
    if (!ended || !scores || !segment || !key) return;
    const record = scores.record(key, segment.title, ended.take.ms / 60_000, ended.score);
    this.options.log?.debug(`segment "${segment.title}" scored ${ended.score.score.toFixed(2)} (average ${record.score.toFixed(2)} over ${record.plays} plays)`);
  }

  /** What the segment at `index` is known for on this channel, for the host's brief. */
  private insight(index: number): string | undefined {
    const key = this.keyOf(index);
    return key ? this.options.segmentScores?.describe(key) : undefined;
  }

  /**
   * Live focus (ADR-0044): once a segment has run most of its time, one that
   * pulls clearly more than the rest of the stream gets more time, and an
   * automatic one that's losing the room wraps up early. A creator's own
   * segments are only ever extended: their run of show is theirs.
   */
  private maybeRefocus(now: number): void {
    if (this.segmentJudged || !this.opened || this.show.length < 2 || this.forcedSegment !== undefined || this.arcade.active()) return;
    const segment = this.segment();
    const elapsed = now - this.segmentStartedAt;
    if (elapsed < Math.max(JUDGE_MIN_MS, segment.minutes * 60_000 * JUDGE_AFTER)) return;
    const live = this.meter.current(now, JUDGE_MIN_MS);
    const endsAt = this.segmentEndsAt();
    const closing = now >= endsAt - EXTEND_LEAD_MS;
    if (live && live.score >= HOT_SEGMENT && closing) {
      const extra = Math.min(EXTEND_MAX_MS, segment.minutes * 30_000);
      this.segmentExtraMs += extra;
      this.segmentJudged = true;
      if (this.vote) this.vote.closesAt += extra;
      this.remember({ at: now, kind: "show", text: `"${segment.title}" is pulling more than the rest of the show right now, so it runs about ${Math.round(extra / 60_000)} more minutes. Keep doing what's working.` });
      this.options.log?.info(`segment "${segment.title}" is doing well (${live.score.toFixed(2)}): extended by ${Math.round(extra / 1000)} s`);
      return;
    }
    // The segment chat votes in keeps time for the vote; an open vote runs to its end.
    const cutTo = now + (this.votesHere() ? VOTE_LEAD_MS : 0);
    if (live && live.score <= COLD_SEGMENT && isAutoSegment(segment) && !this.vote && cutTo < endsAt) {
      this.segmentExtraMs -= endsAt - cutTo;
      this.segmentJudged = true;
      this.options.log?.info(`segment "${segment.title}" is losing the room (${live.score.toFixed(2)}): wrapping it up early`);
      return;
    }
    if (closing) this.segmentJudged = true;
  }

  /** The game a segment plays: its own, or for the last segment, the one chat voted for. */
  private segmentGame(index: number): GameConfig | undefined {
    const segments = this.show;
    if (index === segments.length - 1 && this.finalGame) return this.finalGame;
    const game = segments[index]?.game;
    if (!game) return undefined;
    // A game that was taken out (RETIRED_GAME_KINDS) may still be in a segment saved before: play a random one.
    const kind = game.kind === "random" || RETIRED_GAME_KINDS.includes(game.kind) ? this.drawGame(index) : game.kind;
    return { ...game, kind };
  }

  /** Draws the kind for a "random" segment once, and keeps it until the show moves on. */
  private drawGame(index: number): GameKind {
    let kind = this.segmentDraws.get(index);
    if (!kind) {
      kind = GAME_KINDS[Math.floor(Math.random() * GAME_KINDS.length)] ?? "trivia";
      this.segmentDraws.set(index, kind);
    }
    return kind;
  }

  /** Opens the vote on the last segment's game near the end of the second-to-last segment (ADR-0029). */
  private maybeOpenVote(now: number): void {
    const segments = this.show;
    if (this.vote || this.controls.voting() || this.arcade.active() || this.visits.coming() || !this.opened || this.persona.finalVote === false || segments.length < 2) return;
    if (this.segmentIndex !== segments.length - 2 || this.finalGame) return;
    const endsAt = this.segmentEndsAt();
    if (now < Math.max(this.segmentStartedAt + VOTE_MIN_DELAY_MS, endsAt - VOTE_LEAD_MS)) return;
    const ballot = new FinalVote(voteOptions(this.loops));
    this.vote = { ballot, closesAt: endsAt };
    const last = segments[segments.length - 1] as Segment;
    const options = ballot.labels.map((label, i) => `${i + 1}) ${label}`).join(", ");
    this.voteCue = {
      note: `Chat gets to choose the minigame for the final segment, "${last.title}": ${options}. Announce it with energy, read the options, and tell chat to type the number (one vote each; a gift lately makes it count for more, as the card says). The vote closes when this segment ends.`,
      line: `Vocês escolhem o jogo do quadro final! ${ballot.labels.map((label, i) => `${i + 1} para ${label}`).join(", ")}. Digitem o número!`,
      history: `A vote opened for the final segment's game: ${options}.`,
    };
    this.sound("start");
    this.options.log?.info("vote on the last segment's game opened");
  }

  /** Ends the vote: on the way into the last segment, the winner becomes its game. */
  private closeVote(apply: boolean, now: number): void {
    const vote = this.vote;
    this.vote = null;
    this.voteCue = null;
    if (!vote || !apply) return;
    const winner = vote.ballot.winner();
    const last = this.show[this.show.length - 1] as Segment;
    if (!winner) {
      this.remember({ at: now, kind: "show", text: `Nobody voted for the final segment's game; "${last.title}" goes ahead as planned.` });
      return;
    }
    this.finalGame = { kind: winner, rounds: last.game?.rounds ?? 5, ...(last.game?.topic ? { topic: last.game.topic } : {}) };
    const tally = vote.ballot.tally();
    const votes = vote.ballot.labels.map((label, i) => `${label} ${tally[i] ?? 0}`).join(", ");
    this.remember({ at: now, kind: "show", text: `Chat voted (${votes}): the final segment plays ${GAME_LABELS[winner]}. Say so when you introduce it.` });
    this.options.stage.fx?.("confetti", 1.2);
    this.sound("reveal");
  }

  /** The open vote as the host may see it. */
  private voteContext(): string | undefined {
    const vote = this.vote;
    if (!vote) return undefined;
    const tally = vote.ballot.tally();
    return `Chat is voting the final segment's game (type the number): ${vote.ballot.labels.map((label, i) => `${i + 1}) ${label}: ${tally[i] ?? 0}`).join(", ")}.`;
  }

  /** Keeps the stage's "up next" and like ranking current (sent only when they change). */
  private publishHud(now: number, force = false): void {
    const stage = this.options.stage;
    if (stage.vote) {
      // One viewer's pick of the next game goes over chat's vote while it's open (ADR-0039).
      const pick = this.pick;
      const vote = this.controls.voteView() ?? (this.vote && { title: VOTE_TITLE, options: [...this.vote.ballot.labels], tally: this.vote.ballot.tally() });
      const key = pick ? `pick:${pick.ballot.viewerId}:${pick.ballot.labels.join("|")}` : vote ? `${vote.title}:${vote.options.join("|")}:${vote.tally.join(",")}` : "";
      if (force || (key !== this.voteKey && (key === "" || this.voteKey === "" || pick !== null || now - this.voteSentAt >= LEADERS_EVERY_MS))) {
        this.voteKey = key;
        this.voteSentAt = now;
        stage.vote(
          pick
            ? { title: PICK_TITLE, options: pick.ballot.labels, tally: [], by: pick.ballot.name }
            : vote
              ? { title: vote.title, options: vote.options, tally: vote.tally }
              : null,
        );
      }
    }
    if (stage.challenge) {
      const view = this.challenge.view(now);
      // The countdown runs on stage; only a new count or the result needs a message.
      const key = view ? `${view.kind}:${view.value}:${view.result}:${view.winner}` : "";
      if (force || (key !== this.challengeKey && (key === "" || this.challengeKey === "" || view?.result !== null || now - this.challengeSentAt >= CHALLENGE_SEND_MS))) {
        this.challengeKey = key;
        this.challengeSentAt = now;
        stage.challenge(view);
      }
    }
    if (stage.schedule) {
      const items = this.standby ? [] : this.upNext(now);
      // Overdue items all read as "now", so their key doesn't change every tick.
      const key = items.map((item) => `${item.kind}|${item.title}|${item.at > now ? Math.round(item.at / 1000) : 0}`).join("\n");
      if (force || key !== this.scheduleKey) {
        this.scheduleKey = key;
        stage.schedule(items.map((item) => ({ kind: item.kind, title: item.title, inMs: Math.max(0, item.at - now) })));
      }
    }
    if (stage.leaders) {
      for (const board of LEADER_BOARDS) {
        const sent = this.boardSent[board];
        const revision = this.boards[board].revision();
        if (force || (revision !== sent.revision && now - sent.at >= LEADERS_EVERY_MS)) {
          sent.revision = revision;
          sent.at = now;
          stage.leaders(board, this.boards[board].top(LEADERS_MAX), WINDOWS[board] / 60_000);
        }
      }
    }
  }

  private clearBoards(): void {
    this.boards.likes.clear();
    this.boards.gifts.clear();
  }

  /** How a viewer shows on a ranking: blocklisted or injection-looking names read "visitante". */
  private boardName(viewer: Viewer): string {
    return clip(displayName(viewer, this.blocklist()), 24);
  }

  private blocklist(): readonly string[] {
    return this.options.blocklist?.() ?? [];
  }

  private remember(entry: RoomEntry): void {
    this.engine.conversation.add(entry);
  }

  private sound(sound: Sound): void {
    if (this.persona.sound?.effects !== false) this.options.stage.sfx?.(sound);
  }

  /** Starts the current segment's game when the segment has one and the room is ready for it; a viewer's pick goes first. */
  private maybeStartSegmentGame(now: number): void {
    const games = this.options.games;
    const picked = this.pickedGame;
    if (this.roomOn() || (this.eventBusy() && this.eventTurn(now))) return;
    const announced = picked !== null && !this.eventCues.includes(picked.cue);
    if (games && picked && announced && this.opened && !games.isActive() && !this.options.ranking?.isRevealing() && now - games.lastEndedAt() >= PICK_BREAK_MS) {
      const started = games.start(picked.config, "pick", this.chatSample());
      if (started.ok) {
        this.options.log?.info(`starting the game a viewer picked (${picked.config.kind})`);
        this.pickedGame = null;
        this.maybeOpenPick(now);
      }
      return;
    }
    if (this.arcade.active() || this.visits.coming() || this.eventBusy()) return;
    const own = this.segmentGame(this.segmentIndex);
    const config = own ?? this.interlude(now);
    // Not gated on a quiet room: on a busy stream it never is, and the game's cue gets its own turn.
    if (this.controls.holding(now)) return;
    if (!games || !config || !this.opened || games.isActive() || this.options.ranking?.isRevealing() || this.reactOnly()) return;
    if (now - this.segmentStartedAt < SEGMENT_GAME_DELAY_MS || now - games.lastEndedAt() < GAME_BREAK_MS) return;
    const left = this.segmentEndsAt() - now;
    if (left < MIN_GAME_WINDOW_MS) return;
    const started = games.start(config, "segment", this.chatSample());
    if (started.ok) this.options.log?.info(own ? `starting the segment's game (${config.kind})` : `a short game: there hasn't been one for a while (${config.kind})`);
  }

  /** A short game in the middle of a segment that has none, once the room has waited long enough. Only on shows that play games. */
  private interlude(now: number): GameConfig | undefined {
    const games = this.options.games;
    if (!games || now - Math.max(this.openedAt, games.lastEndedAt()) < GAME_WAIT_MS) return undefined;
    // Gifts don't hold it back: on a busy stream there's always one waiting.
    if (this.challenge.shown() || this.controls.voting() || this.vote || this.pick || this.pickedGame || this.pendingPicks.length) return undefined;
    if (this.votesHere() && this.segmentEndsAt() - now < VOTE_LEAD_MS + INTERLUDE_MS) return undefined;
    if (!this.show.some((segment) => segment.game)) return undefined;
    const last = games.lastKind();
    // Not the one just played, nor the one the next segment is about to play.
    const next = this.segmentGame((this.segmentIndex + 1) % this.show.length)?.kind;
    const pool = GAME_KINDS.filter((kind) => kind !== last && kind !== next);
    return { kind: pool[Math.floor(this.random() * pool.length)] as GameKind, rounds: INTERLUDE_ROUNDS };
  }

  private async runTurn(plan: TurnPlan): Promise<void> {
    this.lastTurnAt = this.now();
    this.skipGap = false;
    const answersChat = plan.kind === "react" && plan.items.some((item) => item.event.kind === "chat" || item.event.kind === "question");
    this.chatStreak = answersChat ? this.chatStreak + 1 : plan.kind === "react" || plan.kind === "thanks" ? this.chatStreak : 0;
    this.justThanked = plan.kind === "thanks";
    const thread = this.thread;
    // The thought being picked up is spent; anything else interrupts the one that's open.
    this.thread = plan.kind === "thread" || !thread ? null : { ...thread, interrupted: true };
    const result = await this.engine.run(plan);
    if (result.ok && result.thread) {
      const beats = plan.kind === "thread" && thread ? thread.beats + 1 : 1;
      if (beats < THREAD_BEATS) this.thread = { line: result.thread, at: this.now(), beats, interrupted: false };
    }
    if (result.scrolledBy.length) {
      // The host never saw these, so no later turn may ask it to answer them.
      const gone = new Set(result.scrolledBy);
      this.options.triage.discard((item) => item.events.every((event) => gone.has(event)));
    }
    if (result.ok) {
      this.failures = 0;
      return;
    }
    this.failures += 1;
    const backoff = Math.min(30_000, 1_000 * 2 ** this.failures);
    this.cooldownUntil = this.now() + backoff;
    this.options.log?.warn(`turn failed; cooling down ${Math.round(backoff / 1000)}s`, result.error);
    this.options.hooks?.onTurnFailed?.(result.error);
  }
}

/** A show moment waiting for the host to announce it (ADR-0051). */
interface ShowCue {
  note: string;
  line: string;
  history: string;
  at: number;
  /** When there's a clock on it: it isn't announced with hardly any time left. */
  closesAt?: number;
  /** False once what it announces is over. */
  stillTrue?: () => boolean;
  /** Something waits for it to be said, however long that takes. */
  keeps?: boolean;
  onTaken?: () => void;
}

/** What every turn says about the stream, before what it's about. */
type BasePlan = Omit<TurnPlan, "kind" | "items">;

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  return items
    .map((item) => ({ item, key: random() }))
    .sort((a, b) => a.key - b.key)
    .map((entry) => entry.item);
}

/** "Hora do quiz · Quiz", or just the title when it already names its game. */
function segmentTitle(segment: Segment, config: GameConfig | undefined): string {
  if (!config) return segment.title;
  const game = gameTitle(config);
  const named = segment.title.toLowerCase().includes(GAME_LABELS[config.kind].toLowerCase());
  return named ? segment.title : clip(`${segment.title} · ${game}`, 60);
}

/** "Quiz" or "Quiz: futebol". */
function gameTitle(config: GameConfig): string {
  const label = GAME_LABELS[config.kind];
  return clip(config.topic ? `${label}: ${config.topic}` : label, 60);
}

/** The targets the creator set for the goals, if any. */
function goalSteps(persona: Persona): { likes?: number; gifts?: number } {
  const goals = persona.goals;
  return { ...(goals?.likes ? { likes: goals.likes } : {}), ...(goals?.gifts ? { gifts: goals.gifts } : {}) };
}

/** "CULPADA, 80 to 41", or nothing when nobody voted. */
function tribunalVerdict([guilty = 0, innocent = 0]: readonly number[]): string {
  if (!guilty && !innocent) return "";
  return guilty >= innocent ? `CULPADA, ${guilty} to ${innocent}` : `INOCENTE, ${innocent} to ${guilty}`;
}
