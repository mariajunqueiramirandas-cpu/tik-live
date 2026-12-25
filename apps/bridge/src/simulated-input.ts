import { dlopen, FFIType, JSCallback, ptr, type Library } from "bun:ffi";
import type { Subprocess } from "bun";
import { unlinkSync } from "node:fs";
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** sizeof(INPUT) on x64 Windows: 8-byte header plus a 32-byte union member. */
export const INPUT_SIZE = 40;

export interface InputInjector {
  mouseMove(dx: number, dy: number): boolean;
  keyDown(vk: number, scanCode?: number): boolean;
  keyUp(vk: number, scanCode?: number): boolean;
  close(): void;
}

const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;
const MOUSEEVENTF_MOVE = 0x0001;
const KEYEVENTF_KEYUP = 0x0002;

/** Fills `buffer` with one MOUSEINPUT record carrying a relative move. */
export function writeMouseMoveInput(buffer: Uint8Array, dx: number, dy: number): void {
  buffer.fill(0);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  view.setUint32(0, INPUT_MOUSE, true);
  view.setInt32(8, dx, true);
  view.setInt32(12, dy, true);
  view.setUint32(16, 0, true);
  view.setUint32(20, MOUSEEVENTF_MOVE, true);
  view.setUint32(24, 0, true);
  view.setBigUint64(32, 0n, true);
}

/** Fills `buffer` with one KEYBDINPUT record for a virtual-key down or up. */
export function writeKeyInput(buffer: Uint8Array, vk: number, keyUp: boolean, scanCode = 0): void {
  buffer.fill(0);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  view.setUint32(0, INPUT_KEYBOARD, true);
  view.setUint16(8, vk, true);
  view.setUint16(10, scanCode, true);
  view.setUint32(12, keyUp ? KEYEVENTF_KEYUP : 0, true);
  view.setUint32(16, 0, true);
  view.setBigUint64(24, 0n, true);
}

/**
 * Opens user32!SendInput once and reuses a single INPUT buffer for every
 * packet. Raw Input reports these events as real hardware input.
 */
export function createWindowsInjector(): InputInjector | null {
  if (process.platform !== "win32") return null;
  try {
    const library = dlopen("user32.dll", {
      SendInput: { args: [FFIType.u32, FFIType.ptr, FFIType.i32], returns: FFIType.u32 },
    });
    const sendInput = library.symbols.SendInput;
    const buffer = new Uint8Array(INPUT_SIZE);
    let closed = false;
    // Resolve the pointer per call: in a compiled Bun binary a cached pointer
    // can refer to a snapshot taken before the packet was written.
    const send = (): boolean => sendInput(1, ptr(buffer), INPUT_SIZE) === 1;
    return {
      mouseMove(dx: number, dy: number): boolean {
        if (closed) return false;
        writeMouseMoveInput(buffer, dx, dy);
        return send();
      },
      keyDown(vk: number, scanCode = 0): boolean {
        if (closed) return false;
        writeKeyInput(buffer, vk, false, scanCode);
        return send();
      },
      keyUp(vk: number, scanCode = 0): boolean {
        if (closed) return false;
        writeKeyInput(buffer, vk, true, scanCode);
        return send();
      },
      close(): void {
        if (closed) return;
        closed = true;
        library.close();
      },
    };
  } catch {
    return null;
  }
}

/**
 * A window that can receive typed text. The simulator only ever types into a
 * target whose own window it has just verified to be in the foreground.
 */
export interface TextTarget {
  /** True when this target's window currently owns the foreground. */
  isFocused(): boolean;
  /** Tries to bring the window to the foreground and verifies that it did. */
  focus(): boolean;
  /** Sends one printable character as a key down/up pair held for `holdMs`. */
  typeChar(char: string, holdMs: number): boolean;
  close(): void;
}

export interface PresenceStats {
  mouseMoves: number;
  keyTaps: number;
  failures: number;
}

/** Handle returned by the platform timer used to schedule simulation work. */
export type PresenceTimer = ReturnType<typeof setTimeout>;

export interface PresenceSimulatorOptions {
  injector: InputInjector;
  /** Pre-built text target; when set, Notepad is never launched. */
  textTarget?: TextTarget | null;
  /** Overrides the Notepad factory; resolves null when the channel is unavailable. */
  createTextTarget?: () => Promise<TextTarget | null>;
  random?: () => number;
  schedule?: (callback: () => void, delayMs: number) => PresenceTimer;
  cancel?: (timer: PresenceTimer) => void;
}

