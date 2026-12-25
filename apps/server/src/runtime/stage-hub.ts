import {
  DJ_VOLUME_DEFAULT,
  djCredit,
  DISCLOSURE,
  parseMessage,
  PROTOCOL_VERSION,
  stageClientMessageSchema,
  type Effect,
  type Festive,
  type GameScene,
  type GiftSumView,
  type KingView,
  type GoalView,
  type RoomEvent,
  type RoomView,
  type LiveEvent,
  type Look,
  type Segment,
  type Sound,
  type StageRole,
  type StageServerPayload,
  type BoostKind,
  type DjStageTrack,
  type DjSound,
  type DjTrack,
  type ArcadeState,
  type Challenge,
  type LikeRaceView,
  type LeaderBoard,
  type LeaderRow,
  type GiftPowers,
  type PerksCard,
  type Ticker,
  type SupportCard,
  type UpNextItem,
} from "@tik-live/shared";
import type { Logger } from "../log";
import type { AudioStore } from "./audio-store";
import type { StageNotifier } from "./brain/director";
import { BACKPRESSURE_BYTES, type Peer } from "./peer";
import type { SpeechCue, SpeechOutput } from "./voice/pipeline";

/** Time a stage gets to fetch and decode a line before it must have started. */
const START_GRACE_MS = 4_000;
/** Extra time past a started line's real duration before we move on anyway. */
const END_GRACE_MS = 1_500;
/** Stats change with every like; stages need them a few times a second at most. */
const STATS_INTERVAL_MS = 250;
/** A challenge that ended this long ago isn't worth showing to a stage that just connected. */
const CHALLENGE_REPLAY_MS = 6_000;
/**
 * A live stage page sends telemetry every few seconds. One silent this long is
 * frozen (a hidden or background tab, a suspended OBS source) even though its
 * browser still answers WebSocket pings: it doesn't pace the show.
 */
const QUIET_MS = 30_000;
/** Silent this long, an on-air stage is disconnected; if the page wakes up it reconnects and gets the show as it is now. */
const SILENT_CLOSE_MS = 60_000;
const MIN_RECONNECT_MS = 1_000;
export const CLOSE_TOO_FAST = 4008;

type VoteView = NonNullable<Extract<StageServerPayload, { t: "vote" }>["vote"]>;

export interface EngineTelemetry {
  fps: number;
  frameP95: number;
  quality: number;
  renderer: string | null;
  error: string | null;
  at: number;
}

interface StagePeer {
  peer: Peer;
  role: StageRole;
  /** When it last sent anything. */
  heardAt: number;
  /**
   * It let a line run out without finishing it (a frozen or throttled page).
   * It doesn't pace the show again until it reports a line, so one stuck page
   * can't add the start grace to every line.
   */
  lagging: boolean;
  /** What it last said it hears of the DJ's track. */
  dj: { id: string; sound: DjSound } | null;
}

export interface StageHubOptions {
  channelId: string;
  stageKey: string;
  name: string;
  look: Look;
  audio: AudioStore;
  log?: Logger;
  now?: () => number;
}

/** With several stages on air, the show sounds as good as the best of them. */
const SOUND_ORDER: readonly DjSound[] = ["playing", "loading", "blocked", "ended", "failed"];

export type DjListener = (id: string, sound: DjSound) => void;

export type CueListener = (cue: SpeechCue, at: number) => void;

/** A line on stage, waiting for every on-air stage that got it to finish. */
interface Playback {
  cue: SpeechCue;
  /** On-air stages still playing it. */
  pending: Set<string>;
  /** Moves the deadline (a stage started the line and told us how long it really is). */
  rearm(ms: number): void;
  done(): void;
  /** The deadline passed: stop waiting, and stop pacing by the stages that never finished. */
  expire(): void;
}

/**
 * The channel's link to its stage clients (OBS sources, previews, the cloud
 * broadcaster). Lives as long as the channel has connections or a running
 * runtime, so OBS stays connected (showing the idle character) while the
 * host is stopped.
 */
