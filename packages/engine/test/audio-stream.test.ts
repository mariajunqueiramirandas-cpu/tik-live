import { afterEach, describe, expect, it } from "bun:test";
import { AudioEngine } from "../src/audio/audio";
import { FakeAudioContext } from "./audio-fakes";

/** Extended fake AudioContext supporting AudioEngine's PCM streaming path. */
class StreamAudioContext extends FakeAudioContext {
  readonly destination = { kind: "destination" };
  readonly scheduled: Array<{ samples: Float32Array; sampleRate: number; startAt: number; duration: number; onended: (() => void) | null; stopped: boolean }> = [];
  private readonly listeners = new Set<() => void>();

  addEventListener(_type: string, fn: () => void) {
    this.listeners.add(fn);
  }
  close() {
    return Promise.resolve();
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  override createBuffer(_channels: number, length: number, sampleRate: number) {
    this.buffers += 1;
    const data = new Float32Array(length);
    return {
      duration: length / sampleRate,
      sampleRate,
      getChannelData: () => data,
      copyToChannel: (src: Float32Array) => data.set(src),
    };
  }
  override createBufferSource() {
    const ctx = this;
    const source = {
      buffer: null as { duration: number; sampleRate: number; getChannelData(): Float32Array } | null,
      playbackRate: { value: 1 },
      onended: null as (() => void) | null,
      connect<T>(to: T): T {
        return to;
      },
      disconnect() {},
      start(at = 0) {
        const buf = this.buffer!;
        const entry = {
          samples: buf.getChannelData(),
          sampleRate: buf.sampleRate,
          startAt: at,
          duration: buf.duration / this.playbackRate.value,
          get onended() {
            return source.onended;
          },
          set onended(fn: (() => void) | null) {
            source.onended = fn;
          },
          stopped: false,
        };
        ctx.scheduled.push(entry);
      },
      stop() {
        const entry = ctx.scheduled.find((e) => e.samples === this.buffer?.getChannelData());
        if (entry) entry.stopped = true;
      },
    };
    return source as unknown as ReturnType<FakeAudioContext["createBufferSource"]>;
  }
}

function pcm16Bytes(values: number[]): Uint8Array {
  const buf = new ArrayBuffer(values.length * 2);
  const view = new DataView(buf);
  values.forEach((v, i) => view.setInt16(i * 2, v, true));
  return new Uint8Array(buf);
}

const originalAudioContext = globalThis.AudioContext;
afterEach(() => {
  globalThis.AudioContext = originalAudioContext;
});

describe("AudioEngine streaming PCM playback", () => {
  it("decodes streamed PCM16LE chunks at the server sample rate, schedules back-to-back, and finishes on onended", async () => {
    let ctx!: StreamAudioContext;
    globalThis.AudioContext = class extends StreamAudioContext {
      constructor() {
        super();
        ctx = this;
      }
    } as unknown as typeof AudioContext;

    // 240 samples = 10 ms at 24 kHz; split across an odd byte boundary too.
    const chunkA = pcm16Bytes(Array.from({ length: 240 }, () => 16_384));
    const chunkB = pcm16Bytes(Array.from({ length: 240 }, () => -16_384));
    const split1 = chunkA.slice(0, 101); // odd byte length
    const split2 = new Uint8Array(chunkA.length - 101 + chunkB.length);
    split2.set(chunkA.slice(101));
    split2.set(chunkB, chunkA.length - 101);

    const engine = new AudioEngine({
      fetch: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(split1);
              controller.enqueue(split2);
              controller.close();
            },
          }),
          { headers: { "content-type": "audio/pcm", "x-audio-sample-rate": "24000" } },
        ),
    });

    const handle = await engine.play("Oi!", "/api/stage/k/audio/c1?stream=1", 1_000);
    // Let the pump drain both chunks.
    await new Promise((r) => setTimeout(r, 10));

    expect(ctx.scheduled).toHaveLength(2);
    expect(ctx.scheduled[0]!.sampleRate).toBe(24_000);
    expect(ctx.scheduled[0]!.samples.length).toBe(50);
    expect(ctx.scheduled[0]!.samples[0]).toBeCloseTo(0.5, 4);
    expect(ctx.scheduled[1]!.samples.length).toBe(430); // remaining 190 of A + 240 of B
    expect(ctx.scheduled[1]!.samples[189]).toBeCloseTo(0.5, 4);
    expect(ctx.scheduled[1]!.samples[190]).toBeCloseTo(-0.5, 4);
    // Back-to-back without gaps.
    expect(ctx.scheduled[1]!.startAt).toBeCloseTo(ctx.scheduled[0]!.startAt + ctx.scheduled[0]!.duration, 6);