/** Travel budget around the starting cursor position, in px. */
const TRAVEL_LIMIT = 320;
const MICRO_BURST_CHANCE = 0.45;
const MEDIUM_BURST_CHANCE = 0.35;
/** Chance an axis re-rolls its direction before a burst. */
const TURN_CHANCE = 0.3;
const STEP_MIN_MS = 8;
const STEP_SPREAD_MS = 33;
const MIN_STEPS = 2;
const STEP_SPREAD_COUNT = 7;
const KEY_BURST_MIN_MS = 8_000;
const KEY_BURST_SPREAD_MS = 17_001;
const CHAR_HOLD_MIN_MS = 35;
const CHAR_HOLD_SPREAD_MS = 76;
const CHAR_GAP_MIN_MS = 55;
const CHAR_GAP_SPREAD_MS = 166;
const CHAR_PAUSE_CHANCE = 0.15;
const CHAR_PAUSE_MIN_MS = 250;
const CHAR_PAUSE_SPREAD_MS = 651;
const LONG_PAUSE_CHANCE = 0.12;
const LONG_PAUSE_MIN_MS = 15_000;
const LONG_PAUSE_SPREAD_MS = 30_001;
const QUICK_TICK_CHANCE = 0.28;
const QUICK_TICK_MIN_MS = 1_200;
const QUICK_TICK_SPREAD_MS = 2_001;
const TICK_MIN_MS = 2_800;
const TICK_SPREAD_MS = 7_701;

/** Short neutral words typed into the presence notes file. */
const PRESENCE_WORDS = ["oi", "teste", "tudo bem", "lantern", "abc", "bom dia"] as const;

/** The part of the simulator the bridge agent drives. */
export interface PresenceController {
  readonly running: boolean;
  start(): { ok: boolean; detail: string };
  stop(): boolean;
  close(): void;
}

/**
 * Emits human-looking mouse travel and types occasional short words into an
 * off-screen Notepad window while a stream is live. Never clicks, never rolls
 * the wheel, and never types into a window it cannot verify as its own.
 */
export class PresenceSimulator implements PresenceController {
  private readonly injector: InputInjector;
  private readonly random: () => number;
  private readonly schedule: (callback: () => void, delayMs: number) => PresenceTimer;
  private readonly cancel: (timer: PresenceTimer) => void;
  private readonly createTextTarget: () => Promise<TextTarget | null>;
  private readonly counters: PresenceStats = { mouseMoves: 0, keyTaps: 0, failures: 0 };
  private readonly timers = new Set<PresenceTimer>();
  private active = false;
  /** Bumped on every start/stop so callbacks scheduled before it cannot inject. */
  private generation = 0;
  /** Net cursor displacement since start, per axis. */
  private driftX = 0;
  private driftY = 0;
  private dirX = 1;
  private dirY = 1;
  private textTarget: TextTarget | null = null;
  private keyboardReady = false;
  private keyboardDisabled = false;

  constructor(options: PresenceSimulatorOptions) {
    this.injector = options.injector;
    this.random = options.random ?? Math.random;
    this.schedule = options.schedule ?? ((callback, delayMs) => setTimeout(callback, delayMs));
    this.cancel = options.cancel ?? ((timer) => clearTimeout(timer));
    if (options.textTarget !== undefined) {
      this.textTarget = options.textTarget;
      this.keyboardReady = true;
    }
    this.createTextTarget = options.createTextTarget ?? (() => createNotepadTarget(this.injector));
  }

  get running(): boolean {
    return this.active;
  }

  get stats(): PresenceStats {
    return { ...this.counters };
  }

  start(): { ok: boolean; detail: string } {
    if (this.active) return { ok: true, detail: "Simulação de entrada já está ativa." };
    this.active = true;
    this.generation++;
    this.driftX = 0;
    this.driftY = 0;
    this.dirX = this.random() < 0.5 ? -1 : 1;
    this.dirY = this.random() < 0.5 ? -1 : 1;
    if (this.textTarget === null) {
      this.keyboardReady = false;
      this.keyboardDisabled = false;
    }
    this.burst();
    if (!this.keyboardReady) void this.prepareKeyboard();
    this.queue(() => this.keyboardBurst(), this.span(KEY_BURST_MIN_MS, KEY_BURST_SPREAD_MS));
    return { ok: true, detail: "Simulação de entrada iniciada." };
  }

  close(): void {
    this.stop();
    this.injector.close();
  }

  stop(): boolean {
    const wasRunning = this.active;
    this.active = false;
    this.generation++;
    for (const timer of this.timers) this.cancel(timer);
    this.timers.clear();
    const target = this.textTarget;
    this.textTarget = null;
    this.keyboardReady = false;
    target?.close();
    return wasRunning;
  }

