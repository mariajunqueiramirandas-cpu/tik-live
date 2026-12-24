import { Hono } from "hono";
import { z } from "zod";
import type { AppDeps } from "../../deps";
import type { AppEnv } from "../env";
import { problem } from "../errors";
import { clientIp, requireUser } from "../middleware";
import { valid } from "../validate";

export function billingWebhookRoutes(deps: AppDeps) {
  return new Hono<AppEnv>().post("/", async (c) => {
    const body = await c.req.text();
    if (body.length > 1_000_000) return problem(c, 413, "too_large", "Conteúdo grande demais.");
    const ok = await deps.billing.handleWebhook({
      signature: c.req.header("x-signature") ?? null,
      requestId: c.req.header("x-request-id") ?? null,
      query: new URL(c.req.url).searchParams,
      body,
    });
    if (!ok) return problem(c, 401, "bad_signature", "Assinatura inválida.");
    return c.json({ received: true });
  });
}

export function billingRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireUser(deps))
    .get("/", async (c) => c.json(await deps.billing.status(c.get("user").id)))
    .post("/checkout", valid("json", z.object({ plan: z.enum(["creator", "pro"]) })), async (c) => {
      const result = await deps.billing.checkout(c.get("user"), c.req.valid("json").plan, clientIp(c));
      return c.json(result);
    })
    .post("/cancel", async (c) => {
      await deps.billing.cancel(c.get("user"), clientIp(c));
      return c.json(await deps.billing.status(c.get("user").id));
    });
}

export function voiceRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireUser(deps))
    .get("/", async (c) => {
      const plan = await deps.entitlements.planFor(c.get("user").id);
      return c.json({
        enabled: deps.voices.enabled,
        providers: deps.voices.providers,
        canChoose: plan.limits.voices === "curated",
        defaultVoiceId: deps.config.DEFAULT_VOICE_ID ?? null,
        defaultPocketVoiceId: deps.config.pocketEnabled ? deps.config.POCKET_TTS_VOICE : null,
        defaultVoxtralVoiceId: deps.config.voxtralEnabled ? deps.config.VOXTRAL_TTS_VOICE : null,
        voices: await deps.voices.list(),
      });
    })
    .get("/pocket/:voice/sample", async (c) => {
      const voice = c.req.param("voice");
      if (voice.length > 64) return problem(c, 404, "voice_not_found", "Essa voz não existe.");
      const sample = await deps.voices.pocketSample(voice).catch((err: unknown) => {
        deps.log.warn("voice sample failed", err);
        return undefined;
      });
      if (sample === null) return problem(c, 404, "voice_not_found", "Essa voz não existe.");
      if (!sample) return problem(c, 503, "voice_unavailable", "O servidor de voz está ocupado. Tente de novo em instantes.");
      return c.body(new Uint8Array(sample.data), 200, { "content-type": sample.mime, "cache-control": "private, max-age=3600" });
    })
    .get("/voxtral/:voice/sample", async (c) => {
      const voice = c.req.param("voice");
      if (!deps.voices.hasVoxtralVoice(voice)) return problem(c, 404, "voice_not_found", "Essa voz não existe.");
      const sample = await deps.voices.voxtralSample(voice).catch((err: unknown) => {
        deps.log.warn("voice sample failed", err);
        return null;
      });
      if (!sample) return problem(c, 503, "voice_unavailable", "A voz não respondeu agora. Tente de novo em instantes.");
      return c.body(new Uint8Array(sample.data), 200, { "content-type": sample.mime, "cache-control": "private, max-age=3600" });
    });
}
