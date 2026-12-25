import { expect, it } from "bun:test";
import { createMistralClient } from "../../src/runtime/mistral";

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
