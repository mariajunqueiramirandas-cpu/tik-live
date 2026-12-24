import type { Mistral } from "@mistralai/mistralai";
import { describe, expect, it } from "bun:test";
import { safetySettingsSchema, type DjMood, type Persona } from "@tik-live/shared";
import { MistralHost } from "../../src/runtime/brain/host";
import { readMusicCall } from "../../src/runtime/brain/music-tool";
import type { TurnRequest } from "../../src/runtime/brain/prompt";
import { persona } from "./helpers";

const safety = safetySettingsSchema.parse({});
const turn = {
  kind: "filler",
  items: [],
  segment: { id: "s1", title: "Abertura", minutes: 10, prompt: "Do the opening." },
  stats: { viewers: 10, likes: 100, uptimeMinutes: 5 },
  context: { head: "", history: [], room: "", brief: "" },
} as unknown as TurnRequest;

/** Runs one turn against a client that says a line, then calls play_music with each of `calls`. */
async function play(host: Persona, calls: unknown[]) {
  const sent: Array<Record<string, unknown>> = [];
  const moods: DjMood[] = [];
  const lines: string[] = [];
  const client = {
    chat: {
      stream: async (request: Record<string, unknown>) => {
        sent.push(request);
        return (async function* () {
          yield { data: { choices: [{ delta: { content: "[excited] Segura essa batida!" } }] } };
          yield { data: { choices: [{ delta: { toolCalls: calls.map((args, i) => ({ id: `t${i}`, function: { name: "play_music", arguments: args } })) }, finishReason: "tool_calls" }] } };
        })();
      },
    },
  } as unknown as Mistral;
  const brain = new MistralHost({ client, persona: host, safety, model: "test", effort: "low" });
  for await (const u of brain.generate(turn, new AbortController().signal, { playMusic: (mood) => void moods.push(mood) })) lines.push(u.text);
  return { request: sent[0]!, moods, lines };
}

describe("the host's music tool", () => {
  it("asks the DJ for a mood, and only for one it knows", async () => {
    const { request, moods, lines } = await play(persona, ['{"mood":"hype"}', '{"mood":"sleepy"}', '{"mood":']);
    expect(lines).toEqual(["Segura essa batida!"]);
    expect(moods).toEqual(["hype"]);
    expect(request.tools).toMatchObject([{ function: { name: "play_music" } }]);
    expect(readMusicCall({ mood: "calm" })).toBe("calm");
    expect(readMusicCall(null)).toBeNull();
  });

  it("isn't offered when the host may not pick music, or there's none", async () => {
    for (const sound of [{ music: false, effects: true }, { music: true, effects: true, dj: false }]) {
      expect((await play({ ...persona, sound }, [])).request).not.toHaveProperty("tools");
    }
  });
});