    // Finishes immediately once all sources end (does NOT wait for the 1 s END_SLACK_MS watchdog).
    let finished = false;
    void handle.done.then(() => {
      finished = true;
    });
    ctx.scheduled[0]!.onended?.();
    await new Promise((r) => setTimeout(r, 5));
    expect(finished).toBe(false);
    ctx.scheduled[1]!.onended?.();
    await handle.done;
    expect(finished).toBe(true);
    engine.destroy();
  });

  it("tells the caption how long the line is, not the first chunk, and where the voice is in it", async () => {
    let ctx!: StreamAudioContext;
    globalThis.AudioContext = class extends StreamAudioContext {
      constructor() {
        super();
        ctx = this;
      }
    } as unknown as typeof AudioContext;
    let audio!: ReadableStreamDefaultController<Uint8Array>;
    const engine = new AudioEngine({
      fetch: async () =>
        new Response(new ReadableStream<Uint8Array>({ start: (controller) => void (audio = controller) }), {
          headers: { "content-type": "audio/pcm", "x-audio-sample-rate": "24000" },
        }),
    });
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const seconds = (s: number) => pcm16Bytes(Array.from({ length: 24_000 * s }, () => 1_000));

    const playing = engine.play("Hugo e vini, valeu!", "/api/stage/k/audio/c4?stream=1", 4_000);
    await tick();
    audio.enqueue(seconds(0.1));
    const handle = await playing;
    await tick();
    expect(handle.duration).toBe(4);
    expect(handle.elapsed!()).toBe(0);

    audio.enqueue(seconds(0.9));
    await tick();
    ctx.currentTime = 0.56; // the line started at 0.06
    expect(handle.elapsed!()).toBeCloseTo(0.5, 5);
    ctx.currentTime = 3; // the stream ran dry after its first second: the caption waits with the voice
    expect(handle.elapsed!()).toBeCloseTo(1, 5);

    audio.enqueue(seconds(2));
    audio.close();
    await tick();
    expect(handle.duration).toBeCloseTo(3, 5); // the real length, now that it's known
    ctx.currentTime = 4.02;
    expect(handle.elapsed!()).toBeCloseTo(2, 5);
    engine.destroy();
  });

  it("falls back to the silent envelope when AudioContext is suspended", async () => {
    let ctx!: StreamAudioContext;
    globalThis.AudioContext = class extends StreamAudioContext {
      constructor() {
        super();
        this.state = "suspended";
        ctx = this;
      }
    } as unknown as typeof AudioContext;

    let cancelled = false;
    const engine = new AudioEngine({
      fetch: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(pcm16Bytes([1000, -1000]));
            },
            cancel() {
              cancelled = true;
            },
          }),
          { headers: { "content-type": "audio/pcm", "x-audio-sample-rate": "24000" } },
        ),
    });

    const handle = await engine.play("Oi!", "/api/stage/k/audio/c2?stream=1", 30);
    await handle.done;
    expect(ctx.scheduled).toHaveLength(0);
    expect(cancelled).toBe(true);
    engine.destroy();
  });

  it("cancels the HTTP reader immediately when stop() cuts a streaming line", async () => {
    globalThis.AudioContext = StreamAudioContext as unknown as typeof AudioContext;
    let cancelled = false;
    const engine = new AudioEngine({
      fetch: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(pcm16Bytes([1000, 2000, 3000, 4000]));
              // Never closes on its own: simulates slow mid-line stream.
            },
            cancel() {
              cancelled = true;
            },
          }),
          { headers: { "content-type": "audio/pcm", "x-audio-sample-rate": "24000" } },
        ),
    });

    const handle = await engine.play("Oi!", "/api/stage/k/audio/c3?stream=1", 1_000);
    await new Promise((r) => setTimeout(r, 10));
    handle.stop();
    await handle.done;
    expect(cancelled).toBe(true);
    engine.destroy();
  });
});