  /** Launches the text target once per run; failure disables only the keyboard. */
  private async prepareKeyboard(): Promise<void> {
    const generation = this.generation;
    let target: TextTarget | null = null;
    try {
      target = await this.createTextTarget();
    } catch {
      target = null;
    }
    if (!this.active || generation !== this.generation) {
      target?.close();
      return;
    }
    if (target === null) {
      this.keyboardDisabled = true;
      return;
    }
    this.textTarget = target;
    this.keyboardReady = true;
  }

  /** Schedules a callback, tracking it so `stop()` can cancel every pending one. */
  private queue(callback: () => void, delayMs: number): void {
    const generation = this.generation;
    let timer: PresenceTimer | null = null;
    let fired = false;
    const handle = this.schedule(() => {
      fired = true;
      if (timer !== null) this.timers.delete(timer);
      timer = null;
      if (!this.active || generation !== this.generation) return;
      callback();
    }, delayMs);
    timer = handle;
    if (!fired) this.timers.add(handle);
  }

  private span(min: number, spread: number): number {
    return min + Math.floor(this.random() * spread);
  }

  /** One burst of travel: a few accelerating/decelerating steps toward a target point. */
  private burst(): void {
    if (!this.active) return;
    const distance = this.pickTravel();
    const steps = MIN_STEPS + Math.floor(this.random() * STEP_SPREAD_COUNT);
    if (this.random() < TURN_CHANCE) this.dirX = this.random() < 0.5 ? -1 : 1;
    if (this.random() < TURN_CHANCE) this.dirY = this.random() < 0.5 ? -1 : 1;
    // Past the travel budget: aim the next burst back toward the start point.
    if (Math.abs(this.driftX) >= TRAVEL_LIMIT) this.dirX = this.driftX > 0 ? -1 : 1;
    if (Math.abs(this.driftY) >= TRAVEL_LIMIT) this.dirY = this.driftY > 0 ? -1 : 1;
    // Keep both axes alive so travel curves instead of being purely horizontal.
    const shareX = 0.3 + this.random() * 0.5;
    const totalX = Math.max(1, Math.round(distance * shareX));
    const totalY = Math.max(0, distance - totalX);
    const xSteps = this.splitTravel(totalX, steps);
    const ySteps = this.splitTravel(totalY, steps);
    const emit = (index: number): void => this.step(xSteps[index] ?? 0, ySteps[index] ?? 0);
    emit(0);
    let elapsedMs = 0;
    for (let index = 1; index < steps; index++) {
      elapsedMs += this.span(STEP_MIN_MS, STEP_SPREAD_MS);
      this.queue(() => emit(index), elapsedMs);
    }
    this.scheduleNext();
  }

  private pickTravel(): number {
    const roll = this.random();
    if (roll < MICRO_BURST_CHANCE) return 2 + Math.floor(this.random() * 7);
    if (roll < MICRO_BURST_CHANCE + MEDIUM_BURST_CHANCE) return 12 + Math.floor(this.random() * 79);
    return 90 + Math.floor(this.random() * 211);
  }

  /**
   * Splits `total` px across `steps` steps with a bell-shaped (slow, fast, slow)
   * profile, distributing rounding remainders by largest fractional part.
   */
  private splitTravel(total: number, steps: number): number[] {
    const parts = new Array<number>(steps).fill(0);
    if (total <= 0) return parts;
    const weights: number[] = [];
    let weightSum = 0;
    for (let index = 0; index < steps; index++) {
      const weight = Math.sin((Math.PI * (index + 1)) / (steps + 1));
      weights.push(weight);
      weightSum += weight;
    }
    const fractions: { index: number; fraction: number }[] = [];
    let assigned = 0;
    for (let index = 0; index < steps; index++) {
      const exact = (total * weights[index]!) / weightSum;
      const whole = Math.floor(exact);
      parts[index] = whole;
      assigned += whole;
      fractions.push({ index, fraction: exact - whole });
    }
    fractions.sort((left, right) => right.fraction - left.fraction);
    let remainder = total - assigned;
    for (let index = 0; remainder > 0; index = (index + 1) % fractions.length, remainder--) {
      parts[fractions[index]!.index]! += 1;
    }
    return parts;
  }

  private step(stepX: number, stepY: number): void {
    let dx = this.dirX * stepX;
    let dy = this.dirY * stepY;
    if (dx === 0 && dy === 0) dx = this.dirX;
    dx = this.clampTravel(dx, this.driftX);
    dy = this.clampTravel(dy, this.driftY);
    if (dx === 0 && dy === 0) return;
    if (!this.injector.mouseMove(dx, dy)) {
      this.counters.failures++;
      return;
    }
    this.driftX += dx;
    this.driftY += dy;
    this.counters.mouseMoves++;
  }

