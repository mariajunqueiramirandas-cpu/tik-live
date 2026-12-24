import {
  ARCADE_HZ,
  ARCADE_INFO,
  type ArcadeEvent,
  type ArcadeKind,
  type ArcadeState,
  type BotMode,
  giftHit,
  type Hit,
  type LikeRaceView,
  hitArcade,
  OVER_TICKS,
  newArcade,
  type RuntimeSnapshot,
  type Side,
  stepArcade,
  type Tier,
} from "@tik-live/shared";
import { LikeRace, type LikeStrike } from "./likes";
import { ChatPush, PUSH_WORDS } from "./push";

export interface ArcadeStage {
  /** The game as it stands, or null when there's none. The object keeps changing: whoever keeps it sees it live. */
  arcade?(state: ArcadeState | null, sounds: boolean): void;
  /** How close likes are to wrecking it. */
  arcadeLikes?(race: LikeRaceView | null): void;
}

/** Something in the game worth a word from the host, for a few seconds. */
export interface ArcadeCue {
  note: string;
  line: string;
  history: string;
  worth: number;
  at: number;
}

/** The stage plays the same code, so this only corrects drift and catches up whoever just connected. */
const KEYFRAME_MS = 5_000;
/** Further behind than this (the process was suspended), the game goes on from where it was. */
const CATCH_UP_MS = 5_000;
/** The host talks over the game at most this often; the rest of the time it reacts to gifts and chat, as always. */
const CUE_GAP_MS = 40_000;
/** Except for these: a record, or a run a viewer just ended. */
const BIG_CUE_GAP_MS = 15_000;
/** What a cue is worth on the floor (see WORTH): chat scores 25 to 125. */
const CUE = { start: 580, record: 140, wrecked: 130, room: 135, push: 100, close: 70, likes: 60, newGame: 45, lost: 36 } as const;
/** The likes on stage move at most this often. */
const RACE_EVERY_MS = 500;
/** The room is this close to its goal: time to panic, once per goal. */
const CLOSE = 0.8;
/** A run gets this long to start before likes hit it. */
const LIKES_AFTER_TICKS = 3 * ARCADE_HZ;
/** Gifts that land between two runs wait for the next one. */
const WAITING_MAX = 12;
/** The bill about the last run stays up almost to its end before the robot goes. */
const GOES_AFTER_TICKS = OVER_TICKS - ARCADE_HZ;
/** What the host is told about a gift for this long. */
const FRESH_HIT_MS = 20_000;

const MOODS: Record<BotMode, string> = {
  safe: "scared: you play slow and careful, tremble at everything and hardly ever lose",
  normal: "sharp: you play well, take a risk now and then, and think you're a genius",
  wild: "wild: you play fast and greedy, laugh at danger and crash a lot",
};

/** Ideas for a quiet moment while it plays, in rotation. */
const BEATS = [
  "trash-talk your own game like a football commentator, about what's on screen right now",
  "brag about how you're doing (or make a ridiculous excuse for it) and ask chat how far they think you'll get",
  "say out loud what's scaring you in this game, as if the pressure were getting to you",
  `dare chat to push the game for free: whoever types ${PUSH_WORDS.hurt} pushes against you, ${PUSH_WORDS.help} pushes for you, and a full bar does something small`,
  "drop the game for a second: a quick hot take or a tiny story, then get pulled back by a scare on screen",
  "beg the room to stop tapping the screen, because every like brings the group's goal closer and that's what wrecks you",
  "explain the rule in one line for whoever just arrived: some gifts help you and some wreck you, by their price, and the menu under the game shows which. Only explain it, don't ask for any",
  "ask chat one easy question while pretending you're not distracted by the game",
] as const;

/**
 * The robot's games while they're on (ADR-0053). Plays the game in step with
 * the clock with no model anywhere near it, lands gifts and chat's pushes on
 * it, keeps the stage in step, and says what in it is worth a word.
 */
