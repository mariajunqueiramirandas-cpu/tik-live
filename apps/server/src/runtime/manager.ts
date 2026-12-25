import {
  evaluateStreamSchedule,
  festiveAt,
  isUnlimited,
  runOfShow,
  showMode,
  type ChannelRuntimeSummary,
  type RuntimeSnapshot,
  type RuntimeStatus,
  type StageRole,
  type StudioCommand,
} from "@tik-live/shared";
import type { Entitlements, EntitlementCheck } from "../billing/entitlements";
import type { LiveStudioSupervisor } from "../broadcast/live-studio";
import type { BroadcastSupervisor } from "../broadcast/supervisor";
import type { Secrets } from "../crypto/secrets";
import {
  getChannelById,
  listAllChannels,
  listDesiredRunning,
  setDesiredStateInternal,
  type ChannelRow,
} from "../repos/channels";
import type { AudioStore } from "./audio-store";
import { ChannelRuntime, type ChannelRuntimeOptions, type CommandResult, type RuntimeContext } from "./channel-runtime";
import type { Peer } from "./peer";
import { StageHub } from "./stage-hub";
import { StudioFeed } from "./studio-feed";

interface Slot {
  channelId: string;
  ownerId: string;
  stage: StageHub;
  studio: StudioFeed;
  runtime: ChannelRuntime | null;
  /** Last known channel row, for snapshots while stopped. */
  channel: ChannelRow;
  failure: { count: number; timer: ReturnType<typeof setTimeout> | null; message: string } | null;
}

interface ChannelScheduleState {
  lastWindowKey: string | null;
  manualStopWindowKey: string | null;
  startedBySchedule: boolean;
  /** The schedule as it was when the owner stopped inside a window; editing it lifts the stop. */
  manualStopSchedule?: string;
  /** The window whose scheduled start already failed and was reported, so the owner hears it once. */
  failedWindowKey?: string | null;
}

export interface RuntimeManagerOptions {
  ctx: RuntimeContext;
  secrets: Secrets;
  entitlements: Entitlements;
  audio: AudioStore;
  /** Cloud broadcast (ADR-0014); absent when the server has it turned off. */
  broadcasts?: BroadcastSupervisor;
  /** Local TikTok LIVE Studio desktop starter; starts and stops the app stream with the host. */
  liveStudio?: LiveStudioSupervisor;
  runtimeOverrides?: Pick<ChannelRuntimeOptions, "makeSource" | "makeHost" | "makeTts">;
}

const BOOT_BATCH = 5;
const PATCH_MS = 250;
const MINUTE_MS = 60_000;
/** How often stages that went silent are looked for. */
const SWEEP_MS = 5_000;

/**
 * Runs every live channel inside this process and keeps actual state equal
 * to desired state (ADR-0007): resumes running channels on boot, restarts
 * failed ones with backoff, enforces plan limits, and drains on shutdown
 * without changing what should be running.
 */
export class RuntimeManager {
  private readonly slots = new Map<string, Slot>();
  private readonly scheduleState = new Map<string, ChannelScheduleState>();
  private accepting = true;
  private readonly patchTimer: ReturnType<typeof setInterval>;
  private readonly minuteTimer: ReturnType<typeof setInterval>;
  private readonly sweepTimer: ReturnType<typeof setInterval>;

  constructor(private readonly options: RuntimeManagerOptions) {
    this.patchTimer = setInterval(() => this.publishPatches(), PATCH_MS);
    this.minuteTimer = setInterval(() => void this.tickMinute(), MINUTE_MS);
    this.sweepTimer = setInterval(() => {
      for (const slot of this.slots.values()) {
        slot.stage.sweep();
        // The day can come, or end, in the middle of a stream.
        this.dressUp(slot);
      }
    }, SWEEP_MS);
  }

  private get log() {
    return this.options.ctx.log;
  }

  private nowDate(): Date {
    return new Date(this.options.ctx.now ? this.options.ctx.now() : Date.now());
  }

