import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { createLogger } from "../../src/log";
import { VOXTRAL_DIRECTIONS, VoxtralTts, voxtralInput, type VoxtralTtsOptions } from "../../src/runtime/voice/voxtral";
import { TtsError, type TtsProvider } from "../../src/runtime/voice/tts";
import { VOXTRAL_VOICES } from "../../src/voices/voxtral-voices";
import { VoiceCatalog } from "../../src/voices/catalog";

const BIA = "pt_br_female_casual";
/** One second of Voxtral's 128 kbps MP3. */
const MP3_SECOND = new Uint8Array(16_000);

/** A stand-in for Mistral's speech API: same route, shapes and statuses. Each test queues its answers. */
let mistral: ReturnType<typeof Bun.serve>;
const requests: Array<{ path: string; auth: string | null; title: string | null; body: Record<string, unknown> }> = [];
let answers: Array<() => Response | Promise<Response>> = [];
const audio = () => new Response(MP3_SECOND, { headers: { "content-type": "audio/mpeg" } });
const error = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ message }, { status, headers });

beforeAll(() => {
  mistral = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      requests.push({
        path: new URL(req.url).pathname,
        auth: req.headers.get("authorization"),
        title: req.headers.get("x-title"),
        body: (await req.json()) as Record<string, unknown>,
      });
      return (answers.shift() ?? audio)();
    },
  });
});
afterAll(() => mistral.stop(true));
beforeEach(() => {
  requests.length = 0;
  answers = [];
});

const options = (): VoxtralTtsOptions => ({
  apiKey: "test-key",
  baseUrl: `http://127.0.0.1:${mistral.port}`,
  model: "voxtral-mini-tts-3-1",
  voice: BIA,
  retryDelayMs: 0,
});

describe("voxtralInput", () => {
  it("puts the emotion's direction before the line, in words", () => {
    expect(voxtralInput("Valeu pelo leão, Ju! 🦁", "excited")).toBe("[excited] Valeu pelo leão, Ju!");
    expect(voxtralInput("São 21h30.", "neutral")).toBe("São vinte e uma e trinta.");
  });

  it("has nothing to say for a line of emoji", () => {
    expect(voxtralInput("🔥🔥🔥", "happy")).toBeNull();
  });

  it("only ever sends its own directions", () => {
    expect(voxtralInput("[whisper] te amo", "neutral")).toBe("whisper te amo");
  });
});

describe("VoxtralTts", () => {
  it("posts one line to Mistral's speech API", async () => {
    const tts = new VoxtralTts(options());
    const clip = await tts.synthesize("Oi, gente!", "happy");
    expect(clip).not.toBeNull();
    expect(clip!.mime).toBe("audio/mpeg");
    expect(requests).toHaveLength(1);
    expect(requests[0]!.path).toBe("/v1/audio/speech");
    expect(requests[0]!.auth).toBe("Bearer test-key");
    expect(requests[0]!.body).toMatchObject({
      model: "voxtral-mini-tts-3-1",
      voice: BIA,
      response_format: "mp3",
    });
    expect(requests[0]!.body.input).toContain("[cheerful]");
  });

  it("airs a caption-only line without a request", async () => {
    const tts = new VoxtralTts(options());
    const clip = await tts.synthesize("🔥🔥🔥", "excited");
    expect(clip).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it("retries once on a busy response", async () => {
    answers = [() => error(429, "busy"), audio];
    const tts = new VoxtralTts(options());
    const clip = await tts.synthesize("Oi!", "neutral");
    expect(clip).not.toBeNull();
    expect(requests).toHaveLength(2);
  });

  it("does not retry an account error", async () => {
    answers = [() => error(401, "bad key")];
    const tts = new VoxtralTts(options());
    await expect(tts.synthesize("Oi!", "neutral")).rejects.toMatchObject({ reason: "account" });
    expect(requests).toHaveLength(1);
  });

  it("does not retry a rejected line", async () => {
    answers = [() => error(400, "bad voice")];
    const tts = new VoxtralTts(options());
    await expect(tts.synthesize("Oi!", "neutral")).rejects.toMatchObject({ reason: "rejected" });
    expect(requests).toHaveLength(1);
  });

  it("estimates duration from the MP3 size", async () => {
    const tts = new VoxtralTts(options());
    const clip = await tts.synthesize("Oi!", "neutral");
    expect(clip!.durationMs).toBe(1000);
  });
});

describe("Voxtral voice catalog", () => {
  it("lists the built-in voices", () => {
    const catalog = new VoiceCatalog(undefined, createLogger("test"), fetch, null, {
      apiKey: "test-key",
      baseUrl: "http://localhost",
      model: "voxtral-mini-tts-3-1",
      voices: VOXTRAL_VOICES,
    });
    expect(catalog.providers).toEqual(["voxtral"]);
    expect(catalog.hasVoxtralVoice(BIA)).toBe(true);
    expect(catalog.hasVoxtralVoice("unknown")).toBe(false);
  });
});