export class ArcadeSession {
  private state: ArcadeState | null = null;
  /** When the game's tick 0 was, or would have been. */
  private zero = 0;
  private covered = false;
  private sentAt = -Infinity;
  private waiting: Hit[] = [];
  private cue: ArcadeCue | null = null;
  private cuedAt = -Infinity;
  private lastHits: Array<{ at: number; by: string; side: Side; what: string }> = [];
  private kind: ArcadeKind | null = null;
  private beat = 0;
  private readonly push: ChatPush;
  private race: LikeRace | null = null;
  private raceKey = "";
  private raceAt = -Infinity;
  /** The room's goal the host already panicked about. */
  private dreaded = 0;
  /** Between visits (ADR-0060): its records, the games it has left, and gifts meant for it that came too late. */
  private left: Pick<ArcadeState, "best" | "deck" | "kind"> | undefined;
  private owed: Hit[] = [];

  constructor(
    private readonly options: {
      stage: ArcadeStage;
      now: () => number;
      random: () => number;
      sounds: () => boolean;
    },
  ) {
    this.push = new ChatPush();
  }

  active(): boolean {
    return this.state !== null;
  }

  /** The robot starts playing: one game, or all of them in turn. Records start over, except on a visit (ADR-0060). */
  start(only: ArcadeKind | null = null, viewers = 0, visit = false): void {
    const { now, random } = this.options;
    const state = newArcade(Math.floor(random() * 2 ** 31), only, visit ? this.left : undefined);
    this.state = state;
    this.kind = state.kind;
    this.zero = now();
    this.covered = false;
    this.waiting = visit ? this.owed : [];
    this.owed = [];
    this.lastHits = [];
    this.push.clear();
    this.race = new LikeRace(this.zero, viewers);
    this.raceKey = "";
    this.dreaded = 0;
    this.cue = null;
    this.cuedAt = -Infinity;
    const info = ARCADE_INFO[state.kind];
    this.say("start", {
      note: `You start playing games live, by yourself: first "${info.title}" (${info.about}). Say so with swagger, and the one rule: some gifts save you and others wreck you, by their price, and the menu under the game shows which; typing ${PUSH_WORDS.hurt} or ${PUSH_WORDS.help} is free. Never say the prices. Likes wreck you too: the bar on top of the game is the whole room's goal, and everyone has a goal of their own. Explain it, don't ask for gifts. Three short sentences.`,
      line: `Agora quem joga sou eu! ${info.title}. Uns presentes me salvam, outros me ferram: olha o menu!`,
      history: `You started playing "${info.title}" on stage.`,
    });
    this.publish();
  }

  /** Which game was asked for, to start over with the same one. */
  only(): ArcadeKind | null {
    return this.state?.only ?? null;
  }

  stop(): void {
    if (!this.state) return;
    const { best, deck, kind } = this.state;
    this.left = { best, deck, kind };
    // Stopped by hand with gifts waiting for a run: they wait for the next visit.
    this.owed = [...this.owed, ...this.waiting].slice(-WAITING_MAX);
    this.state = null;
    this.cue = null;
    this.waiting = [];
    this.push.clear();
    this.race = null;
    this.options.stage.arcade?.(null, false);
    this.options.stage.arcadeLikes?.(null);
  }

  /** A gift meant for the robot that came just after it left: it lands when it plays again. */
  owe(diamonds: number, count: number, by: string): void {
    this.owed = [...this.owed, giftHit(diamonds, count, by)].slice(-WAITING_MAX);
  }

  /** A new stream: nothing of the last one stays. */
  forget(): void {
    this.left = undefined;
    this.owed = [];
  }

  /** The run is over, everybody saw how it ended, and no gift is waiting for the next one. */
  betweenRuns(): boolean {
    const s = this.state;
    return s !== null && !this.covered && s.phase === "over" && s.tick - s.phaseAt >= GOES_AFTER_TICKS && !this.waiting.length;
  }

  /** A minigame is over it: gifts can't reach its game. */
  isCovered(): boolean {
    return this.covered;
  }

