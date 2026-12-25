import { describe, expect, it } from "bun:test";
import {
  INPUT_SIZE,
  PresenceSimulator,
  writeKeyInput,
  writeMouseMoveInput,
  type InputInjector,
  type PresenceTimer,
  type TextTarget,
} from "../src/simulated-input";

interface MoveCall {
  kind: "move";
  dx: number;
  dy: number;
}

interface KeyCall {
  kind: "down" | "up";
  vk: number;
  scanCode: number | undefined;
  delayMs: number;
}

type InjectionCall = MoveCall | KeyCall;

function viewOf(buffer: Uint8Array): DataView {
  return new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function fakeInjector(accepted: boolean, delayOf: () => number = () => -1): {
  injector: InputInjector;
  calls: InjectionCall[];
  closed: () => boolean;
} {
  const calls: InjectionCall[] = [];
  let isClosed = false;
  return {
    calls,
    closed: () => isClosed,
    injector: {
      mouseMove(dx: number, dy: number): boolean {
        calls.push({ kind: "move", dx, dy });
        return accepted;
      },
      keyDown(vk: number, scanCode?: number): boolean {
        calls.push({ kind: "down", vk, scanCode, delayMs: delayOf() });
        return accepted;
      },
      keyUp(vk: number, scanCode?: number): boolean {
        calls.push({ kind: "up", vk, scanCode, delayMs: delayOf() });
        return accepted;
      },
      close(): void {
        isClosed = true;
      },
    },
  };
}

interface ScheduledTick {
  id: number;
  callback: () => void;
  delayMs: number;
  cancelled: boolean;
  ran: boolean;
}

function manualScheduler(): {
  schedule: (callback: () => void, delayMs: number) => PresenceTimer;
  cancel: (timer: PresenceTimer) => void;
  pending: () => ScheduledTick[];
  all: () => ScheduledTick[];
  drain: (limit?: number) => number;
  drainUntil: (predicate: () => boolean, limit?: number) => boolean;
} {
  const ticks: ScheduledTick[] = [];
  let nextId = 1;
  let current = -1;
  const schedule = (callback: () => void, delayMs: number): PresenceTimer => {
    const id = nextId++;
    ticks.push({ id, callback, delayMs, cancelled: false, ran: false });
    return id as unknown as PresenceTimer;
  };
  const cancel = (timer: PresenceTimer): void => {
    const id = timer as unknown as number;
    const tick = ticks.find((entry) => entry.id === id);
    if (tick) tick.cancelled = true;
  };
  const take = (): ScheduledTick | undefined => ticks.find((entry) => !entry.cancelled && !entry.ran);
  const run = (tick: ScheduledTick): void => {
    tick.ran = true;
    current = tick.delayMs;
    try {
      tick.callback();
    } finally {
      current = -1;
    }
  };
  const drain = (limit = 64): number => {
    let ran = 0;
    while (ran < limit) {
      const tick = take();
      if (!tick) break;
      run(tick);
      ran++;
    }
    return ran;
  };
  const drainUntil = (predicate: () => boolean, limit = 64): boolean => {
    for (let step = 0; step < limit; step++) {
      if (predicate()) return true;
      const tick = take();
      if (!tick) return false;
      run(tick);
    }
    return predicate();
  };
  return {
    schedule,
    cancel,
    pending: () => ticks.filter((tick) => !tick.cancelled && !tick.ran),
    all: () => [...ticks],
    drain,
    drainUntil,
  };
}

function fakeTextTarget(options: {
  focused?: boolean;
  refocus?: boolean;
  accepted?: boolean;
} = {}): {
  target: TextTarget;
  typed: { char: string; holdMs: number }[];
  closed: () => boolean;
  focusCalls: () => number;
} {
  const typed: { char: string; holdMs: number }[] = [];
  let focused = options.focused ?? true;
  let closed = false;
  let focusCalls = 0;
  return {
    typed,
    closed: () => closed,
    focusCalls: () => focusCalls,
    target: {
      isFocused: () => focused,
      focus: () => {
        focusCalls++;
        focused = options.refocus ?? true;
        return focused;
      },
      typeChar(char: string, holdMs: number): boolean {
        typed.push({ char, holdMs });
        return options.accepted ?? true;
      },
      close: () => {
        closed = true;
      },
    },
  };
}

function isMove(call: InjectionCall): call is MoveCall {
  return call.kind === "move";
}

/** Deterministic generator so fuzzed schedules stay reproducible. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe("writeMouseMoveInput", () => {
  it("writes a relative mouse move with the documented offsets", () => {
    const buffer = new Uint8Array(INPUT_SIZE).fill(0xff);
    writeMouseMoveInput(buffer, -2, 3);
    const view = viewOf(buffer);

    expect(buffer).toHaveLength(40);
    expect(view.getUint32(0, true)).toBe(0);
    expect(view.getInt32(8, true)).toBe(-2);
    expect(view.getInt32(12, true)).toBe(3);
    expect(view.getUint32(16, true)).toBe(0);
    expect(view.getUint32(20, true)).toBe(0x0001);
    expect(view.getUint32(24, true)).toBe(0);
    expect(view.getBigUint64(32, true)).toBe(0n);

    const reserved = [4, 5, 6, 7, 28, 29, 30, 31, 36, 37, 38, 39];
    expect(reserved.map((offset) => buffer[offset])).toEqual(reserved.map(() => 0));
  });
});

describe("writeKeyInput", () => {
  it("writes a scan-code key down and a key up record", () => {
    const buffer = new Uint8Array(INPUT_SIZE).fill(0xff);
    const view = viewOf(buffer);

    writeKeyInput(buffer, 0x41, false, 0x1e);
    expect(view.getUint32(0, true)).toBe(1);
    expect(view.getUint16(8, true)).toBe(0x41);
    expect(view.getUint16(10, true)).toBe(0x1e);
    expect(view.getUint32(12, true)).toBe(0);
    expect(view.getUint32(16, true)).toBe(0);
    expect(view.getBigUint64(24, true)).toBe(0n);

    writeKeyInput(buffer, 0x41, true, 0x1e);
    expect(view.getUint32(12, true)).toBe(0x0002);
    expect(view.getUint16(8, true)).toBe(0x41);
    expect(view.getUint16(10, true)).toBe(0x1e);
  });
});

describe("PresenceSimulator", () => {
  it("starts with one move, then wanders within the travel budget without mirroring", () => {
    const scheduler = manualScheduler();
    const fake = fakeInjector(true);
    const simulator = new PresenceSimulator({
      injector: fake.injector,
      textTarget: null,
      random: lcg(7),
      schedule: scheduler.schedule,
      cancel: scheduler.cancel,
    });

    expect(simulator.running).toBe(false);
    expect(simulator.start().ok).toBe(true);
    expect(simulator.running).toBe(true);
    expect(fake.calls.filter(isMove).length).toBeGreaterThanOrEqual(1);

    scheduler.drain(24);
    const moves = fake.calls.filter(isMove);
    expect(moves.length).toBeGreaterThanOrEqual(2);
    for (const move of moves) expect(Math.abs(move.dx) + Math.abs(move.dy)).toBeGreaterThan(0);

    const sumX = moves.reduce((total, move) => total + move.dx, 0);
    const sumY = moves.reduce((total, move) => total + move.dy, 0);
    expect(Math.abs(sumX)).toBeLessThanOrEqual(320);
    expect(Math.abs(sumY)).toBeLessThanOrEqual(320);

    const mirroredPairs = moves.filter((move, index) => {
      if (index === 0) return false;
      const previous = moves[index - 1]!;
      return move.dx === -previous.dx && move.dy === -previous.dy;
    });
    expect(mirroredPairs.length).toBeLessThan(moves.length - 1);

    const delays = scheduler.all().map((tick) => tick.delayMs);
    expect(delays.some((delay) => delay >= 8 && delay <= 40)).toBe(true);
    expect(delays.some((delay) => delay >= 1_200 && delay <= 45_000)).toBe(true);

    simulator.stop();
  });

  it("types a word into the verified text target and counts characters", () => {
    const scheduler = manualScheduler();
    const fake = fakeInjector(true);
    const text = fakeTextTarget();
    const simulator = new PresenceSimulator({
      injector: fake.injector,
      textTarget: text.target,
      random: lcg(5),
      schedule: scheduler.schedule,
      cancel: scheduler.cancel,
    });

    simulator.start();
    expect(text.typed).toHaveLength(0);
    scheduler.drainUntil(() => text.typed.length >= 2, 120);
    expect(text.typed.length).toBeGreaterThanOrEqual(2);
    for (const entry of text.typed) {
      expect(entry.char).toMatch(/^[a-z ]$/);
      expect(entry.holdMs).toBeGreaterThanOrEqual(35);
      expect(entry.holdMs).toBeLessThanOrEqual(110);
    }
    expect(text.focusCalls()).toBe(0);
    expect(simulator.stats.keyTaps).toBe(text.typed.length);
    expect(simulator.stats.failures).toBe(0);
    simulator.stop();
  });

  it("does not type when the target cannot hold the foreground", () => {
    const scheduler = manualScheduler();
    const fake = fakeInjector(true);
    const text = fakeTextTarget({ focused: false, refocus: false });
    const simulator = new PresenceSimulator({
      injector: fake.injector,
      textTarget: text.target,
      random: lcg(5),
      schedule: scheduler.schedule,
      cancel: scheduler.cancel,
    });

    simulator.start();
    scheduler.drain(60);
    expect(text.focusCalls()).toBeGreaterThanOrEqual(1);
    expect(text.typed).toHaveLength(0);
    expect(simulator.stats.keyTaps).toBe(0);
    expect(simulator.stats.failures).toBe(0);
    expect(simulator.stats.mouseMoves).toBeGreaterThan(0);
    simulator.stop();
  });

  it("closes the text target on stop and ignores stale callbacks", () => {
    const scheduler = manualScheduler();
    const fake = fakeInjector(true);
    const text = fakeTextTarget();
    const simulator = new PresenceSimulator({
      injector: fake.injector,
      textTarget: text.target,
      random: lcg(5),
      schedule: scheduler.schedule,
      cancel: scheduler.cancel,
    });

    simulator.start();
    scheduler.drainUntil(() => text.typed.length >= 1, 120);
    expect(text.typed.length).toBeGreaterThanOrEqual(1);

    const stale = scheduler.pending()[0];
    const callsBefore = fake.calls.length;
    const typedBefore = text.typed.length;
    expect(simulator.stop()).toBe(true);
    expect(simulator.running).toBe(false);
    expect(text.closed()).toBe(true);
    expect(scheduler.pending()).toHaveLength(0);
    expect(simulator.stop()).toBe(false);

    stale?.callback();
    expect(fake.calls.length).toBe(callsBefore);
    expect(text.typed.length).toBe(typedBefore);
  });

  it("is idempotent while running", () => {
    const scheduler = manualScheduler();
    const fake = fakeInjector(true);
    const simulator = new PresenceSimulator({
      injector: fake.injector,
      textTarget: null,
      random: lcg(3),
      schedule: scheduler.schedule,
      cancel: scheduler.cancel,
    });

    simulator.start();
    const callsAfterFirst = fake.calls.length;
    const scheduledAfterFirst = scheduler.all().length;
    simulator.start();
    expect(fake.calls.length).toBe(callsAfterFirst);
    expect(scheduler.all().length).toBe(scheduledAfterFirst);
    simulator.stop();
  });

  it("counts rejected sends as failures and keeps the stats snapshot a copy", () => {
    const scheduler = manualScheduler();
    const fake = fakeInjector(false);
    const simulator = new PresenceSimulator({
      injector: fake.injector,
      textTarget: null,
      random: lcg(3),
      schedule: scheduler.schedule,
      cancel: scheduler.cancel,
    });

    simulator.start();
    scheduler.drain(12);
    const stats = simulator.stats;
    expect(stats.mouseMoves).toBe(0);
    expect(stats.keyTaps).toBe(0);
    expect(stats.failures).toBeGreaterThanOrEqual(2);
    stats.mouseMoves = 999;
    expect(simulator.stats.mouseMoves).toBe(0);
    simulator.stop();
  });
});
