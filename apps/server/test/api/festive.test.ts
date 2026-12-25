import { expect, it } from "bun:test";
import type { ChannelDto } from "@tik-live/shared";
import { stageKeyFrom, startTestServer } from "../harness";

it("dresses the stage up when the day comes, for late stages too, and takes it off with the switch or after Christmas", async () => {
  // 23:59 on the 23rd in São Paulo, on a server that's already running.
  let now = Date.parse("2026-12-24T02:59:00Z");
  const server = await startTestServer({ now: () => now });
  try {
    const user = "natal";
    const { channel } = (await server.json<{ channel: ChannelDto }>("/api/channels", { method: "POST", user, json: { name: "Natal", timezone: "America/Sao_Paulo" } })).body;
    const path = `/ws/stage/${stageKeyFrom(channel.stageUrl)}?role=preview`;
    const early = await server.socket(path);
    await early.next((m) => m.t === "hello");
    expect(await early.next((m) => m.t === "festive")).toMatchObject({ festive: null });
    now += 120_000;
    // The manager looks every few seconds.
    expect(await early.next((m) => m.t === "festive", 9_000)).toMatchObject({ festive: "natal" });
    const late = await server.socket(path);
    expect(await late.next((m) => m.t === "festive")).toMatchObject({ festive: "natal" });

    const save = (christmas: boolean) => server.json(`/api/channels/${channel.id}`, { method: "PATCH", user, json: { persona: { ...channel.persona, christmas } } });
    expect((await save(false)).status).toBe(200);
    expect(await late.next((m) => m.t === "festive" && m.festive === null)).toBeTruthy();
    const reconnected = await server.socket(path.replace("role=preview", "role=program"));
    expect(await reconnected.next((m) => m.t === "festive")).toMatchObject({ festive: null });
    now = Date.parse("2026-12-25T23:59:00Z");
    await save(true);
    expect(await reconnected.next((m) => m.t === "festive")).toMatchObject({ festive: "natal" });
    expect(await late.next((m) => m.t === "festive" && m.festive === "natal")).toBeTruthy();
    now = Date.parse("2026-12-26T03:00:00Z");
    expect(await late.next((m) => m.t === "festive" && m.festive === null, 9_000)).toBeTruthy();
  } finally {
    await server.close();
  }
}, 30_000);