export class StageHub implements SpeechOutput, StageNotifier {
  private readonly peers = new Map<string, StagePeer>();
  private readonly lastDetachAt = new Map<StageRole, number>();
  private readonly playing = new Map<string, Playback>();
  private lastSegment: Segment | undefined;
  private lastGame: GameScene | null = null;
  /** The DJ's track, when it started and what comes next, so a stage that connects joins it mid-track (ADR-0055). */
  private lastDj: { track: DjTrack; startedAt: number; next: DjTrack | undefined } | null = null;
  private lastStats: { viewers: number; likes: number } | undefined;
  /** What's up next and when it was sent, so a stage that connects gets the countdowns from now. */
  private lastSchedule: { items: UpNextItem[]; at: number } | null = null;
  private readonly lastLeaders = new Map<LeaderBoard, { rows: LeaderRow[]; windowMin: number }>();
  private lastVote: VoteView | null = null;
  private lastSupport: SupportCard | null = null;
  private lastHook: { text: string; by?: string } | null = null;
  private lastPerks: PerksCard | null = null;
  /** What gifts are changing and when it was sent, so a stage that connects gets what is left of each (ADR-0054). */
  private lastPowers: { powers: GiftPowers; at: number } | null = null;
  private lastSum: { sum: GiftSumView; at: number } | null = null;
  private festive: Festive | null = null;
  private lastTicker: Ticker | null = null;
  private lastRace: LikeRaceView | null = null;
  /** The robot's game: the live object, not a copy, so a stage that connects gets it as it is now. */
  private lastArcade: { state: ArcadeState; sounds: boolean } | null = null;
  /** The king of the live and when the reign ends (server clock), so a stage that connects counts down from now. */
  private lastBoss: { boss: KingView; at: number } | null = null;
  /** The challenge as last sent and when, so a stage that connects gets its clock from now. */
  private lastChallenge: { challenge: Challenge; at: number } | null = null;
  /** What the room is unlocking and when it was sent, so a stage that connects gets what's left of it (ADR-0058). */
  private lastRoom: { room: RoomView; at: number } | null = null;
  /** The goals as last sent, and as last given (sent with the next tick of the coalescer). */
  private sentGoals: GoalView[] = [];
  private lastGoals: GoalView[] = [];
  private goalsSentAt = 0;
  private goalsTimer: ReturnType<typeof setTimeout> | undefined;
  private statsSentAt = 0;
  private statsTimer: ReturnType<typeof setTimeout> | undefined;
  private telemetry: EngineTelemetry | null = null;
  private cueListener: CueListener | null = null;
  private djListener: DjListener | null = null;
  private djVolume = DJ_VOLUME_DEFAULT;
  private readonly now: () => number;

  constructor(private readonly options: StageHubOptions) {
    this.now = options.now ?? Date.now;
  }