  /** Starts every channel whose desired state is "running", a few at a time, and reconciles scheduled hours. */
  async boot(): Promise<number> {
    const rows = await listDesiredRunning(this.options.ctx.db);
    for (let i = 0; i < rows.length; i += BOOT_BATCH) {
      await Promise.allSettled(rows.slice(i, i + BOOT_BATCH).map((row) => this.startRow(row, false)));
    }
    if (rows.length) this.log.info(`resumed ${rows.length} running channel${rows.length === 1 ? "" : "s"}`);
    await this.checkSchedules().catch(() => undefined);
    return rows.length;
  }

  runningCountFor(ownerId: string): number {
    let n = 0;
    for (const slot of this.slots.values()) {
      if (slot.ownerId === ownerId && slot.runtime && isActive(slot.runtime.getStatus().status)) n += 1;
    }
    return n;
  }

  /** Starts a channel on the owner's request, checking plan limits first. */
  async start(channel: ChannelRow): Promise<EntitlementCheck> {
    if (!this.accepting) return { ok: false, code: "shutting_down", message: "O servidor está reiniciando. Tente de novo em alguns segundos." };
    const slot = this.slots.get(channel.id);
    if (slot?.runtime && isActive(slot.runtime.getStatus().status)) return { ok: true };
    const check = await this.options.entitlements.canStart(channel.ownerId, this.runningCountFor(channel.ownerId));
    if (!check.ok) return check;
    await setDesiredStateInternal(this.options.ctx.db, channel.id, "running");
    await this.startRow({ ...channel, desiredState: "running" }, true);
    return { ok: true };
  }

  async stop(channelId: string, reason = "stopped by owner"): Promise<void> {
    await setDesiredStateInternal(this.options.ctx.db, channelId, "stopped");
    const slot = this.slots.get(channelId);
    if (reason === "stopped by owner") {
      const ch = slot?.channel ?? (await getChannelById(this.options.ctx.db, channelId).catch(() => undefined));
      if (ch?.broadcast.schedule?.enabled) {
        const evalResult = evaluateStreamSchedule(ch.broadcast.schedule, this.nowDate(), ch.persona.timezone);
        if (evalResult.inWindow && evalResult.windowKey) {
          const prev = this.scheduleState.get(channelId) ?? {
            lastWindowKey: evalResult.windowKey,
            manualStopWindowKey: null,
            startedBySchedule: false,
          };
          prev.manualStopWindowKey = evalResult.windowKey;
          prev.manualStopSchedule = JSON.stringify(ch.broadcast.schedule);
          prev.startedBySchedule = false;
          this.scheduleState.set(channelId, prev);
        }
      }
    }
    if (!slot) return;
    if (slot.failure?.timer) clearTimeout(slot.failure.timer);
    slot.failure = null;
    if (slot.runtime) {
      await slot.runtime.stop(reason);
      slot.runtime = null;
    }
    await this.options.broadcasts?.stop(channelId);
    // Ending the PC's live can wait on the agent for a while; it's retried until the agent confirms, so don't hold the owner up.
    void this.options.liveStudio?.stop(channelId).catch(() => undefined);
    slot.channel = { ...slot.channel, desiredState: "stopped" };
    this.prune(slot);
  }

  /** The owner edited the channel: update stages, running show, and scheduled stream hours. */
  async apply(channel: ChannelRow): Promise<void> {
    const slot = this.slots.get(channel.id);
    // A manual stop holds for the rest of the window; only changing the schedule itself lets it start again.
    const prevSchedule = this.scheduleState.get(channel.id);
    if (prevSchedule?.manualStopWindowKey && prevSchedule.manualStopSchedule !== JSON.stringify(channel.broadcast.schedule ?? null)) {
      prevSchedule.manualStopWindowKey = null;
    }
    if (slot) {
      slot.channel = channel;
      slot.stage.setLook(channel.persona.name, channel.persona.look);
      this.dressUp(slot);
      const runtime = slot.runtime;
      if (runtime && isActive(runtime.getStatus().status)) {
        if (runtime.needsRestartFor(channel)) {
          await runtime.stop("restarting with new settings");
          slot.runtime = null;
          await this.startRow(channel, false);
        } else {
          runtime.reconfigure(channel, await this.options.entitlements.planFor(channel.ownerId));
          await this.syncBroadcast(slot);
        }
      }
    }
    await this.reconcileChannelSchedule(channel);
  }

