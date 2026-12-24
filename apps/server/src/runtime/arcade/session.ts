import {
  ARCADE_HZ,
  ARCADE_INFO,
  type ArcadeEvent,
  type ArcadeKind,
  type ArcadeState,
  type BotMode,
  giftHit,
  type Hit,
  hitArcade,
  newArcade,
  type RuntimeSnapshot,
  type Side,
  stepArcade,
} from "@tik-live/shared";
import { ChatPush, PUSH_WORDS } from "./push";

export interface ArcadeStage {
  /** The game as it stands, or null when there's none. The object keeps changing: whoever keeps it sees it live. */
  arcade?(state: ArcadeState | null, sounds: boolean): void;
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
const CUE = { start: 580, record: 140, wrecked: 130, push: 100, newGame: 45, lost: 36 } as const;
/** Gifts that land between two runs wait for the next one. */
const WAITING_MAX = 12;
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
  "explain the rule in one line for whoever just arrived: gifts with a heart help you, any other one wrecks you. Only explain it, don't ask for any",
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

  /** The robot starts playing: one game, or all of them in turn. Records start over. */
  start(only: ArcadeKind | null = null): void {
    const { now, random } = this.options;
    const state = newArcade(Math.floor(random() * 2 ** 31), only);
    this.state = state;
    this.kind = state.kind;
    this.zero = now();
    this.covered = false;
    this.waiting = [];
    this.lastHits = [];
    this.push.clear();
    this.cue = null;
    this.cuedAt = -Infinity;
    const info = ARCADE_INFO[state.kind];
    this.say("start", {
      note: `You start playing games live, by yourself: first "${info.title}" (${info.about}). Say so with swagger, and the one rule: gifts with a heart help you, any other gift wrecks you, and typing ${PUSH_WORDS.hurt} or ${PUSH_WORDS.help} is free. Explain it, don't ask for gifts. Three short sentences.`,
      line: `Agora quem joga sou eu! ${info.title}. Presente de coração me ajuda, qualquer outro me ferra!`,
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
    this.state = null;
    this.cue = null;
    this.waiting = [];
    this.push.clear();
    this.options.stage.arcade?.(null, false);
  }

  /** Plays up to now. While something else is on the board, the game waits and leaves the stage to it. */
  tick(covered: boolean): void {
    const { state } = this;
    if (!state) return;
    const now = this.options.now();
    if (covered !== this.covered) {
      this.covered = covered;
      if (covered) this.options.stage.arcade?.(null, false);
      else {
        this.zero = now - (state.tick * 1_000) / ARCADE_HZ;
        this.publish();
      }
    }
    if (covered) return;
    this.play(now);
    if (now - this.sentAt >= KEYFRAME_MS) this.publish();
  }

  /** A gift hits the game. Returns what it did, for the host's thank-you. */
  gift(giftName: string, diamonds: number, by: string): string | undefined {
    if (!this.state || this.covered) return undefined;
    return this.hit(giftHit(giftName, diamonds, by), false);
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

  /** Lands a hit now, or on the next run when there's none going. */
  private hit(hit: Hit, room: boolean): string | undefined {
    const s = this.state as ArcadeState;
    const now = this.options.now();
    // Up to the moment the gift arrived, so it lands exactly then.
    this.play(now);
    const info = ARCADE_INFO[s.kind];
    const name = (hit.side === "hurt" ? info.hurt : info.help)[hit.tier];
    let what = `${hit.side === "hurt" ? "hit your game with" : "helped your game with"} "${name}"`;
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

