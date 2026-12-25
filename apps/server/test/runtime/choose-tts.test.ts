import { describe, expect, it } from "bun:test";
import { PLANS, type VoiceSettings } from "@tik-live/shared";
import { ConfigError, testConfig } from "../../src/config";
import { chooseTts, effectiveProvider } from "../../src/runtime/voice/choose";
import { VoxtralTts } from "../../src/runtime/voice/voxtral";
import { ElevenLabsTts, NoTts, PocketTts } from "../../src/runtime/voice/tts";
import { VOXTRAL_VOICES, parseVoxtralVoices } from "../../src/voices/voxtral-voices";

const BIA = "voice_480";
const THEO = "voice_447";
const voxtral = { MISTRAL_API_KEY: "test-key" };
const pocket = { POCKET_TTS_URL: "http://lantern-tts:8793", POCKET_TTS_SECRET: "x".repeat(16) };
const voice = (provider: VoiceSettings["provider"], voiceId: string | null = null): VoiceSettings => ({ provider, voiceId });

describe("chooseTts", () => {
  it("speaks with the chosen Voxtral voice on plans with voice choice", () => {
    const config = testConfig({ ...voxtral, VOXTRAL_TTS_VOICES: `${BIA}=Gabriela, ${THEO}=Margaret` });
    const tts = chooseTts(voice("voxtral", THEO), PLANS.creator, config);
    expect(tts).toBeInstanceOf(VoxtralTts);
    expect((tts as VoxtralTts).voice).toBe(THEO);
  });

  it("uses the default Voxtral voice without a choice, on plans without choice, and for ids not on the list", () => {
    const config = testConfig(voxtral);
    expect((chooseTts(voice("voxtral"), PLANS.creator, config) as VoxtralTts).voice).toBe(BIA);
    expect((chooseTts(voice("voxtral", THEO), PLANS.free, config) as VoxtralTts).voice).toBe(BIA);
    expect((chooseTts(voice("voxtral", "unknown_voice"), PLANS.pro, config) as VoxtralTts).voice).toBe(BIA);
  });

  it("falls back to the server's default provider when the host's is gone, as the dashboard shows it", () => {
    const config = testConfig({ ...voxtral, ...pocket });
    expect(effectiveProvider(voice("elevenlabs", "some-eleven-voice"), config)).toBe("voxtral");
    expect((chooseTts(voice("elevenlabs", "some-eleven-voice"), PLANS.pro, config) as VoxtralTts).voice).toBe(BIA);
    expect(chooseTts(voice("pocket"), PLANS.pro, config)).toBeInstanceOf(PocketTts);
    expect(effectiveProvider(voice("voxtral"), testConfig(pocket))).toBe("pocket");
    expect(chooseTts(voice("voxtral"), PLANS.pro, testConfig())).toBeInstanceOf(NoTts);
  });

  it("keeps captions-only hosts silent and ElevenLabs as before", () => {
    expect(chooseTts(voice("none"), PLANS.pro, testConfig(voxtral))).toBeInstanceOf(NoTts);
    expect(chooseTts(voice("elevenlabs"), PLANS.pro, testConfig({ ELEVENLABS_API_KEY: "k" }))).toBeInstanceOf(NoTts);
    expect(chooseTts(voice("elevenlabs", "v1"), PLANS.pro, testConfig({ ELEVENLABS_API_KEY: "k" }))).toBeInstanceOf(ElevenLabsTts);
  });
});

describe("Voxtral voice config", () => {
  it("is on with a Mistral key, and first among the providers", () => {
    expect(testConfig()).toMatchObject({ voxtralEnabled: false, ttsEnabled: false, voiceProviders: [] });
    expect(testConfig({ ...voxtral, ...pocket, ELEVENLABS_API_KEY: "k" })).toMatchObject({
      voxtralEnabled: true,
      ttsEnabled: true,
      voiceProviders: ["voxtral", "elevenlabs", "pocket"],
      VOXTRAL_TTS_MODEL: "voxtral-mini-tts-3-1",
      VOXTRAL_TTS_VOICE: BIA,
      voxtralVoices: VOXTRAL_VOICES,
    });
  });

  it("takes a voice list of the operator's own, and its default must be on it", () => {
    const own = `${THEO}=Theo, custom_voice = Voz da Casa`;
    expect(testConfig({ ...voxtral, VOXTRAL_TTS_VOICES: own, VOXTRAL_TTS_VOICE: "custom_voice" }).voxtralVoices).toEqual([
      { id: THEO, name: "Theo", description: null, tags: [] },
      { id: "custom_voice", name: "Voz da Casa", description: null, tags: [] },
    ]);
    expect(() => testConfig({ ...voxtral, VOXTRAL_TTS_VOICES: own })).toThrow(/VOXTRAL_TTS_VOICE/);
    expect(() => testConfig({ VOXTRAL_TTS_VOICE: "invalid id!" })).toThrow(ConfigError);
  });

  it("explains a malformed voice list", () => {
    expect(parseVoxtralVoices("no-equals-sign")).toMatch(/is not id=Name/);
    expect(parseVoxtralVoices(" , ")).toBe("the list is empty");
    expect(() => testConfig({ VOXTRAL_TTS_VOICES: "no-equals" })).toThrow(ConfigError);
  });

  it("ships voices with ids, names and descriptions, the default first", () => {
    expect(VOXTRAL_VOICES[0]?.id).toBe(BIA);
    expect(new Set(VOXTRAL_VOICES.map((v) => v.id)).size).toBe(VOXTRAL_VOICES.length);
    for (const v of VOXTRAL_VOICES) {
      expect(v.id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(v.description?.length).toBeGreaterThan(10);
      expect(v.tags.length).toBe(3);
    }
  });
});