  async rotateStageKey(channel: ChannelRow, stageKey: string): Promise<void> {
    this.options.liveStudio?.closeStageLinkBridge(channel.id, 4001, "stage key rotated");
    const slot = this.slots.get(channel.id);
    if (!slot) return;
    slot.channel = channel;
    slot.stage.setStageKey(stageKey);
    // Connected stages used the old key; disconnect them so only the new URL works.
    slot.stage.closeAll(4001, "stage key rotated");
    // The cloud broadcast renders the stage link too: restart it on the new one.
    await this.syncBroadcast(slot);
  }

  async remove(channelId: string): Promise<void> {
    this.scheduleState.delete(channelId);
    // End the PC's live while its agent is still connected: once the channel is gone, it can't come back to do it.
    await this.options.liveStudio?.stop(channelId);
    this.options.liveStudio?.closeBridge(channelId, 4004, "channel deleted");
    const slot = this.slots.get(channelId);
    if (!slot) return;
    if (slot.failure?.timer) clearTimeout(slot.failure.timer);
    await slot.runtime?.stop("channel deleted");
    await this.options.broadcasts?.stop(channelId);
    slot.stage.closeAll(4004, "channel deleted");
    this.slots.delete(channelId);
  }

  command(channelId: string, command: StudioCommand): CommandResult {
    // OBS stays connected while the host is stopped, so this one works off the air too.
    if (command.kind === "reload_stage") {
      const reloaded = this.slots.get(channelId)?.stage.reloadProgram() ?? 0;
      return reloaded > 0 ? { ok: true } : { ok: false, error: "Nenhum palco aberto no OBS agora. Abra o link do palco no OBS primeiro." };
    }
    const runtime = this.slots.get(channelId)?.runtime;
    if (!runtime) return { ok: false, error: "Coloque o apresentador no ar primeiro." };
    return runtime.command(command);
  }

  summary(channel: ChannelRow): ChannelRuntimeSummary {
    const slot = this.slots.get(channel.id);
    const runtime = slot?.runtime;
    if (runtime) {
      const { status, detail, since } = runtime.getStatus();
      return { status, detail, viewers: runtime.viewers(), since: since ? new Date(since).toISOString() : null };
    }
    if (slot?.failure) return { status: "failed", detail: slot.failure.message, viewers: 0, since: null };
    if (channel.desiredState === "running") return { status: "starting", detail: "Iniciando", viewers: 0, since: null };
    return { status: "stopped", detail: "", viewers: 0, since: null };
  }

  snapshot(channel: ChannelRow): RuntimeSnapshot {
    const slot = this.slots.get(channel.id);
    if (slot?.runtime) {
      const snapshot = slot.runtime.snapshot();
      const broadcast = this.options.broadcasts?.current(channel.id);
      if (broadcast) {
        snapshot.health.broadcast = { state: broadcast.state, detail: broadcast.detail, bitrateKbps: broadcast.stats?.bitrateKbps ?? null };
      }
      const liveStudio = this.options.liveStudio?.current(channel.id);
      if (liveStudio) {
        snapshot.health.liveStudio = {
          state: liveStudio.state,
          detail: liveStudio.detail,
          bridgeConnected: liveStudio.bridgeConnected,
          ...(liveStudio.probe ? { probe: liveStudio.probe } : {}),
        };
      } else if (this.options.liveStudio?.isBridgeConnected(channel.id)) {
        const probe = this.options.liveStudio.latestProbe(channel.id);
        snapshot.health.liveStudio = {
          state: "stopped",
          detail: "Agente conectado no seu PC",
          bridgeConnected: true,
          ...(probe ? { probe } : {}),
        };
      }
      return snapshot;
    }
    const summary = this.summary(channel);
    const snap = stoppedSnapshot(channel, slot?.stage.counts() ?? { program: 0, preview: 0, broadcast: 0 }, summary.status, summary.detail);
    if (this.options.liveStudio?.isBridgeConnected(channel.id)) {
      const probe = this.options.liveStudio.latestProbe(channel.id);
      snap.health.liveStudio = {
        state: "stopped",
        detail: "Agente conectado no seu PC",
        bridgeConnected: true,
        ...(probe ? { probe } : {}),
      };
    }
    return snap;
  }

