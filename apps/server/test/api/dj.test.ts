import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DJ_CATALOG, djTrack, type ChannelDto, type RuntimeSnapshot } from "@tik-live/shared";
import { fakeMp3 } from "../mp3-fixture";
import { startTestServer, stageKeyFrom, type TestServer } from "../harness";

let server: TestServer;
let cacheDir: string;
const FAKE_MP3 = fakeMp3(40);
/** What's on disk: enough of each kind the tests ask for, and quick to write and measure. */
const STOCKED = [djTrack("werq")!, ...DJ_CATALOG.filter((t) => t.mood === "calm").slice(0, 4), ...DJ_CATALOG.filter((t) => t.style === "beats").slice(0, 4)];

beforeAll(async () => {
  // These tracks are already on disk, and nothing is fetched from the internet.
  cacheDir = await mkdtemp(path.join(tmpdir(), "dj-api-"));
  await Promise.all(STOCKED.map((track) => Bun.write(path.join(cacheDir, `${track.id}.mp3`), FAKE_MP3)));
  server = await startTestServer({ env: { DJ_CACHE_DIR: cacheDir } });
  await new Promise<void>((resolve) => {
    let left = STOCKED.length;
    server.deps.djCache.onChange(() => --left === 0 && resolve());
    server.deps.djCache.stock(STOCKED);
  });
});
afterAll(async () => {
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
});

async function newChannel(): Promise<ChannelDto> {
  return (await server.json<{ channel: ChannelDto }>("/api/channels", { method: "POST", user: "dj", json: { name: "DJ test" } })).body.channel;
}

describe("the automatic DJ", () => {
  it("serves catalog tracks to the channel's stages, with byte ranges", async () => {
    const channel = await newChannel();
    const key = stageKeyFrom(channel.stageUrl);
    const full = await server.api(`/api/stage/${key}/dj/werq`);
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/mpeg");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(FAKE_MP3);

    const part = await server.api(`/api/stage/${key}/dj/werq`, { headers: { range: "bytes=10-19" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 10-19/${FAKE_MP3.length}`);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(FAKE_MP3.slice(10, 20));

    const beyond = await server.api(`/api/stage/${key}/dj/werq`, { headers: { range: "bytes=9000000-" } });
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get("content-range")).toBe(`bytes */${FAKE_MP3.length}`);

    // Only catalog tracks, and only with a real stage key.
    expect((await server.api(`/api/stage/${key}/dj/not-a-track`)).status).toBe(404);
    expect((await server.api(`/api/stage/${key}/dj/..%2F..%2Fetc%2Fpasswd`)).status).toBe(404);
    expect((await server.api("/api/stage/AAAAAAAAAAAAAAAAAAAAAA/dj/werq")).status).toBe(404);
  });

  it("plays by itself from the start, follows the studio, and says what the stage hears", async () => {
    const channel = await newChannel();
    const key = stageKeyFrom(channel.stageUrl);
    const stage = await server.socket(`/ws/stage/${key}?role=program`);
    stage.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.t === "speak") stage.send({ v: 1, t: "spoken", id: message.id });
    });
    await stage.next((m) => m.t === "hello");
    const studio = await server.socket(`/ws/studio/${channel.id}`, "dj");
    await studio.next((m) => m.t === "snapshot");
    await server.json(`/api/channels/${channel.id}/start`, { method: "POST", user: "dj" });

    const playing = (m: any) => m.t === "dj" && m.track !== null;
    const first = await stage.next<{ track: { id: string; url: string; seconds: number }; next: string }>(playing);
    expect(first.track.url).toBe(`/api/stage/${key}/dj/${first.track.id}`);
    expect(first.track.seconds).toBeCloseTo(40, 0);
    expect(first.next).toStartWith(`/api/stage/${key}/dj/`);
    // The stage can fetch what it was told to play.
    expect((await server.api(first.track.url)).status).toBe(200);

    const report = (id: string, sound: string) => stage.send({ v: 1, t: "telemetry", fps: 60, frameP95: 4, quality: 0, dj: { id, sound } });
    report(first.track.id, "playing");
    const status = await studio.next<{ state: RuntimeSnapshot }>((m) => m.t === "patch" && m.state.dj?.sound === "playing");
    expect(status.state.dj).toMatchObject({ track: { id: first.track.id }, stock: { ready: STOCKED.length, total: DJ_CATALOG.length, error: null } });

    // A track the stage can't play makes way for the next by itself.
    report(first.track.id, "failed");
    const second = await stage.next<{ track: { id: string; url: string } }>(playing);
    expect(second.track.url).toBe(first.next);

    studio.send({ v: 1, t: "command", id: "s1", command: { kind: "dj_skip", mood: "calm" } });
    expect(await studio.next((m) => m.t === "ack" && m.id === "s1")).toMatchObject({ ok: true });
    const third = await stage.next<{ track: { id: string } }>(playing);
    expect(djTrack(third.track.id)?.mood).toBe("calm");

    const save = (sound: object) => server.json(`/api/channels/${channel.id}`, { method: "PATCH", user: "dj", json: { persona: { ...channel.persona, sound } } });
    expect((await save({ music: true, effects: true, styles: ["beats"] })).status).toBe(200);
    const fourth = await stage.next<{ track: { id: string } }>(playing);
    expect(djTrack(fourth.track.id)?.style).toBe("beats");

    // The volume (ADR-0071) reaches the stage at once, on the track that's playing.
    await save({ music: true, effects: true, styles: ["beats"], volume: 15 });
    expect(await stage.next<{ track: { id: string }; volume: number }>((m) => playing(m) && m.volume === 15)).toMatchObject({ track: { id: fourth.track.id } });

    await save({ music: true, effects: true, dj: false });
    await stage.next((m) => m.t === "dj" && m.track === null);
    studio.send({ v: 1, t: "command", id: "s2", command: { kind: "dj_skip" } });
    expect(await studio.next((m) => m.t === "ack" && m.id === "s2")).toMatchObject({ ok: false });

    await server.json(`/api/channels/${channel.id}/stop`, { method: "POST", user: "dj" });
    stage.close();
    studio.close();
  });
});
