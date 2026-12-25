import type { Mistral } from "@mistralai/mistralai";
import { describe, expect, it } from "bun:test";
import { safetySettingsSchema } from "@tik-live/shared";
import { MistralChronicler } from "../../src/runtime/brain/chronicle";
import { MistralHost } from "../../src/runtime/brain/host";
import { ViewerMemory } from "../../src/runtime/brain/memory";
import type { TurnRequest } from "../../src/runtime/brain/prompt";
import { createMistralClient, withEffort, type ReasoningEffort } from "../../src/runtime/mistral";
import { persona } from "./helpers";

it("uses the configured Mistral endpoint and key for completions and streaming", async () => {
  const requests: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      requests.push(`${new URL(request.url).pathname} ${request.headers.get("authorization")}`);
      const { stream } = (await request.json()) as { stream?: boolean };
      const base = { id: "test", model: "test", created: 1 };
      if (stream) {
        const chunk = { ...base, choices: [{ index: 0, delta: { content: "Olá" }, finish_reason: "stop" }] };
        return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
      }
      return Response.json({ ...base, object: "chat.completion", usage: {}, choices: [{ index: 0, message: { role: "assistant", content: "Oi" }, finish_reason: "stop" }] });
    },
  });
  try {
    const { chat } = createMistralClient("test-key", server.url.origin);
    const request = { model: "test", messages: [{ role: "user" as const, content: "Oi" }] };
    expect((await chat.complete(request)).choices[0]?.message?.content).toBe("Oi");
    const chunks = [];
    for await (const event of await chat.stream(request)) chunks.push(event.data.choices[0]?.delta.content);
    expect(chunks).toEqual(["Olá"]);
    expect(requests).toEqual(["/v1/chat/completions Bearer test-key", "/v1/chat/completions Bearer test-key"]);
  } finally {
    server.stop(true);
  }
});

describe("a model that reasons", () => {
  const think = (text: string) => ({ type: "thinking", thinking: [{ type: "text", text }] });

  it("says the letters that arrive with the end of the thinking, and none of the thinking", async () => {
    const deltas: unknown[] = [[think("o Hugo mandou uma rosa")], [think(""), { type: "text", text: "H" }], "ugo Gonguet e vini, ", "valeu por desbloquear a novela!"];
    const sent: Array<Record<string, unknown>> = [];
    const client = {
      chat: {
        stream: async (request: Record<string, unknown>) => {
          sent.push(request);
          return (async function* () {
            for (const content of deltas) yield { data: { choices: [{ delta: { content } }] } };
          })();
        },
      },
    } as unknown as Mistral;
    const turn = {
      kind: "filler",
      items: [],
      segment: { id: "s1", title: "Abertura", minutes: 10, prompt: "Do the opening." },
      stats: { viewers: 10, likes: 100, uptimeMinutes: 5 },
      context: { head: "", history: [], room: "", brief: "" },
    } as unknown as TurnRequest;
    const host = new MistralHost({ client, persona, safety: safetySettingsSchema.parse({}), model: "reasons", effort: "low" });
    const lines: string[] = [];
    for await (const line of host.generate(turn, new AbortController().signal)) lines.push(line.text);
    expect(lines).toEqual(["Hugo Gonguet e vini, valeu por desbloquear a novela!"]);
    expect(sent[0]?.reasoningEffort).toBe("low");
  });

  it("still keeps the show's notes when the reply comes in chunks", async () => {
    const reply = JSON.stringify({ summary: "Hugo opened the soap opera.", notes: [], host_facts: [], ideas: [] });
    const client = { chat: { complete: async () => ({ choices: [{ message: { content: [think("hm"), { type: "text", text: reply }] } }] }) } } as unknown as Mistral;
    const chronicler = new MistralChronicler({ client, model: "reasons", memory: new ViewerMemory(), blocklist: () => [] });
    expect((await chronicler.update("", [])).summary).toBe("Hugo opened the soap opera.");
  });
});

describe("how long the model thinks", () => {
  const refusal = (statusCode: number, body: string) => Object.assign(new Error("API error"), { statusCode, body });

  function model(accepts: ReadonlyArray<ReasoningEffort | undefined>) {
    const tried: Array<ReasoningEffort | undefined> = [];
    const send = async ({ reasoningEffort }: { reasoningEffort?: ReasoningEffort }) => {
      tried.push(reasoningEffort);
      if (!accepts.includes(reasoningEffort)) throw refusal(400, '{"message":"reasoning_effort is not supported"}');
      return "ok";
    };
    return { tried, send };
  }

  it("turns thinking off where the model allows it", async () => {
    const { tried, send } = model(["none", "high"]);
    expect(await withEffort("can-stop", "none", send)).toBe("ok");
    expect(tried).toEqual(["none"]);
  });

  it("settles for the least the model takes, and remembers it", async () => {
    const { tried, send } = model(["low", "high"]);
    await withEffort("always-thinks", "none", send);
    await withEffort("always-thinks", "none", send);
    expect(tried).toEqual(["none", "low", "low"]);
  });

  it("goes without the setting rather than without a host", async () => {
    const { tried, send } = model([undefined]);
    expect(await withEffort("no-setting", "none", send)).toBe("ok");
    expect(tried).toEqual(["none", "low", undefined]);
  });

  it("passes every other error on", async () => {
    let calls = 0;
    const fail = (err: Error) => withEffort("down", "none", async () => { calls += 1; throw err; });
    await expect(fail(refusal(429, "reasoning tokens rate limited"))).rejects.toThrow("API error");
    await expect(fail(refusal(400, "context too long"))).rejects.toThrow("API error");
    expect(calls).toBe(2);
  });
});
