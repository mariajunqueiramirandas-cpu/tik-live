import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { ChannelDto } from "@tik-live/shared";
import { startTestServer, stageKeyFrom, type TestServer } from "../harness";

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer({});
});
afterAll(async () => {
  await server.close();
});

async function newChannel(): Promise<ChannelDto> {
  return (await server.json<{ channel: ChannelDto }>("/api/channels", { method: "POST", user: "audio", json: { name: "Audio test" } })).body.channel;
}

describe("stage speech audio route", () => {
  it("streams a progressive clip chunk by chunk with PCM headers", async () => {
    const channel = await newChannel();
    const key = stageKeyFrom(channel.stageUrl);
    const audio = server.deps.audio;
    audio.openStream(channel.id, "cue-stream", "audio/pcm", 24_000);

    // First chunk is already there; the second arrives while the response streams.
    audio.writeChunk("cue-stream", Buffer.from([1, 2, 3, 4]));
    const response = await server.api(`/api/stage/${key}/audio/cue-stream?stream=1`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/pcm");
    expect(response.headers.get("x-audio-sample-rate")).toBe("24000");

    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(Array.from(first.value!)).toEqual([1, 2, 3, 4]);

    // The route waits for the next chunk instead of ending the response.
    let secondSettled = false;
    const second = reader.read().then((result) => {
      secondSettled = true;
      return result;
    });
    await Bun.sleep(20);
    expect(secondSettled).toBe(false);
    audio.writeChunk("cue-stream", Buffer.from([5, 6]));
    const secondResult = await second;
    expect(Array.from(secondResult.value!)).toEqual([5, 6]);

    audio.closeStream("cue-stream");
    expect((await reader.read()).done).toBe(true);
  });

  it("lets a late stage drain a finished progressive clip from the start", async () => {
    const channel = await newChannel();
    const key = stageKeyFrom(channel.stageUrl);
    const audio = server.deps.audio;
    audio.openStream(channel.id, "cue-late", "audio/pcm", 24_000);
    audio.writeChunk("cue-late", Buffer.from([9, 9]));
    audio.writeChunk("cue-late", Buffer.from([8, 8]));
    audio.closeStream("cue-late");

    const response = await server.api(`/api/stage/${key}/audio/cue-late?stream=1`);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([9, 9, 8, 8]));
  });

  it("still serves batch clips as complete files and 404s unknown cues", async () => {
    const channel = await newChannel();
    const key = stageKeyFrom(channel.stageUrl);
    server.deps.audio.put(channel.id, "cue-batch", { mime: "audio/mpeg", data: Buffer.from([7, 7, 7]), durationMs: 100 });

    const batch = await server.api(`/api/stage/${key}/audio/cue-batch`);
    expect(batch.status).toBe(200);
    expect(batch.headers.get("content-type")).toBe("audio/mpeg");
    expect(new Uint8Array(await batch.arrayBuffer())).toEqual(new Uint8Array([7, 7, 7]));

    expect((await server.api(`/api/stage/${key}/audio/nope`)).status).toBe(404);
    // A stage key from another channel can't read this channel's audio.
    const other = await newChannel();
    const otherKey = stageKeyFrom(other.stageUrl);
    expect((await server.api(`/api/stage/${otherKey}/audio/cue-batch`)).status).toBe(404);
  });
});
