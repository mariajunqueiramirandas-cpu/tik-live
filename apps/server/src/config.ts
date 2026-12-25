import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_VOXTRAL_VOICE, VOXTRAL_VOICE_ID, VOXTRAL_VOICES, parseVoxtralVoices, type VoxtralVoice } from "./voices/voxtral-voices";

const bool = z
  .enum(["true", "false", "1", "0", "yes", "no", "on", "off"])
  .transform((value) => ["true", "1", "yes", "on"].includes(value));

const money = z.coerce.number().positive().max(1_000_000);

const DEV_SECRET = "dev-only-secret-change-me-dev-only-secret-change-me";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  /** True behind a reverse proxy that sets X-Forwarded-For (Caddy in deploy/compose.yaml). */
  TRUST_PROXY: bool.default(false),
  PORT: z.coerce.number().int().min(0).max(65535).default(8080),
  /** Where people reach the app; used for stage links, redirects and CSRF origin checks. */
  PUBLIC_URL: z.string().url().default("http://localhost:5173"),
  DATABASE_URL: z.string().default("pglite://.data/pglite"),
  APP_SECRET: z.string().min(32).default(DEV_SECRET),
  /** Built dashboard assets to serve. Unset in development (Vite serves them). */
  WEB_DIST: z.string().optional(),

  AUTH_MODE: z.enum(["dev", "clerk", "workos"]).default("dev"),
  DEV_GATE_PASSWORD: z.string().min(8).optional(),
  CLERK_SECRET_KEY: z.string().optional(),
  CLERK_PUBLISHABLE_KEY: z.string().optional(),
  /** Optional: Clerk user webhooks (user.updated, user.deleted) at /api/identity/clerk-webhook. */
  CLERK_WEBHOOK_SIGNING_SECRET: z.string().optional(),
  WORKOS_API_KEY: z.string().optional(),
  WORKOS_CLIENT_ID: z.string().optional(),
  WORKOS_COOKIE_PASSWORD: z.string().min(32).optional(),

  /** Mistral API key: hosts, moderator, chronicler and game writer run on Mistral 5 Nano. */
  MISTRAL_API_KEY: z.string().optional(),
  /** Mistral API root; point it at a proxy or a test server. */
  MISTRAL_BASE_URL: z.string().url().default("https://api.mistral.ai"),
  /** Deployment override for every plan's host model (ADR-0012); unset = each plan's own. */
  HOST_MODEL: z.string().optional(),
  /**
   * How long the host may think before it speaks. "low" is the least Mistral 5
   * Nano is listed as taking; "none" is for models that can turn it off (ADR-0066).
   */
  HOST_EFFORT: z.enum(["none", "low", "medium", "high"]).default("low"),
  /**
   * How far behind real time viewers watch the stream (TikTok LIVE is
   * usually a few seconds). Game rounds keep taking answers this long after
   * their timer runs out, and dead air after the host asks chat something
   * waits this much longer.
   */
  STREAM_DELAY_MS: z.coerce.number().int().min(0).max(30_000).default(5_000),
  /** The LLM moderator: viewers' words for the stage (nicknames, messages shown) and written game rounds. Without it those nicknames and messages are refused. */
  MODERATION_ENABLED: bool.default(true),
  /** Also has the moderator review every line the host says before it airs (ADR-0067). Needs MODERATION_ENABLED. */
  MODERATION_SPEECH: bool.default(false),
  /** Deployment override for every plan's moderator model; unset = each plan's own. */
  MODERATION_MODEL: z.string().optional(),
  /** Concurrent ElevenLabs requests across all hosts in this process (protects rate limits). */
  ELEVENLABS_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  MODERATION_FAIL_OPEN: bool.default(false),

  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_MODEL: z.string().default("eleven_flash_v2_5"),
  DEFAULT_VOICE_ID: z.string().optional(),

  /** Voxtral TTS voices through the Mistral API: on with MISTRAL_API_KEY, and then new hosts' default voice. */
  VOXTRAL_TTS_MODEL: z.string().min(1).max(100).default("voxtral-mini-tts-3-1"),
  /** The voice for plans without voice choice, and the dashboard's "Voz padrão": a Voxtral voice id. */
  VOXTRAL_TTS_VOICE: z.string().regex(VOXTRAL_VOICE_ID, "must be a Voxtral voice id (letters, digits, _ and -)").default(DEFAULT_VOXTRAL_VOICE),
  /** Replaces the built-in voices: comma-separated id=Name pairs, for voices you have the rights to. */
  VOXTRAL_TTS_VOICES: z.string().optional(),
  /** Concurrent requests to Mistral's speech API from this process. */
  VOXTRAL_TTS_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(8),

  /** Self-hosted Pocket TTS (services/tts, ADR-0021). On when both are set. */
  POCKET_TTS_URL: z.string().url().optional(),
  POCKET_TTS_SECRET: z.string().min(16).optional(),
  /** The voice for plans without voice choice, and the dashboard's "Default voice". */
  POCKET_TTS_VOICE: z.string().max(64).default("rafael"),
  /** Concurrent requests to the sidecar from this process; keep under its TTS_MAX_ACTIVE (16). */
  POCKET_TTS_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(8),

  EULER_API_KEY: z.string().optional(),

  MP_ACCESS_TOKEN: z.string().optional(),
  /** Alias for MP_ACCESS_TOKEN (the name used in this project's environment settings). */
  MP_PLATFORM_ACCESS_TOKEN: z.string().optional(),
  MP_WEBHOOK_SECRET: z.string().optional(),
  MP_PUBLIC_KEY: z.string().optional(),
  BILLING_CURRENCY: z.string().length(3).default("BRL"),
  PLAN_PRICE_CREATOR: money.default(49.9),
  PLAN_PRICE_PRO: money.default(149.9),

  BROADCAST_ENABLED: bool.default(false),
  BROADCASTER_URL: z.string().url().optional(),
  BROADCASTER_TOKEN: z.string().min(24).optional(),
  /** Origin the broadcaster uses to load stage pages, e.g. http://lantern-app:8080 inside compose. Defaults to PUBLIC_URL. */
  BROADCAST_STAGE_ORIGIN: z.string().url().optional(),
  /**
   * The cloud broadcast's video. 720p costs about one AVX2 core of software
   * rendering (ADR-0020); 1080p looks sharper and costs a little over twice
   * that, so size the broadcaster for it first.
   */
  BROADCAST_QUALITY: z.enum(["720p", "1080p"]).default("720p"),

  /**
   * Where the DJ keeps the tracks it fetched (ADR-0055), about 500 MB for the
   * whole catalog. Give it a folder that survives a deploy: with none, it's a
   * temporary one, and the music has to be fetched again every time.
   */
  DJ_CACHE_DIR: z.string().optional(),
  /** Off: the DJ plays only what's already in DJ_CACHE_DIR and fetches nothing (tests). */
  DJ_FETCH: bool.default(true),

  /**
   * The Windows build of the Local Bridge Agent (ADR-0047) the dashboard
   * hands out, stamped per download. Set in the app image; in development the
   * workspace build (`bun run build:bridge`) is used.
   */
  BRIDGE_EXE_PATH: z.string().optional(),

  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof envSchema>;