  /** Plays up to now. While something else is on the board, the game waits and leaves the stage to it. */
  tick(covered: boolean): void {
    const { state } = this;
    if (!state) return;
    const now = this.options.now();
    if (covered !== this.covered) {
      this.covered = covered;
      if (covered) {
        this.options.stage.arcade?.(null, false);
        this.options.stage.arcadeLikes?.(null);
      } else {
        this.raceKey = "";
        this.zero = now - (state.tick * 1_000) / ARCADE_HZ;
        this.publish();
      }
    }
    if (covered) return;
    this.play(now);
    const strike = state.phase === "play" && state.tick - state.startedAt >= LIKES_AFTER_TICKS ? this.race?.strike(now) : null;
    if (strike) this.strike(strike);
    this.publishRace(now);
    if (now - this.sentAt >= KEYFRAME_MS) this.publish();
  }

  /** A gift hits the game. Returns what it did, for the host's thank-you. */
  gift(diamonds: number, count: number, by: string): string | undefined {
    if (!this.state || this.covered) return undefined;
    return this.hit(giftHit(diamonds, count, by), false);
  }

  /** The room's event hits the game (ADR-0058). False when there's no run to hit: whoever asks tries again. */
  roomHit(side: Side, tier: Tier): boolean {
    if (!this.state || this.covered) return false;
    return this.hit({ side, tier, power: 1, by: "a sala" }, true) !== undefined;
  }

  /** Likes add up to this person's goal and to the room's (`room`: how much the stream's own count moved). */
  like(viewerId: string, name: string, count: number, room: number): void {
    if (this.covered) return;
    this.race?.like(viewerId, name, count, room, this.options.now());
  }

  /** FERRA and AJUDA push the game for free. True when the message was one of them. */
  chat(viewerId: string, text: string, viewers: number): boolean {
    if (!this.state || this.covered) return false;
    const push = this.push.type(viewerId, text, viewers, this.options.now());
    if (!push) return false;
    if (push.full) {
      const what = this.hit({ side: push.side, tier: 1, power: 1, by: "o chat" }, true);
      const mean = push.side === "hurt";
      if (what) {
        this.say("push", {
          note: `Chat typed ${PUSH_WORDS[push.side]} until the bar filled up, and all of them together just ${what}. ${mean ? "Feel betrayed by the whole room" : "Thank the whole room like they saved your life"} in one line.`,
          line: mean ? "O chat inteiro contra mim? Traidores!" : "O chat me salvou! Amo vocês!",
          history: `Chat's ${PUSH_WORDS[push.side]} bar filled up and ${what}.`,
        });
      }
    }
    return true;
  }

  /** The free words and how full each bar is, for the ticker. */
  pushStatus(): { hurt: number; help: number; target: number } | null {
    return this.state ? this.push.status() : null;
  }

  /** What the host could say about the game right now, and what it's worth. */
  peekCue(): ArcadeCue | null {
    return this.cue;
  }

  takeCue(): ArcadeCue | null {
    const { cue } = this;
    this.cue = null;
    if (cue) this.cuedAt = this.options.now();
    return cue;
  }

  /** The game as the host lives it, for every turn while it's on. */
  hostContext(): string | undefined {
    const s = this.state;
    if (!s || this.covered) return undefined;
    const now = this.options.now();
    const info = ARCADE_INFO[s.kind];
    const best = s.best[s.kind] ?? 0;
    const lines = [
      `You're playing "${info.title}" on screen, live: ${info.about}. It plays by reflex: never decide or narrate moves, just live it. Today you play ${MOODS[s.mode]}.`,
      s.phase === "play"
        ? `Now: run ${s.run}, ${count(s, s.score)}${best ? `, your record is ${best}` : ""}${s.panic > 0.5 ? ", and you're panicking" : ""}.`
        : s.phase === "over" && s.end
          ? `Now: you just lost with ${count(s, s.end.score)}${s.end.by ? `, and it was ${s.end.by}'s fault` : ", all by yourself"}${s.end.record ? ", a new record" : ""}.`
          : `Now: run ${s.run} is about to start${best ? `; your record is ${best}` : ""}.`,
    ];
    const race = this.race?.view(now).room;
    if (race && this.race) lines.push(`Likes wreck you too: ${race.target - race.value} more from the whole room and you get "${info.hurt[this.race.roomHit()]}"${race.value >= race.target * CLOSE ? ", any second now" : ""}.`);
    const hits = this.lastHits.filter((hit) => now - hit.at < FRESH_HIT_MS);
    if (hits.length) lines.push(`Just now: ${hits.map((hit) => `${hit.by} ${hit.what}`).join("; ")}.`);
    lines.push(
      "You suffer out loud and it's funny: panic, plead for mercy, swear playful revenge on whoever wrecks you by name, gloat when you survive, treat whoever helps like a hero. Tease what they did, never who they are. Never ask for a gift, name a price or tell anyone what to send.",
    );
    return lines.join(" ");
  }