  attach(peer: Peer, role: StageRole): void {
    const lastDetach = this.lastDetachAt.get(role);
    if (lastDetach !== undefined && this.now() - lastDetach < MIN_RECONNECT_MS) {
      this.options.log?.warn(`${role} stage ${peer.id} reconnected too fast; refusing`);
      peer.close(CLOSE_TOO_FAST, "reconnecting too fast");
      return;
    }
    this.peers.set(peer.id, { peer, role, heardAt: this.now(), lagging: false, dj: null });
    this.sendTo(peer, {
      t: "hello",
      serverTime: this.now(),
      name: this.options.name,
      look: this.options.look,
      disclosure: DISCLOSURE,
    });
    // A reconnecting renderer may still be wearing yesterday’s hat.
    this.sendTo(peer, { t: "festive", festive: this.festive });
    if (this.lastSegment) this.sendTo(peer, { t: "segment", title: this.lastSegment.title });
    if (this.lastStats) this.sendTo(peer, { t: "stats", ...this.lastStats });
    if (this.lastGame) this.sendTo(peer, { t: "game", scene: this.lastGame });
    if (this.lastArcade) this.sendTo(peer, { t: "arcade", ...this.lastArcade });
    if (this.lastRace) this.sendTo(peer, { t: "arcade_likes", race: this.lastRace });
    if (this.lastSchedule?.items.length) {
      const elapsed = this.now() - this.lastSchedule.at;
      this.sendTo(peer, { t: "schedule", items: this.lastSchedule.items.map((item) => ({ ...item, inMs: Math.max(0, item.inMs - elapsed) })) });
    }
    for (const [board, last] of this.lastLeaders) if (last.rows.length) this.sendTo(peer, { t: "leaders", board, ...last });
    if (this.lastVote) this.sendTo(peer, { t: "vote", vote: this.lastVote });
    if (this.lastSupport) this.sendTo(peer, { t: "support", card: this.lastSupport });
    if (this.lastHook) this.sendTo(peer, { t: "hook", ...this.lastHook });
    if (this.lastPerks) this.sendTo(peer, { t: "perks", card: this.lastPerks });
    if (this.lastTicker) this.sendTo(peer, { t: "ticker", ticker: this.lastTicker });
    const reign = this.lastBoss;
    const away = reign ? this.now() - reign.at : 0;
    if (reign && reign.boss.leftMs > away) {
      const { boss } = reign;
      this.sendTo(peer, { t: "boss", boss: { ...boss, leftMs: boss.leftMs - away, ...(boss.next ? { next: { ...boss.next, inMs: Math.max(0, boss.next.inMs - away) } } : {}) } });
    }
    const powers = this.replayedPowers();
    if (powers) this.sendTo(peer, { t: "powers", powers });
    const sumLeft = this.lastSum ? this.lastSum.sum.leftMs - (this.now() - this.lastSum.at) : 0;
    if (this.lastSum && sumLeft > 0) this.sendTo(peer, { t: "sum", sum: { ...this.lastSum.sum, leftMs: sumLeft } });
    const challenge = this.replayedChallenge();
    if (challenge) this.sendTo(peer, { t: "challenge", challenge });
    if (this.lastRoom) {
      const { room, at } = this.lastRoom;
      this.sendTo(peer, { t: "room", room: { ...room, leftMs: Math.max(0, room.leftMs - (this.now() - at)) } });
    }
    if (this.lastGoals.length) this.sendTo(peer, { t: "goals", goals: this.lastGoals });
    if (this.lastDj) {
      const offsetMs = this.now() - this.lastDj.startedAt;
      // Past its end the next track is on its way; nothing to join.
      if (offsetMs < this.lastDj.track.seconds * 1000) this.sendTo(peer, this.djMessage(this.lastDj.track, offsetMs, this.lastDj.next));
    }
    this.options.log?.debug(`${role} stage ${peer.id} connected`);
  }

  detach(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    this.peers.delete(peerId);
    this.lastDetachAt.set(entry.role, this.now());
    // A stage that left can't finish its lines; don't wait for it.
    for (const playback of [...this.playing.values()]) this.settle(playback, peerId);
    this.options.log?.debug(`${entry.role} stage ${peerId} disconnected`);
  }

