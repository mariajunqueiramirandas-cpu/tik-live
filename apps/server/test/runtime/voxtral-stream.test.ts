import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { float32PcmToInt16, speakVoxtralStream, VOXTRAL_PCM_SAMPLE_RATE, VoxtralTts, type VoxtralTtsOptions } from "../../src/runtime/voice/voxtral";
import { TtsError } from "../../src/runtime/voice/tts";
import { fakeMp3 } from "../mp3-fixture";

const BIA = "voice_480";
const MP3_SECOND = fakeMp3(1);
const batchAudio = () => Response.json({ audio_data: Buffer.from(MP3_SECOND).toString("base64") });
/** 50 ms at 24 kHz mono = 1,200 samples. */
const CHUNK_SAMPLES = VOXTRAL_PCM_SAMPLE_RATE / 20;
/** 50 ms of 24 kHz mono 16-bit PCM (what the stage receives). */
const PCM16_CHUNK_BYTES = CHUNK_SAMPLES * 2;
/** 50 ms of 24 kHz mono float32 LE PCM (what Mistral streams). */
const f32Chunk = (value: number, samples = CHUNK_SAMPLES): Uint8Array => {
  const buf = Buffer.alloc(samples * 4);
  for (let i = 0; i < samples; i++) buf.writeFloatLE(value, i * 4);
  return new Uint8Array(buf);
};
const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;
const audioEvent = (bytes: Uint8Array) => sse({ type: "speech.audio.delta", audio_data: Buffer.from(bytes).toString("base64") });
const DONE = sse({ type: "speech.audio.done" });

/** A stand-in for Mistral's streaming speech API. Each test queues its script. */
let server: ReturnType<typeof Bun.serve>;
let requests: Array<{ body: Record<string, unknown>; auth: string | null }> = [];
let script: (req: Request) => Response | Promise<Response> = () => new Response("no script", { status: 500 });

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      requests.push({ body: (await req.json()) as Record<string, unknown>, auth: req.headers.get("authorization") });
      return script(req);
    },
  });
});
afterAll(() => server.stop(true));
beforeEach(() => {
  requests = [];
  script = () => new Response("no script", { status: 500 });
});

const options = (): VoxtralTtsOptions => ({
  apiKey: "test-key",
  baseUrl: `http://127.0.0.1:${server.port}`,
  model: "voxtral-mini-tts-3-1",
  voice: BIA,
  retryDelayMs: 0,
  timeoutMs: 2_000,
});

/** SSE response that delivers `chunks` with `gapMs` between them, then done. */
const streamed = (chunks: Uint8Array[], gapMs = 0) =>
  new Response(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        const encoder = new TextEncoder();
        for (const chunk of chunks) {
          if (gapMs) await Bun.sleep(gapMs);
          controller.enqueue(encoder.encode(audioEvent(chunk)));
        }
        controller.enqueue(encoder.encode(DONE));
        controller.close();
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );

async function collect(stream: AsyncIterable<Buffer>): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for await (const chunk of stream) out.push(chunk);
  return out;
}

describe("float32PcmToInt16", () => {
  it("converts IEEE-754 float32 LE samples to signed 16-bit LE PCM with clamping", () => {
    const input = Buffer.alloc(7 * 4);
    const values = [0, 0.5, -0.5, 1, -1, 2.5, Number.NaN];
    values.forEach((v, i) => input.writeFloatLE(v, i * 4));
    const out = float32PcmToInt16(input);
    expect(out.length).toBe(values.length * 2);
    expect(out.readInt16LE(0)).toBe(0);
    expect(out.readInt16LE(2)).toBe(16_384);
    expect(out.readInt16LE(4)).toBe(-16_384);
    expect(out.readInt16LE(6)).toBe(32_767);
    expect(out.readInt16LE(8)).toBe(-32_768);
    expect(out.readInt16LE(10)).toBe(32_767);
    expect(out.readInt16LE(12)).toBe(0);
  });
});