  /** What a quiet moment is about while the robot plays. */
  fillerNote(): string | undefined {
    if (!this.state || this.covered) return undefined;
    return `You're in the middle of your game. One or two short sentences: ${BEATS[this.beat++ % BEATS.length] as string}.`;
  }

  status(): RuntimeSnapshot["arcade"] {
    const s = this.state;
    return s && { kind: s.kind, mode: s.mode, run: s.run, score: s.score, best: s.best[s.kind] ?? 0, rotating: s.only === null };
  }

  // ---- internals ------------------------------------------------------------------

  private play(now: number): void {
    const s = this.state as ArcadeState;
    let target = Math.floor(((now - this.zero) * ARCADE_HZ) / 1_000);
    const behind = target - s.tick;
    if (behind > (CATCH_UP_MS * ARCADE_HZ) / 1_000) {
      this.zero = now - (s.tick * 1_000) / ARCADE_HZ;
      target = s.tick;
    }
    while (s.tick < target) for (const event of stepArcade(s)) this.happened(event, s, now);
  }

  private happened(event: ArcadeEvent, s: ArcadeState, now: number): void {
    const info = ARCADE_INFO[s.kind];
    if (event.type === "run") {
      const hits = this.waiting;
      this.waiting = [];
      for (const hit of hits) hitArcade(s, hit);
      if (hits.length) this.publish();
      if (s.kind !== this.kind) {
        this.kind = s.kind;
        this.say("newGame", {
          note: `You just switched games: now it's "${info.title}" (${info.about}). Say what you're up against in one line, with way too much confidence.`,
          line: `Jogo novo: ${info.title}. Essa eu ganho fácil!`,
          history: `You switched to "${info.title}".`,
        });
      }
    } else if (event.type === "record") {
      this.say("record", {
        note: `You just passed your record in "${info.title}" and you're still alive, at ${count(s, event.score)}. Lose your mind over it in one line.`,
        line: "Passei do meu recorde! Ninguém me segura!",
        history: `You beat your record in "${info.title}".`,
      });
    } else if (event.type === "over") {
      const wrecked = event.by !== null;
      const hit = wrecked ? this.lastHits.findLast((h) => h.by === event.by && h.side === "hurt") : undefined;
      this.say(event.record ? "record" : wrecked ? "wrecked" : "lost", {
        note: `Your run in "${info.title}" just ended at ${count(s, event.score)}${event.record ? ", a new record" : ""}. ${
          wrecked ? `It was ${event.by}'s fault${hit ? ` (they ${hit.what})` : ""}: call them out by name, playfully furious, and swear you'll get them back` : "Nobody touched you, you blew it alone: blame something absurd"
        }. One or two short sentences.`,
        line: wrecked ? `${event.by}, foi você! Eu vou me vingar!` : "Não valeu, escorreguei!",
        history: `Your run in "${info.title}" ended at ${count(s, event.score)}${wrecked ? `, because of ${event.by}` : ""}.`,
      });
      this.lastHits = this.lastHits.filter((h) => now - h.at < FRESH_HIT_MS);
    }
  }