  /** Hard stop on the travel budget so the cursor cannot walk off the screen. */
  private clampTravel(delta: number, drift: number): number {
    if (drift + delta > TRAVEL_LIMIT) return TRAVEL_LIMIT - drift;
    if (drift + delta < -TRAVEL_LIMIT) return -TRAVEL_LIMIT - drift;
    return delta;
  }

  private scheduleNext(): void {
    this.queue(() => this.burst(), this.nextTickDelay());
  }

  private nextTickDelay(): number {
    const roll = this.random();
    if (roll < LONG_PAUSE_CHANCE) return this.span(LONG_PAUSE_MIN_MS, LONG_PAUSE_SPREAD_MS);
    if (roll < LONG_PAUSE_CHANCE + QUICK_TICK_CHANCE) return this.span(QUICK_TICK_MIN_MS, QUICK_TICK_SPREAD_MS);
    return this.span(TICK_MIN_MS, TICK_SPREAD_MS);
  }

  /** Starts typing one word, or skips this round while Notepad is still starting. */
  private keyboardBurst(): void {
    if (!this.active || this.keyboardDisabled) return;
    const target = this.textTarget;
    if (target === null) {
      this.queue(() => this.keyboardBurst(), this.span(KEY_BURST_MIN_MS, KEY_BURST_SPREAD_MS));
      return;
    }
    const word = PRESENCE_WORDS[Math.floor(this.random() * PRESENCE_WORDS.length)]!;
    this.typeCharacter(target, word, 0);
  }

  private typeCharacter(target: TextTarget, word: string, index: number): void {
    if (!this.active) return;
    if (index >= word.length) {
      this.queue(() => this.keyboardBurst(), this.span(KEY_BURST_MIN_MS, KEY_BURST_SPREAD_MS));
      return;
    }
    // Never type into a window that is not verifiably ours: check, refocus
    // once, re-verify, otherwise abort the word.
    if (!target.isFocused() && !(target.focus() && target.isFocused())) {
      this.queue(() => this.keyboardBurst(), this.span(KEY_BURST_MIN_MS, KEY_BURST_SPREAD_MS));
      return;
    }
    const holdMs = this.span(CHAR_HOLD_MIN_MS, CHAR_HOLD_SPREAD_MS);
    if (target.typeChar(word[index]!, holdMs)) this.counters.keyTaps++;
    else this.counters.failures++;
    let delayMs = this.span(CHAR_GAP_MIN_MS, CHAR_GAP_SPREAD_MS);
    if (this.random() < CHAR_PAUSE_CHANCE) delayMs += this.span(CHAR_PAUSE_MIN_MS, CHAR_PAUSE_SPREAD_MS);
    this.queue(() => this.typeCharacter(target, word, index + 1), delayMs);
  }
}

const SWP_NOSIZE = 0x0001;
const SWP_NOZORDER = 0x0004;
const SWP_NOACTIVATE = 0x0010;
const SW_SHOW = 5;
const OFFSCREEN = -32_000;

/** Virtual-key code for the lowercase letters and spaces the simulator types. */
function keyFor(char: string): number | null {
  if (char === " ") return 0x20;
  if (char >= "a" && char <= "z") return 0x41 + char.charCodeAt(0) - 97;
  return null;
}

const NOTEPAD_SYMBOLS = {
  EnumWindows: { args: [FFIType.function, FFIType.u64], returns: FFIType.i32 },
  GetWindowThreadProcessId: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.u32 },
  GetForegroundWindow: { args: [], returns: FFIType.u64 },
  SetWindowPos: {
    args: [FFIType.u64, FFIType.u64, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.u32],
    returns: FFIType.u32,
  },
  ShowWindow: { args: [FFIType.u64, FFIType.i32], returns: FFIType.u32 },
  SetForegroundWindow: { args: [FFIType.u64], returns: FFIType.u32 },
  IsWindow: { args: [FFIType.u64], returns: FFIType.u32 },
  IsWindowVisible: { args: [FFIType.u64], returns: FFIType.u32 },
  GetWindowTextLengthW: { args: [FFIType.u64], returns: FFIType.i32 },
  MapVirtualKeyW: { args: [FFIType.u32, FFIType.u32], returns: FFIType.u32 },
} as const;

type NotepadApi = Library<typeof NOTEPAD_SYMBOLS>;

function loadNotepadApi(): NotepadApi {
  return dlopen("user32.dll", NOTEPAD_SYMBOLS);
}

