import { describe, expect, it } from "bun:test";
import { AudioStore } from "../../src/runtime/audio-store";

const chunk = (n: number) => Buffer.from([n, n, n]);

describe("AudioStore progressive clips", () => {
  it("streams chunks in order to a reader, waiting while synthesis runs", async () => {
    const store = new AudioStore();
    store.openStream("c1", "cue1", "audio/pcm", 24_000);
    const reader = store.createStreamReader("c1", "cue1")!;
    expect(reader.sampleRate).toBe(24_000);

    store.writeChunk("cue1", chunk(1));
    expect(await reader.read()).toEqual(chunk(1));

    // No chunk yet and not closed: read waits for the next write.
    let settled = false;
    const pending = reader.read().then((value) => {
      settled = true;
      return value;
    });
    await Bun.sleep(10);
    expect(settled).toBe(false);
    store.writeChunk("cue1", chunk(2));
    expect(await pending).toEqual(chunk(2));

    store.closeStream("cue1");
    expect(await reader.read()).toBeNull();
    expect(reader.failed()).toBe(false);
    store.close();
  });

  it("lets a late reader drain every chunk from the start", async () => {
    const store = new AudioStore();
    store.openStream("c1", "cue1", "audio/pcm", 24_000);
    store.writeChunk("cue1", chunk(1));
    store.writeChunk("cue1", chunk(2));
    store.closeStream("cue1");
    const late = store.createStreamReader("c1", "cue1")!;
    expect(await late.read()).toEqual(chunk(1));
    expect(await late.read()).toEqual(chunk(2));
    expect(await late.read()).toBeNull();
    store.close();
  });

  it("supports several readers on the same stream", async () => {
    const store = new AudioStore();
    store.openStream("c1", "cue1", "audio/pcm", 24_000);
    const a = store.createStreamReader("c1", "cue1")!;
    const b = store.createStreamReader("c1", "cue1")!;
    store.writeChunk("cue1", chunk(9));
    store.closeStream("cue1");
    expect(await a.read()).toEqual(chunk(9));
    expect(await b.read()).toEqual(chunk(9));
    expect(await a.read()).toBeNull();
    expect(await b.read()).toBeNull();
    store.close();
  });

  it("marks a broken stream as failed once drained", async () => {
    const store = new AudioStore();
    store.openStream("c1", "cue1", "audio/pcm", 24_000);
    const reader = store.createStreamReader("c1", "cue1")!;
    store.writeChunk("cue1", chunk(1));
    store.closeStream("cue1", new Error("reset"));
    expect(await reader.read()).toEqual(chunk(1));
    expect(await reader.read()).toBeNull();
    expect(reader.failed()).toBe(true);
    store.close();
  });

  it("openStream is idempotent and has() sees progressive clips", async () => {
    const store = new AudioStore();
    expect(store.has("c1", "cue1")).toBe(false);
    store.openStream("c1", "cue1", "audio/pcm", 24_000);
    store.openStream("c1", "cue1", "audio/pcm", 48_000); // ignored: already open
    expect(store.has("c1", "cue1")).toBe(true);
    expect(store.createStreamReader("c1", "cue1")!.sampleRate).toBe(24_000);
    // Wrong channel never sees it.
    expect(store.has("c2", "cue1")).toBe(false);
    expect(store.createStreamReader("c2", "cue1")).toBeNull();
    store.close();
  });

  it("wakes readers waiting on a stream that gets evicted or closed", async () => {
    const store = new AudioStore();
    store.openStream("c1", "cue1", "audio/pcm", 24_000);
    const reader = store.createStreamReader("c1", "cue1")!;
    const pending = reader.read();
    store.close();
    expect(await pending).toBeNull();
  });

  it("keeps batch clips working next to progressive ones", async () => {
    const store = new AudioStore();
    store.put("c1", "batch", { mime: "audio/mpeg", data: Buffer.from([1, 2, 3]), durationMs: 100 });
    store.openStream("c1", "live", "audio/pcm", 24_000);
    expect(store.get("c1", "batch")!.data).toEqual(Buffer.from([1, 2, 3]));
    expect(store.createStreamReader("c1", "batch")).toBeNull();
    expect(store.createStreamReader("c1", "live")).not.toBeNull();
    expect(store.get("c1", "live")).toBeUndefined();
    store.close();
  });
});