export interface AppConfig extends Env {
  isProduction: boolean;
  publicOrigin: string;
  billingEnabled: boolean;
  aiEnabled: boolean;
  ttsEnabled: boolean;
  pocketEnabled: boolean;
  voxtralEnabled: boolean;
  /** The Voxtral voices hosts may use: VOXTRAL_TTS_VOICES, or the built-in list. */
  voxtralVoices: VoxtralVoice[];
  /** The voice providers this server has, the default (for new hosts) first. */
  voiceProviders: Array<"voxtral" | "elevenlabs" | "pocket">;
}

export class ConfigError extends Error {}

/** Loads and validates configuration. Blank values count as unset. */
export function loadConfig(source: Record<string, string | undefined> = process.env, cwd = process.cwd()): AppConfig {
  if (source === process.env) {
    const envFile = path.join(cwd, ".env");
    if (existsSync(envFile)) process.loadEnvFile(envFile);
  }
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined && value.trim() !== ""));
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new ConfigError(`Invalid configuration: ${problems}`);
  }
  const env = parsed.data;
  env.MP_ACCESS_TOKEN ??= env.MP_PLATFORM_ACCESS_TOKEN;
  const isProduction = env.NODE_ENV === "production";

  if (isProduction && env.APP_SECRET === DEV_SECRET) {
    throw new ConfigError("APP_SECRET must be set to a random value of at least 32 characters in production");
  }
  // ADR-0018: never run the no-sign-in mode on a public production server without the gate.
  if (isProduction && env.AUTH_MODE === "dev" && !env.DEV_GATE_PASSWORD) {
    throw new ConfigError(
      "AUTH_MODE=dev has no sign-in. Set DEV_GATE_PASSWORD to protect this server, or configure Clerk/WorkOS",
    );
  }
  if (env.AUTH_MODE === "clerk" && !(env.CLERK_SECRET_KEY && env.CLERK_PUBLISHABLE_KEY)) {
    throw new ConfigError("AUTH_MODE=clerk requires CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY");
  }
  if (env.AUTH_MODE === "workos" && !(env.WORKOS_API_KEY && env.WORKOS_CLIENT_ID && env.WORKOS_COOKIE_PASSWORD)) {
    throw new ConfigError("AUTH_MODE=workos requires WORKOS_API_KEY, WORKOS_CLIENT_ID and WORKOS_COOKIE_PASSWORD");
  }
  if (Boolean(env.MP_ACCESS_TOKEN) !== Boolean(env.MP_WEBHOOK_SECRET)) {
    throw new ConfigError("Set both MP_ACCESS_TOKEN and MP_WEBHOOK_SECRET to enable billing, or neither");
  }
  if (env.POCKET_TTS_SECRET && !env.POCKET_TTS_URL) {
    throw new ConfigError("POCKET_TTS_SECRET requires POCKET_TTS_URL (the tts service, e.g. http://localhost:8793)");
  }
  const voxtralVoices = env.VOXTRAL_TTS_VOICES ? parseVoxtralVoices(env.VOXTRAL_TTS_VOICES) : VOXTRAL_VOICES;
  if (typeof voxtralVoices === "string") throw new ConfigError(`VOXTRAL_TTS_VOICES ${voxtralVoices}`);
  if (!voxtralVoices.some((voice) => voice.id === env.VOXTRAL_TTS_VOICE)) {
    throw new ConfigError(`VOXTRAL_TTS_VOICE ${env.VOXTRAL_TTS_VOICE} isn't one of the voices: add it to VOXTRAL_TTS_VOICES as id=Name`);
  }
  if (env.BROADCAST_ENABLED && !(env.BROADCASTER_URL && env.BROADCASTER_TOKEN)) {
    throw new ConfigError("BROADCAST_ENABLED requires BROADCASTER_URL and BROADCASTER_TOKEN");
  }

  const pocketEnabled = Boolean(env.POCKET_TTS_URL && env.POCKET_TTS_SECRET);
  const voxtralEnabled = Boolean(env.MISTRAL_API_KEY);
  const voiceProviders = [
    ...(voxtralEnabled ? (["voxtral"] as const) : []),
    ...(env.ELEVENLABS_API_KEY ? (["elevenlabs"] as const) : []),
    ...(pocketEnabled ? (["pocket"] as const) : []),
  ];
  return {
    ...env,
    isProduction,
    publicOrigin: new URL(env.PUBLIC_URL).origin,
    billingEnabled: Boolean(env.MP_ACCESS_TOKEN),
    aiEnabled: Boolean(env.MISTRAL_API_KEY),
    ttsEnabled: voiceProviders.length > 0,
    pocketEnabled,
    voxtralEnabled,
    voxtralVoices,
    voiceProviders,
  };
}

/** Configuration for tests: in-memory database, no external services. */
export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({ NODE_ENV: "test", DJ_FETCH: "false", DATABASE_URL: "pglite://memory", LOG_LEVEL: "error", ...overrides });
}
