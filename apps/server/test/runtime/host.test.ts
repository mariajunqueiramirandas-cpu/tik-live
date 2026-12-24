import { describe, expect, it } from "bun:test";
import { ScriptedHost } from "../../src/runtime/brain/host";
import type { TurnRequest } from "../../src/runtime/brain/prompt";
import { persona } from "./helpers";

function turn(kind: TurnRequest["kind"]): TurnRequest {
  return {
    kind,
    items: [],
    segment: { id: "s1", title: "Abertura", minutes: 10, prompt: "Do the opening." },
    stats: { viewers: 10, likes: 100, uptimeMinutes: 5 },
    context: { head: "", history: [], room: "", brief: "" },
  } as unknown as TurnRequest;
}

async function collect(host: ScriptedHost, t: TurnRequest): Promise<string[]> {
  const lines: string[] = [];
  for await (const u of host.generate(t)) {
    lines.push(u.text);
  }
  return lines;
}

describe("ScriptedHost", () => {
  it("greets on opening", async () => {
    const host = new ScriptedHost(persona);
    const lines = await collect(host, turn("opening"));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0]).toContain(persona.name);
  });

  it("announces segment changes", async () => {
    const host = new ScriptedHost(persona);
    const lines = await collect(host, turn("segment_change"));
    expect(lines.length).toBeGreaterThan(0);
  });

  it("responds to milestones", async () => {
    const host = new ScriptedHost(persona);
    const lines = await collect(host, turn("milestone"));
    expect(lines.length).toBeGreaterThan(0);
  });

  it("responds to game turns", async () => {
    const host = new ScriptedHost(persona);
    const lines = await collect(host, turn("game"));
    expect(lines.length).toBeGreaterThan(0);
  });

  it("responds to filler turns", async () => {
    const host = new ScriptedHost(persona);
    const lines = await collect(host, turn("filler"));
    expect(lines.length).toBeGreaterThan(0);
  });

  it("has a name", () => {
    const host = new ScriptedHost(persona);
    expect(host.name).toBe("scripted");
  });
});