  // ---- realtime attachments -------------------------------------------------

  async attachStage(channel: ChannelRow, peer: Peer, role: StageRole): Promise<StageHub> {
    const slot = await this.slotFor(channel);
    slot.stage.attach(peer, role);
    return slot.stage;
  }

  detachStage(channelId: string, peerId: string): void {
    const slot = this.slots.get(channelId);
    if (!slot) return;
    slot.stage.detach(peerId);
    this.prune(slot);
  }

  async attachStudio(channel: ChannelRow, peer: Peer): Promise<void> {
    const slot = await this.slotFor(channel);
    slot.channel = channel;
    slot.studio.attach(peer, this.snapshot(channel));
  }

  detachStudio(channelId: string, peerId: string): void {
    const slot = this.slots.get(channelId);
    if (!slot) return;
    slot.studio.detach(peerId);
    this.prune(slot);
  }

  stageHub(channelId: string): StageHub | undefined {
    return this.slots.get(channelId)?.stage;
  }

  /** Evaluates scheduled stream hours across all channels and starts/stops them accordingly. */
  async checkSchedules(at: Date = this.nowDate()): Promise<void> {
    if (!this.accepting) return;
    const rows = await listAllChannels(this.options.ctx.db).catch(() => [] as ChannelRow[]);
    for (const row of rows) {
      if (row.broadcast.schedule?.enabled || this.scheduleState.has(row.id)) {
        await this.reconcileChannelSchedule(row, at);
      }
    }
  }

  private async reconcileChannelSchedule(channel: ChannelRow, at: Date = this.nowDate()): Promise<void> {
    if (!this.accepting) return;
    const schedule = channel.broadcast.schedule;
    if (!schedule || !schedule.enabled) {
      this.scheduleState.delete(channel.id);
      return;
    }

    const evalResult = evaluateStreamSchedule(schedule, at, channel.persona.timezone);
    const state = this.scheduleState.get(channel.id) ?? {
      lastWindowKey: null,
      manualStopWindowKey: null,
      startedBySchedule: false,
      failedWindowKey: null,
    };
    const slot = this.slots.get(channel.id);
    const running = Boolean(slot?.runtime && isActive(slot.runtime.getStatus().status));

    if (evalResult.inWindow && evalResult.windowKey) {
      state.lastWindowKey = evalResult.windowKey;
      this.scheduleState.set(channel.id, state);
      if (!running && state.manualStopWindowKey !== evalResult.windowKey) {
        const check: EntitlementCheck =
          channel.source === "tiktok" && !channel.tiktokUsername
            ? { ok: false, code: "tiktok_handle_required", message: "adicione o usuário do TikTok que este apresentador deve acompanhar." }
            : await this.start(channel);
        if (!check.ok && state.failedWindowKey !== evalResult.windowKey) {
          state.failedWindowKey = evalResult.windowKey;
          this.log.warn("scheduled start failed", { channelId: channel.id, code: check.code });
          this.slots.get(channel.id)?.studio.publish({
            t: "notice",
            level: "error",
            code: "schedule_start_failed",
            message: `O horário agendado (${schedule.startTime}–${schedule.endTime}) não conseguiu iniciar o apresentador: ${check.message}`,
            at: at.getTime(),
          });
        }
        if (check.ok) {
          state.startedBySchedule = true;
          this.scheduleState.set(channel.id, state);
          this.slots.get(channel.id)?.studio.publish({
            t: "notice",
            level: "info",
            code: "schedule_started",
            message: `Horário agendado iniciado (${schedule.startTime}–${schedule.endTime}). O apresentador entrou no ar automaticamente.`,
            at: at.getTime(),
          });
        }
      }
      return;
    }

    // Outside the scheduled window: if the window just ended, stop the channel.
    if (state.lastWindowKey !== null || state.startedBySchedule) {
      state.lastWindowKey = null;
      state.startedBySchedule = false;
      state.manualStopWindowKey = null;
      this.scheduleState.set(channel.id, state);
      if (running) {
        this.slots.get(channel.id)?.studio.publish({
          t: "notice",
          level: "info",
          code: "schedule_ended",
          message: `Horário agendado encerrado (${schedule.startTime}–${schedule.endTime}). A transmissão foi finalizada automaticamente.`,
          at: at.getTime(),
        });
        await this.stop(channel.id, "scheduled stream window ended");
      }
    }
  }