/**
 * Launches Notepad on an empty temp file, parks it off-screen and types into
 * it only while it holds the foreground. Closing kills the process (so no save
 * dialog is ever shown) and removes the temp file.
 */
export async function createNotepadTarget(injector: InputInjector): Promise<TextTarget | null> {
  if (process.platform !== "win32") return null;
  let api: NotepadApi | null = null;
  let child: Subprocess<"ignore", "ignore", "ignore"> | null = null;
  let filePath: string | null = null;
  try {
    api = loadNotepadApi();
    const directory = join(process.env.LOCALAPPDATA ?? tmpdir(), "Lantern");
    await mkdir(directory, { recursive: true });
    await removeStaleNotes(directory);
    filePath = join(directory, `presence-notes-${process.pid}.txt`);
    await writeFile(filePath, "", "utf8");
    child = Bun.spawn(["notepad.exe", filePath], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    const pid = child.pid;
    const hwnd = await findWindowForPid(api, pid);
    if (hwnd === null) {
      child.kill();
      await unlink(filePath).catch(() => {});
      api.close();
      return null;
    }
    const symbols = api.symbols;
    symbols.SetWindowPos(hwnd, 0n, OFFSCREEN, OFFSCREEN, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    const notepadApi = api;
    const notepadChild = child;
    const notepadPath = filePath;
    let closed = false;
    const isFocused = (): boolean => !closed && symbols.IsWindow(hwnd) !== 0 && symbols.GetForegroundWindow() === hwnd;
    return {
      isFocused,
      focus(): boolean {
        if (closed) return false;
        symbols.ShowWindow(hwnd, SW_SHOW);
        symbols.SetForegroundWindow(hwnd);
        for (let attempt = 0; attempt < 10; attempt++) {
          if (isFocused()) return true;
          Bun.sleepSync(20);
          symbols.SetForegroundWindow(hwnd);
        }
        return isFocused();
      },
      typeChar(char: string, holdMs: number): boolean {
        if (closed) return false;
        const vk = keyFor(char);
        if (vk === null) return false;
        const scanCode = symbols.MapVirtualKeyW(vk, 0);
        if (!injector.keyDown(vk, scanCode)) return false;
        Bun.sleepSync(holdMs);
        if (injector.keyUp(vk, scanCode)) return true;
        // Never leave a key physically down if the first release was refused.
        return injector.keyUp(vk, scanCode);
      },
      close(): void {
        if (closed) return;
        closed = true;
        notepadChild.kill();
        // The child must be gone before the file can be removed, and the
        // bridge may exit immediately after stop(), so clean up synchronously.
        for (let attempt = 0; attempt < 20; attempt++) {
          Bun.sleepSync(50);
          try {
            unlinkSync(notepadPath);
            break;
          } catch {
            // Notepad still holds the file; retry after the process exits.
          }
        }
        notepadApi.close();
      },
    };
  } catch {
    child?.kill();
    if (filePath !== null) await unlink(filePath).catch(() => {});
    api?.close();
    return null;
  }
}

/** Removes notes left behind by a previous agent run that exited without cleanup. */
async function removeStaleNotes(directory: string): Promise<void> {
  try {
    const entries = await readdir(directory);
    await Promise.all(
      entries
        .filter((name) => /^presence-notes-\d+\.txt$/.test(name))
        .map((name) => unlink(join(directory, name)).catch(() => {})),
    );
  } catch {
    // A missing or unreadable directory is handled by the launch path.
  }
}

/** Polls `EnumWindows` for up to ~2 s for a top-level window owned by `pid`. */
async function findWindowForPid(api: NotepadApi, pid: number): Promise<bigint | null> {
  const symbols = api.symbols;
  const pidBuffer = new Uint32Array(1);
  for (let attempt = 0; attempt < 40; attempt++) {
    let found: bigint | null = null;
    const callback = new JSCallback(
      (hwnd: bigint): number => {
        pidBuffer[0] = 0;
        symbols.GetWindowThreadProcessId(hwnd, ptr(pidBuffer));
        if (pidBuffer[0] !== pid) return 1;
        if (symbols.IsWindowVisible(hwnd) === 0) return 1;
        if (symbols.GetWindowTextLengthW(hwnd) === 0) return 1;
        found = hwnd;
        return 0;
      },
      { args: [FFIType.u64, FFIType.u64], returns: FFIType.u32 },
    );
    try {
      symbols.EnumWindows(callback, 0n);
    } finally {
      callback.close();
    }
    if (found !== null) return found;
    await Bun.sleep(50);
  }
  return null;
}