  /** Enough likes: somebody's own goal, or the room's. */
  private strike({ room, by, tier, power, likes }: LikeStrike): void {
    const what = this.hit({ side: "hurt", tier, power, by, likes }, true);
    if (!what) return;
    const name = ARCADE_INFO[(this.state as ArcadeState).kind].hurt[tier];
    if (room) {
      this.say("room", {
        note: `The whole room got to ${likes} likes together and dropped "${name}" on your game. The next goal is higher and hits harder. Feel betrayed by every single person watching, in one or two short sentences.`,
        line: `${likes} curtidas pra me ferrar? Vocês não têm coração!`,
        history: `The room reached ${likes} likes and dropped "${name}" on your game.`,
      });
    } else {
      this.say("likes", {
        note: `${by} tapped ${likes} likes only to throw "${name}" at your game. Call them out by name in one line: all that effort, just to see you suffer.`,
        line: `${by}, ${likes} curtidas só pra me ferrar?`,
        history: `${by} reached ${likes} likes and threw "${name}" at your game.`,
      });
    }
  }

  private publishRace(now: number): void {
    const { race } = this;
    if (!race) return;
    const view = race.view(now);
    const s = this.state as ArcadeState;
    const tier = race.roomHit();
    if (view.room.value >= view.room.target * CLOSE && view.room.value < view.room.target && this.dreaded !== view.room.level) {
      this.dreaded = view.room.level;
      this.say("close", {
        note: `Only ${view.room.target - view.room.value} likes left for the whole room to drop "${ARCADE_INFO[s.kind].hurt[tier]}" on your game. Beg everyone to take their finger off the screen, in one line.`,
        line: "Para de curtir, gente! Por favor, tira o dedo da tela!",
        history: "The room is about to reach its like goal against you.",
      });
    }
    const key = JSON.stringify([view, tier]);
    if (key === this.raceKey || now - this.raceAt < RACE_EVERY_MS) return;
    this.raceKey = key;
    this.raceAt = now;
    this.options.stage.arcadeLikes?.({ room: { ...view.room, tier }, each: view.each });
  }

  /** Lands a hit now, or on the next run when there's none going. */
  private hit(hit: Hit, room: boolean): string | undefined {
    const s = this.state as ArcadeState;
    const now = this.options.now();
    // Up to the moment the gift arrived, so it lands exactly then.
    this.play(now);
    const info = ARCADE_INFO[s.kind];
    const name = (hit.side === "hurt" ? info.hurt : info.help)[hit.tier];
    let what = hit.likes ? `got to ${hit.likes} likes and hit your game with "${name}"` : `${hit.side === "hurt" ? "hit your game with" : "helped your game with"} "${name}"`;
    if (hitArcade(s, hit)) this.publish();
    else {
      if (room || this.waiting.length >= WAITING_MAX) return undefined;
      this.waiting.push(hit);
      what = `sent something ${hit.side === "hurt" ? "against" : "for"} you that lands as soon as your next run starts`;
    }
    this.lastHits = [...this.lastHits, { at: now, by: hit.by, side: hit.side, what }].slice(-4);
    return what;
  }

  private say(kind: keyof typeof CUE, cue: Pick<ArcadeCue, "note" | "line" | "history">): void {
    const now = this.options.now();
    const worth = CUE[kind];
    const gap = worth >= CUE.wrecked ? BIG_CUE_GAP_MS : CUE_GAP_MS;
    if (kind !== "start" && now - this.cuedAt < gap) return;
    // What's waiting stays unless this is worth at least as much.
    if (this.cue && this.cue.worth > worth && now - this.cue.at < 10_000) return;
    this.cue = { ...cue, worth, at: now };
  }

  private publish(): void {
    if (this.covered) return;
    this.sentAt = this.options.now();
    this.options.stage.arcade?.(this.state, this.options.sounds());
  }
}

/** "12 peças": the unit is on screen in Portuguese, and the host speaks it. */
function count(s: ArcadeState, score: number): string {
  return `${score} ${ARCADE_INFO[s.kind].unit[score === 1 ? 0 : 1]}`;
}