  /** Graceful shutdown: hold stages, stop runtimes, keep desired state for the next boot. */
  async shutdown(): Promise<void> {
    this.accepting = false;
    clearInterval(this.patchTimer);
    clearInterval(this.minuteTimer);
    clearInterval(this.sweepTimer);
    // Cloud broadcasts keep running through an app restart: the stage page
    // holds its last frame and reconnects, and the next boot resyncs.
    this.options.broadcasts?.close();
    this.options.liveStudio?.close();
    for (const slot of this.slots.values()) {
      slot.stage.hold();
      if (slot.failure?.timer) clearTimeout(slot.failure.timer);
    }
    await Promise.allSettled([...this.slots.values()].map((slot) => slot.runtime?.stop("server restarting")));
  }

  // ---- internals ------------------------------------------------------------

  private async slotFor(channel: ChannelRow): Promise<Slot> {
    let slot = this.slots.get(channel.id);
    if (slot) return slot;
    const stageKey = await this.options.secrets.decrypt("stage-key", channel.stageKeyCiphertext);
    // Re-check: another caller may have created the slot while we awaited.
    slot = this.slots.get(channel.id);
    if (slot) return slot;
    slot = {
      channelId: channel.id,
      ownerId: channel.ownerId,
      channel,
      runtime: null,
      failure: null,
      stage: new StageHub({
        channelId: channel.id,
        stageKey,
        name: channel.persona.name,
        look: channel.persona.look,
        audio: this.options.audio,
        log: this.log.child({ channelId: channel.id }),
        ...(this.options.ctx.now ? { now: this.options.ctx.now } : {}),
      }),
      studio: new StudioFeed(),
    };
    this.dressUp(slot);
    this.slots.set(channel.id, slot);
    return slot;
  }

  /** Puts the day's dress-up on the stage, or takes it off (ADR-0056). */
  private dressUp(slot: Slot): void {
    slot.stage.setFestive(festiveAt(slot.channel.persona, this.nowDate().getTime()));
  }

  private async startRow(channel: ChannelRow, _userInitiated: boolean): Promise<void> {
    const slot = await this.slotFor(channel);
    slot.channel = channel;
    if (slot.runtime && isActive(slot.runtime.getStatus().status)) return;
    if (slot.failure?.timer) clearTimeout(slot.failure.timer);
    const plan = await this.options.entitlements.planFor(channel.ownerId);
    const runtime = new ChannelRuntime({
      ctx: this.options.ctx,
      channel,
      plan,
      stage: slot.stage,
      studio: slot.studio,
      ...(this.options.liveStudio ? { liveStudio: this.options.liveStudio } : {}),
      onWarningTimeout: (reason) => this.stop(channel.id, reason),
      ...this.options.runtimeOverrides,
    });
    slot.runtime = runtime;
    try {
      await runtime.start();
      if (slot.failure) slot.failure = { ...slot.failure, timer: null };
      slot.failure = null;
      await this.syncBroadcast(slot);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.error(`channel ${channel.id} failed to start`, err);
      await runtime.stop("failed to start").catch(() => undefined);
      slot.runtime = null;
      this.scheduleRestart(slot, message);
    }
  }

  private scheduleRestart(slot: Slot, message: string): void {
    const count = (slot.failure?.count ?? 0) + 1;
    const delay = Math.min(5 * 60_000, 5_000 * 2 ** (count - 1));
    slot.studio.publish({
      t: "notice",
      level: "error",
      code: "start_failed",
      message: `O apresentador não conseguiu iniciar: ${message}. Tentando de novo em ${Math.round(delay / 1000)} s.`,
      at: Date.now(),
    });
    const timer = setTimeout(async () => {
      if (!this.accepting) return;
      const fresh = await getChannelById(this.options.ctx.db, slot.channelId).catch(() => undefined);
      if (!fresh || fresh.desiredState !== "running") {
        slot.failure = null;
        return;
      }
      await this.startRow(fresh, false);
    }, delay);
    (timer as { unref?: () => void }).unref?.();
    slot.failure = { count, timer, message };
  }

