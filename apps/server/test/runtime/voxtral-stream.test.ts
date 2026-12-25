import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { speakVoxtralStream, VOXTRAL_PCM_SAMPLE_RATE, VoxtralTts, type VoxtralTtsOptions } from "../../src/runtime/voice/voxtral";
import { TtsError } from "../../src/runtime/voice/tts";
import { fakeMp3 } from "../mp3-fixture";

const BIA = "voice_480";
const MP3_SECOND = fakeMp3(1);
const batchAudio = () => Response.json({ audio_data: Buffer.from(MP3_SECOND).toString("base64") });
/** 50 ms of 24 kHz mono float32 PCM. */
const CHUNK_BYTES = (VOXTRAL_PCM_SAMPLE_RATE * 4) / 20;
const pcmChunk = (fill: number) => new Uint8Array(CHUNK_BYTES).fill(fill);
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

describe("speakVoxtralStream", () => {
  it("requests PCM streaming and resolves with the first chunk before the stream ends", async () => {
    script = () => streamed([pcmChunk(1), pcmChunk(2), pcmChunk(3)], 50);
    const started = Date.now();
    const clip = await speakVoxtralStream(options(), "Oi, gente!", undefined);
    const firstMs = Date.now() - started;
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body).toMatchObject({ model: "voxtral-mini-tts-3-1", voice_id: BIA, response_format: "pcm", stream: true });
    expect(requests[0]!.auth).toBe("Bearer test-key");
    expect(clip.mime).toBe("audio/pcm");
    expect(clip.stream?.sampleRate).toBe(VOXTRAL_PCM_SAMPLE_RATE);
    expect(clip.data.length).toBe(CHUNK_BYTES);
    // First chunk arrived without waiting for the whole stream (3 chunks × 50 ms).
    expect(firstMs).toBeLessThan(140);

    const rest = await collect(clip.stream!.chunks);
    expect(rest).toHaveLength(3);
    expect(Buffer.concat(rest).length).toBe(CHUNK_BYTES * 3);
    await expect(clip.stream!.done).resolves.toBe(150); // 3 × 50 ms of PCM
  });

  it("yields the first chunk twice-safe: data equals the first streamed chunk", async () => {
    script = () => streamed([pcmChunk(7), pcmChunk(8)]);
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    expect(clip.data.equals(Buffer.from(pcmChunk(7)))).toBe(true);
    const all = await collect(clip.stream!.chunks);
    expect(all[0]!.equals(Buffer.from(pcmChunk(7)))).toBe(true);
    expect(all[1]!.equals(Buffer.from(pcmChunk(8)))).toBe(true);
  });

  it("handles SSE events split across TCP reads and CRLF line endings", async () => {
    const payload = audioEvent(pcmChunk(3)) + DONE;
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
    expect(all[0]!.length).toBe(CHUNK_BYTES);
    await expect(clip.stream!.done).resolves.toBe(50);
  });

  it("ignores non-audio events and stops at [DONE] without waiting for the connection to close", async () => {
    script = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(sse({ type: "speech.start" }) + audioEvent(pcmChunk(4)) + "data: [DONE]\n\n"));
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
            controller.enqueue(new TextEncoder().encode(audioEvent(pcmChunk(4)) + DONE));
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    const all = await collect(clip.stream!.chunks);
    expect(all).toHaveLength(1);
    await expect(clip.stream!.done).resolves.toBe(50);
  });

  it("rejects done when the stream breaks mid-line, after yielding what arrived", async () => {
    script = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder();
            controller.enqueue(encoder.encode(audioEvent(pcmChunk(5))));
            // Break after the first chunk has been delivered, like a real reset.
            setTimeout(() => controller.error(new Error("connection reset")), 20);
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    const clip = await speakVoxtralStream(options(), "Oi!", undefined);
    expect(clip.data.length).toBe(CHUNK_BYTES);
    await expect(collect(clip.stream!.chunks)).rejects.toThrow();
    await expect(clip.stream!.done).rejects.toThrow();
  });

  it("aborting the signal stops the stream", async () => {
    script = () => streamed([pcmChunk(1), pcmChunk(2)], 500);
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
    script = (req) => {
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
    script = (req) => {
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