  handleMessage(peerId: string, raw: unknown): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    const message = parseMessage(stageClientMessageSchema, raw);
    if (!message) return;
    entry.heardAt = this.now();
    switch (message.t) {
      case "ready":
        entry.role = message.role;
        break;
      case "started": {
        entry.lagging = false;
        const playback = this.playing.get(message.id);
        if (playback?.pending.has(peerId)) {
          // For streamed clips the stage reports the initial estimate while audio
          // is still arriving; never let it shorten a real duration from stream.done.
          const durationMs = playback.cue.audio?.stream
            ? Math.max(message.durationMs || 0, playback.cue.durationMs)
            : message.durationMs || playback.cue.durationMs;
          playback.rearm(durationMs + END_GRACE_MS);
        }
        break;
      }
      case "spoken": {
        entry.lagging = false;
        // Only stages that are really on air pace the host; previews don't.
        const playback = this.playing.get(message.id);
        if (playback) this.settle(playback, peerId);
        break;
      }
      case "telemetry":
        if (entry.role !== "preview") {
          this.telemetry = {
            fps: message.fps,
            frameP95: message.frameP95,
            quality: message.quality,
            renderer: message.renderer ?? null,
            error: message.error ?? null,
            at: this.now(),
          };
          entry.dj = message.dj ?? null;
          this.hearDj();
        }
        break;
    }
  }

  isEmpty(): boolean {
    return this.peers.size === 0;
  }

  /**
   * Disconnects on-air stages that went silent (a frozen page whose browser
   * still answers pings, so the socket never times out). Called every few
   * seconds by the manager. Returns how many were closed.
   */
  sweep(): number {
    let closed = 0;
    for (const [id, entry] of [...this.peers]) {
      if (entry.role === "preview" || this.now() - entry.heardAt < SILENT_CLOSE_MS) continue;
      this.options.log?.info(`${entry.role} stage stopped responding; disconnecting it`);
      this.detach(id);
      entry.peer.close(4000, "stage not responding");
      closed += 1;
    }
    return closed;
  }

  counts(): { program: number; preview: number; broadcast: number } {
    const out = { program: 0, preview: 0, broadcast: 0 };
    for (const { role } of this.peers.values()) out[role] += 1;
    return out;
  }

  engineTelemetry(): EngineTelemetry | null {
    if (!this.telemetry || this.now() - this.telemetry.at > 60_000) return null;
    return this.telemetry;
  }

  /** Persona name or look changed: stages morph to the new look without reloading. */
  setLook(name: string, look: Look): void {
    this.options.name = name;
    this.options.look = look;
    this.broadcast({ t: "look", name, look });
  }

  /** What the show is dressed up for (ADR-0056). Asked every few seconds, so stages only hear about a change. */
  setFestive(festive: Festive | null): void {
    if (festive === this.festive) return;
    this.festive = festive;
    this.broadcast({ t: "festive", festive });
  }

  /** The running runtime listens for outgoing cues to measure latency. */
  setCueListener(listener: CueListener | null): void {
    this.cueListener = listener;
  }

  get stageKey(): string {
    return this.options.stageKey;
  }

  setStageKey(stageKey: string): void {
    this.options.stageKey = stageKey;
  }

  /** Tells stages the server is going away; they keep the last frame and reconnect. */
  hold(): void {
    this.broadcast({ t: "hold" });
  }

  /**
   * Reloads the page in every OBS source (the owner asked from the dashboard).
   * Previews and the cloud broadcaster are left alone: the broadcaster drives
   * its own page and a reload would cut the stream. Returns how many reloaded.
   */
  reloadProgram(): number {
    const data = JSON.stringify({ v: PROTOCOL_VERSION, t: "reload" });
    let sent = 0;
    for (const { peer, role } of this.peers.values()) {
      if (role !== "program") continue;
      peer.send(data);
      sent += 1;
    }
    this.options.log?.info(`asked ${sent} stage${sent === 1 ? "" : "s"} to reload`);
    return sent;
  }

  closeAll(code = 1001, reason = "channel removed"): void {
    clearTimeout(this.statsTimer);
    this.statsTimer = undefined;
    clearTimeout(this.goalsTimer);
    this.goalsTimer = undefined;
    for (const { peer } of this.peers.values()) peer.close(code, reason);
    this.peers.clear();
  }

  // ---- SpeechOutput -------------------------------------------------------

  prefetch(cue: SpeechCue): void {
    const audioUrl = this.audioUrlFor(cue);
    if (audioUrl) this.broadcast({ t: "prefetch", audioUrl });
  }

  /**
   * Sends a line and resolves once every on-air stage that got it finished
   * it (ADR-0022): the show never runs ahead of the slowest stage on air, so
   * no stage has a sentence cut short by the next one. A stage that stalls
   * is waited for until the line should have ended plus a grace period.
   */
  play(cue: SpeechCue, signal: AbortSignal): Promise<void> {
    const audioUrl = this.audioUrlFor(cue);
    this.broadcast({
      t: "speak",
      id: cue.id,
      text: cue.text,
      emotion: cue.emotion,
      audioUrl,
      durationMs: cue.durationMs,
      ...(cue.fx?.length ? { fx: cue.fx } : {}),
    });
    this.cueListener?.(cue, this.now());

    const onAir = [...this.peers].filter(([, entry]) => this.paces(entry)).map(([id]) => id);
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const playback: Playback = {
        cue,
        pending: new Set(onAir),
        rearm: (ms) => {
          clearTimeout(timer);
          timer = setTimeout(playback.expire, ms);
        },
        expire: () => {
          for (const id of playback.pending) {
            const entry = this.peers.get(id);
            if (!entry || entry.lagging) continue;
            entry.lagging = true;
            this.options.log?.warn(`a ${entry.role} stage didn't finish a line in time; the show won't wait for it until it catches up`);
          }
          playback.done();
        },
        done: () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", playback.done);
          if (this.playing.get(cue.id) === playback) this.playing.delete(cue.id);
          resolve();
        },
      };
      // With no on-air stage connected (e.g. OBS not open yet), pace speech by
      // its estimated duration so the show's rhythm stays realistic.
      playback.rearm(onAir.length > 0 ? cue.durationMs + START_GRACE_MS : cue.durationMs);
      signal.addEventListener("abort", playback.done, { once: true });
      this.playing.set(cue.id, playback);
    });
  }

  interrupt(): void {
    this.broadcast({ t: "stop" });
    for (const playback of [...this.playing.values()]) playback.done();
  }

  /** On air and answering: its `started` and `spoken` set the show's pace. */
  private paces(entry: StagePeer): boolean {
    return entry.role !== "preview" && !entry.lagging && this.now() - entry.heardAt < QUIET_MS;
  }

  private settle(playback: Playback, peerId: string): void {
    if (!playback.pending.delete(peerId)) return;
    if (playback.pending.size === 0) playback.done();
  }

  private audioUrlFor(cue: SpeechCue): string | null {
    const audio = cue.audio;
    if (!audio) return null;
    const base = `/api/stage/${this.options.stageKey}/audio/${cue.id}`;
    if (audio.stream) {
      // Progressive clip: register once (prefetch and play share it), then pump
      // chunks into the store as synthesis delivers them. The stage fetches the
      // URL right away and plays each chunk as it lands.
      if (!this.options.audio.has(this.options.channelId, cue.id)) {
        this.options.audio.openStream(this.options.channelId, cue.id, audio.mime, audio.stream.sampleRate);
        this.pump(cue);
      }
      return `${base}?stream=1`;
    }
    this.options.audio.put(this.options.channelId, cue.id, audio);
    return base;
  }

  /** Streams a cue's audio into the store and corrects the watchdog once the real duration is known. */
  private pump(cue: SpeechCue): void {
    const stream = cue.audio?.stream;
    if (!stream) return;
    void (async () => {
      try {
        for await (const chunk of stream.chunks) {
          this.options.audio.writeChunk(cue.id, chunk);
        }
        this.options.audio.closeStream(cue.id);
      } catch (err) {
        // Mid-line failure: readers drain what arrived and the show moves on.
        this.options.audio.closeStream(cue.id, err);
        this.options.log?.warn("streaming TTS broke mid-line; the stage plays what arrived", err);
      }
    })();
    void stream.done.then(
      (ms) => {
        cue.durationMs = ms;
        this.playing.get(cue.id)?.rearm(ms + END_GRACE_MS);
      },
      () => {},
    );
  }

  // ---- StageNotifier ------------------------------------------------------

  alert(event: LiveEvent, extra: { debut?: boolean } = {}): void {
    if (!("viewer" in event)) return;
    const name = event.viewer.nickname || event.viewer.handle;
    if (event.kind === "gift") {
      this.broadcast({ t: "alert", kind: "gift", name, giftName: event.giftName, count: event.count, diamonds: event.diamonds, ...(extra.debut ? { debut: true } : {}) });
    } else if (event.kind === "follow" || event.kind === "share") {
      this.broadcast({ t: "alert", kind: event.kind, name });
    }
  }

  /** A minigame's scene, or null to return to the normal stage. */
  game(scene: GameScene | null): void {
    this.lastGame = scene;
    this.broadcast({ t: "game", scene });
  }

  fx(fx: Effect, intensity?: number): void {
    this.broadcast({ t: "fx", fx, ...(intensity !== undefined ? { intensity } : {}) });
  }

  /** Who to tell what the stages on air hear of the DJ's track. */
  setDjListener(listener: DjListener | null): void {
    this.djListener = listener;
  }

  private hearDj(): void {
    const id = this.lastDj?.track.id;
    if (!id) return;
    const heard = [...this.peers.values()].flatMap((p) => (p.role !== "preview" && p.dj?.id === id ? [p.dj.sound] : []));
    const best = SOUND_ORDER.find((sound) => heard.includes(sound));
    if (best) this.djListener?.(id, best);
  }

  /** The DJ's track (ADR-0055), started at `startedAt` (server clock), or null to fade it out. */
  dj(track: DjTrack | null, startedAt = this.now(), next?: DjTrack): void {
    this.lastDj = track ? { track, startedAt, next } : null;
    this.broadcast(track ? this.djMessage(track, Math.max(0, this.now() - startedAt), next) : { t: "dj", track: null });
  }

  /** How loud the music is (ADR-0071): from the next track on, and on the one playing now. */
  setDjVolume(volume: number): void {
    if (volume === this.djVolume) return;
    this.djVolume = volume;
    const on = this.lastDj;
    if (on) this.broadcast(this.djMessage(on.track, Math.max(0, this.now() - on.startedAt), on.next));
  }

  sfx(sound: Sound): void {
    this.broadcast({ t: "sfx", sound });
  }

  vote(vote: VoteView | null): void {
    this.lastVote = vote;
    this.broadcast({ t: "vote", vote });
  }

  hook(text: string | null, by?: string): void {
    this.lastHook = text === null ? null : { text, ...(by ? { by } : {}) };
    this.broadcast({ t: "hook", text, ...(text !== null && by ? { by } : {}) });
  }

  fanLevel(name: string, level: number): void {
    this.broadcast({ t: "alert", kind: "level", name, level });
  }

  crown(name: string): void {
    this.broadcast({ t: "alert", kind: "crown", name });
  }

  perk(name: string, perk: string): void {
    this.broadcast({ t: "alert", kind: "perk", name, perk });
  }

  back(name: string, big: boolean): void {
    this.broadcast({ t: "alert", kind: "back", name, ...(big ? { big } : {}) });
  }

  powers(powers: GiftPowers | null): void {
    this.lastPowers = powers ? { powers, at: this.now() } : null;
    this.broadcast({ t: "powers", powers });
  }

  sum(sum: GiftSumView | null): void {
    this.lastSum = sum && { sum, at: this.now() };
    this.broadcast({ t: "sum", sum });
  }

  /** What's left of what gifts are doing, for a stage that just connected. */
  private replayedPowers(): GiftPowers | null {
    if (!this.lastPowers) return null;
    const elapsed = this.now() - this.lastPowers.at;
    const { legends, ...held } = this.lastPowers.powers;
    const left = Object.entries(held).flatMap(([key, value]) => (value && value.leftMs > elapsed ? [[key, { ...value, leftMs: value.leftMs - elapsed }]] : []));
    return left.length || legends.length ? ({ ...Object.fromEntries(left), legends } as GiftPowers) : null;
  }

  raffleWinner(name: string): void {
    this.broadcast({ t: "alert", kind: "raffle", name });
  }

  perks(card: PerksCard | null): void {
    this.lastPerks = card;
    this.broadcast({ t: "perks", card });
  }

  ticker(ticker: Ticker | null): void {
    this.lastTicker = ticker;
    this.broadcast({ t: "ticker", ticker });
  }

  arcade(state: ArcadeState | null, sounds: boolean): void {
    this.lastArcade = state ? { state, sounds } : null;
    this.broadcast({ t: "arcade", state, ...(state ? { sounds } : {}) });
  }

  arcadeLikes(race: LikeRaceView | null): void {
    this.lastRace = race;
    this.broadcast({ t: "arcade_likes", race });
  }

  boss(boss: KingView | null): void {
    this.lastBoss = boss && { boss, at: this.now() };
    this.broadcast({ t: "boss", boss });
  }

  challenge(challenge: Challenge | null): void {
    this.lastChallenge = challenge ? { challenge, at: this.now() } : null;
    this.broadcast({ t: "challenge", challenge });
  }

  support(card: SupportCard | null): void {
    this.lastSupport = card;
    this.broadcast({ t: "support", card });
  }

  boost(boost: BoostKind, by: string): void {
    this.broadcast({ t: "boost", boost, by });
  }

  schedule(items: UpNextItem[]): void {
    this.lastSchedule = { items, at: this.now() };
    this.broadcast({ t: "schedule", items });
  }

  leaders(board: LeaderBoard, rows: LeaderRow[], windowMin: number): void {
    this.lastLeaders.set(board, { rows, windowMin });
    this.broadcast({ t: "leaders", board, windowMin, rows });
  }

  segment(segment: Segment): void {
    this.lastSegment = segment;
    this.broadcast({ t: "segment", title: segment.title });
  }

  /** Coalesced: a like storm becomes at most a few stats messages a second. */
  stats(stats: { viewers: number; likes: number }): void {
    this.lastStats = stats;
    if (this.statsTimer) return;
    const send = () => {
      this.statsTimer = undefined;
      this.statsSentAt = this.now();
      if (this.lastStats) this.broadcast({ t: "stats", ...this.lastStats });
    };
    const wait = this.statsSentAt + STATS_INTERVAL_MS - this.now();
    if (wait <= 0) send();
    else this.statsTimer = setTimeout(send, wait);
  }

  room(room: RoomView | null): void {
    this.lastRoom = room ? { room, at: this.now() } : null;
    this.broadcast({ t: "room", room });
  }

  toss(event: RoomEvent, word: number, n: number, by?: string): void {
    this.broadcast({ t: "throw", event, word, n, ...(by ? { by } : {}) });
  }

  /**
   * Coalesced like stats, so a like storm moves the bars a few times a
   * second. A goal reached, shown or hidden goes out at once: the stage
   * celebrates it in step with the confetti.
   */
  goals(goals: GoalView[]): void {
    this.lastGoals = goals;
    const sent = this.sentGoals;
    const same = goals.length === sent.length && goals.every((goal, i) => goal.value === sent[i]?.value && goal.target === sent[i]?.target && goal.level === sent[i]?.level);
    if (same) return;
    const urgent = goals.length !== sent.length || goals.some((goal, i) => goal.level !== sent[i]?.level || goal.target !== sent[i]?.target);
    const send = () => {
      clearTimeout(this.goalsTimer);
      this.goalsTimer = undefined;
      this.goalsSentAt = this.now();
      this.sentGoals = this.lastGoals;
      this.broadcast({ t: "goals", goals: this.lastGoals });
    };
    if (urgent) return send();
    if (this.goalsTimer) return;
    const wait = this.goalsSentAt + STATS_INTERVAL_MS - this.now();
    if (wait <= 0) send();
    else this.goalsTimer = setTimeout(send, wait);
  }

  // ---- internals ----------------------------------------------------------

  /** The challenge as a stage connecting now should see it: its clock moved on, and nothing that ended a while ago. */
  private djMessage(track: DjTrack, offsetMs: number, next: DjTrack | undefined): StageServerPayload {
    const stageTrack: DjStageTrack = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      credit: djCredit(track),
      url: this.djUrl(track),
      seconds: track.seconds,
    };
    return { t: "dj", track: stageTrack, offsetMs: Math.round(offsetMs), ...(next ? { next: this.djUrl(next) } : {}), volume: this.djVolume };
  }

  private djUrl(track: DjTrack): string {
    return `/api/stage/${this.options.stageKey}/dj/${track.id}`;
  }

  private replayedChallenge(): Challenge | null {
    const last = this.lastChallenge;
    if (!last) return null;
    const elapsed = this.now() - last.at;
    const { challenge } = last;
    if (challenge.result !== null) return elapsed < CHALLENGE_REPLAY_MS ? challenge : null;
    // Still running as far as the server knows (the director sends the result when it's over).
    return { ...challenge, remainingMs: Math.max(0, challenge.remainingMs - elapsed) };
  }

  private broadcast(payload: StageServerPayload): void {
    const data = JSON.stringify({ v: PROTOCOL_VERSION, ...payload });
    const droppable = payload.t === "stats";
    for (const { peer } of this.peers.values()) {
      if (droppable && peer.bufferedAmount() > BACKPRESSURE_BYTES) continue;
      peer.send(data);
    }
  }

  private sendTo(peer: Peer, payload: StageServerPayload): void {
    peer.send(JSON.stringify({ v: PROTOCOL_VERSION, ...payload }));
  }
}