describe("speakVoxtralStream", () => {
  it("requests PCM streaming, converts float32le to PCM16LE, and resolves with the first chunk before the stream ends", async () => {
    script = () => streamed([f32Chunk(0.25), f32Chunk(-0.5), f32Chunk(0.125)], 50);
    const started = Date.now();
    const clip = await speakVoxtralStream(options(), "Oi, gente!", undefined);
    const firstMs = Date.now() - started;
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body).toMatchObject({ model: "voxtral-mini-tts-3-1", voice_id: BIA, response_format: "pcm", stream: true });
    expect(requests[0]!.auth).toBe("Bearer test-key");
    expect(clip.mime).toBe("audio/pcm");
    expect(clip.stream?.sampleRate).toBe(VOXTRAL_PCM_SAMPLE_RATE);
    expect(clip.data.length).toBe(PCM16_CHUNK_BYTES);
    expect(clip.data.readInt16LE(0)).toBe(Math.round(0.25 * 32_767));
    // First chunk arrived without waiting for the whole stream (3 chunks × 50 ms).
    expect(firstMs).toBeLessThan(140);

    const rest = await collect(clip.stream!.chunks);
    expect(rest).toHaveLength(3);
    expect(Buffer.concat(rest).length).toBe(PCM16_CHUNK_BYTES * 3);
    expect(rest[1]!.readInt16LE(0)).toBe(-16_384);
    await expect(clip.stream!.done).resolves.toBe(150); // 3 × 50 ms of PCM
  });

  it("yields the first chunk twice-safe: data equals the first streamed chunk", async () => {
    const firstIn = f32Chunk(0.3);
    const secondIn = f32Chunk(-0.3);
    script = () => streamed([firstIn, secondIn]);
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    expect(clip.data.equals(float32PcmToInt16(Buffer.from(firstIn)))).toBe(true);
    const all = await collect(clip.stream!.chunks);
    expect(all[0]!.equals(float32PcmToInt16(Buffer.from(firstIn)))).toBe(true);
    expect(all[1]!.equals(float32PcmToInt16(Buffer.from(secondIn)))).toBe(true);
  });

  it("handles float32 samples split across SSE audio_data chunk boundaries", async () => {
    const full = f32Chunk(0.5, 4); // 16 bytes
    // Split at byte 6 (mid-sample) and byte 11 (mid-sample).
    script = () => streamed([full.slice(0, 6), full.slice(6, 11), full.slice(11)]);
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    const all = Buffer.concat(await collect(clip.stream!.chunks));
    expect(all.length).toBe(8); // 4 int16 samples
    for (let i = 0; i < 4; i++) expect(all.readInt16LE(i * 2)).toBe(16_384);
  });

  it("handles SSE events split across TCP reads and CRLF line endings", async () => {
    const payload = audioEvent(f32Chunk(0.2)) + DONE;
    const bytes = new TextEncoder().encode(payload.replace(/\n/g, "\r\n"));
    script = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            // Split in the middle of a base64 payload and of an event boundary.
            controller.enqueue(bytes.slice(0, 17));
            controller.enqueue(bytes.slice(17, 53));
            controller.enqueue(bytes.slice(53));
            controller.close();
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    const all = await collect(clip.stream!.chunks);
    expect(all).toHaveLength(1);
    expect(all[0]!.length).toBe(PCM16_CHUNK_BYTES);
    await expect(clip.stream!.done).resolves.toBe(50);
  });

  it("ignores non-audio events and stops at [DONE] without waiting for the connection to close", async () => {
    script = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(sse({ type: "speech.start" }) + audioEvent(f32Chunk(0.1)) + "data: [DONE]\n\n"));
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    const all = await collect(clip.stream!.chunks);
    expect(all).toHaveLength(1);
    await expect(clip.stream!.done).resolves.toBe(50);
  });

  it("stops at speech.audio.done without waiting for the connection to close", async () => {
    script = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(audioEvent(f32Chunk(0.1)) + DONE));
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    const all = await collect(clip.stream!.chunks);
    expect(all).toHaveLength(1);
    await expect(clip.stream!.done).resolves.toBe(50);
  });

  it("does not abort an active stream after timeoutMs once the first chunk arrived", async () => {
    script = () => streamed([f32Chunk(0.1), f32Chunk(0.2)], 120);
    const clip = await speakVoxtralStream({ ...options(), timeoutMs: 200 }, "Oi!", undefined);
    const all = await collect(clip.stream!.chunks);
    expect(all).toHaveLength(2);
    await expect(clip.stream!.done).resolves.toBe(100);
  });

  it("rejects done when the stream breaks mid-line, after yielding what arrived", async () => {
    script = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder();
            controller.enqueue(encoder.encode(audioEvent(f32Chunk(0.2))));
            // Break after the first chunk has been delivered, like a real reset.
            setTimeout(() => controller.error(new Error("connection reset")), 20);
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    expect(clip.data.length).toBe(PCM16_CHUNK_BYTES);
    await expect(collect(clip.stream!.chunks)).rejects.toThrow();
    await expect(clip.stream!.done).rejects.toThrow();
  });

  it("aborting the signal stops the stream", async () => {
    script = () => streamed([f32Chunk(0.1), f32Chunk(0.2)], 500);
    const abort = new AbortController();
    const clip = await speakVoxtralStream(options(), "Oi!", abort.signal);
    abort.abort();
    const all = await collect(clip.stream!.chunks);
    expect(all.length).toBeLessThanOrEqual(2);
  });
});

describe("VoxtralTts.synthesizeStream", () => {
  it("falls back to batch when the stream endpoint refuses", async () => {
    let calls = 0;
    script = () => {
      calls += 1;
      const body = requests[requests.length - 1]!.body;
      if (body.stream === true) return new Response(JSON.stringify({ message: "streaming unsupported" }), { status: 400 });
      return batchAudio();
    };
    const tts = new VoxtralTts(options());
    const clip = await tts.synthesizeStream("Oi, gente!", "happy");
    expect(calls).toBe(2);
    expect(clip).not.toBeNull();
    expect(clip!.stream).toBeUndefined();
    expect(clip!.mime).toBe("audio/mpeg");
  });

  it("falls back to batch when the stream sends no audio", async () => {
    script = () => {
      const body = requests[requests.length - 1]!.body;
      if (body.stream === true) return new Response(sse({ type: "speech.audio.done" }), { headers: { "content-type": "text/event-stream" } });
      return batchAudio();
    };
    const tts = new VoxtralTts(options());
    const clip = await tts.synthesizeStream("Oi!", "neutral");
    expect(clip!.mime).toBe("audio/mpeg");
  });

  it("propagates account errors from both paths", async () => {
    script = () => new Response(JSON.stringify({ message: "bad key" }), { status: 401 });
    const tts = new VoxtralTts(options());
    await expect(tts.synthesizeStream("Oi!", "neutral")).rejects.toMatchObject({ reason: "account" } satisfies Partial<TtsError>);
  });

  it("returns null for caption-only lines without any request", async () => {
    const tts = new VoxtralTts(options());
    expect(await tts.synthesizeStream("🔥🔥🔥", "excited")).toBeNull();
    expect(requests).toHaveLength(0);
  });
});