  private publishPatches(): void {
    for (const slot of this.slots.values()) {
      if (slot.studio.isEmpty()) continue;
      slot.studio.publishChanges(this.snapshot(slot.channel));
    }
  }

  private async tickMinute(): Promise<void> {
    await this.checkSchedules().catch(() => undefined);
    for (const slot of this.slots.values()) {
      const runtime = slot.runtime;
      if (!runtime || !isActive(runtime.getStatus().status)) continue;
      runtime.tickMinute();
      if (this.options.broadcasts?.isLive(slot.channelId)) runtime.meterBroadcast(60);
      // Picks up plan changes (a downgrade stops the cloud broadcast).
      await this.syncBroadcast(slot).catch(() => undefined);
      const plan = await this.options.entitlements.planFor(slot.ownerId).catch(() => null);
      if (!plan || isUnlimited(plan.limits.liveHoursPerMonth)) continue;
      const used = await this.options.entitlements.liveSecondsThisMonth(slot.ownerId).catch(() => 0);
      if (used + runtime.pendingLiveSeconds() >= plan.limits.liveHoursPerMonth * 3600) {
        slot.studio.publish({
          t: "notice",
          level: "error",
          code: "plan_hours_exhausted",
          message: `Você usou todas as ${plan.limits.liveHoursPerMonth} horas de live do plano ${plan.name} neste mês, então o apresentador parou. Mude de plano para continuar.`,
          at: Date.now(),
        });
        await this.stop(slot.channelId, "out of live hours");
      }
    }
  }

  private async syncBroadcast(slot: Slot): Promise<void> {
    const running = Boolean(slot.runtime && isActive(slot.runtime.getStatus().status));
    const broadcasts = this.options.broadcasts;
    if (broadcasts) {
      const plan = running ? await this.options.entitlements.planFor(slot.ownerId) : null;
      await broadcasts.sync(slot.channel, slot.stage.stageKey, running && Boolean(plan?.limits.cloudBroadcast));
    }
    const liveStudio = this.options.liveStudio;
    if (liveStudio) {
      await liveStudio.sync(slot.channel, running);
    }
  }

  /** Drops slots nobody uses so memory doesn't grow with every channel ever viewed. */
  private prune(slot: Slot): void {
    if (!slot.runtime && !slot.failure && slot.stage.isEmpty() && slot.studio.isEmpty()) this.slots.delete(slot.channelId);
  }
}

function isActive(status: RuntimeStatus): boolean {
  return status === "starting" || status === "standby" || status === "live";
}

export function stoppedSnapshot(
  channel: ChannelRow,
  stages: { program: number; preview: number; broadcast: number },
  status: RuntimeStatus,
  detail: string,
): RuntimeSnapshot {
  // Stopped, an automatic run of show (ADR-0035) previews a plan; the live one draws its own.
  const segments = runOfShow(channel.persona, 0, 0);
  const segment = segments[0]!;
  return {
    status,
    detail,
    paused: false,
    standby: false,
    thinking: false,
    reactOnly: false,
    segment: { id: segment.id, title: segment.title, endsInSec: segment.minutes * 60 },
    segments: segments.map((s) => ({ id: s.id, title: s.title, ...(s.game ? { game: s.game.kind } : {}) })),
    game: null,
    arcade: null,
    showMode: showMode(channel.persona),
    robotInSec: null,
    upNext: [],
    leaders: { likes: [], gifts: [] },
    ranking: { rows: [], games: 0, revealing: false },
    goals: [],
    roomEvent: null,
    vote: null,
    dj: null,
    stats: { viewers: 0, likes: 0, diamonds: 0, follows: 0, messages: 0, uptimeSec: 0 },
    nowSaying: null,
    queue: [],
    filtered: {},
    health: {
      source: { name: channel.source, connected: false, detail: "" },
      stages,
      engine: null,
      brain: { host: "", moderator: null, tts: channel.voice.provider, context: null },
      latency: null,
      budget: { usedPct: 0, limitTokensPerHour: null },
    },
    session: null,
  };
}
