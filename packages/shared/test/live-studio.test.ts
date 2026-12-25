import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fitLiveStudioProbe, LIVE_STUDIO_ACTIONS, LIVE_STUDIO_SUBPROTOCOL, type LiveStudioProbe } from "../src/broadcast";
import {
  AUTH_REQUIRED_DETAIL,
  isTcpPortOpen,
  LocalLiveStudioController,
  readLocalTikTokStore,
  type LiveStudioTimings,
  type StudioSystem,
} from "../src/live-studio";
import { MockLiveStudio } from "./mock-live-studio";

const FAST: Partial<LiveStudioTimings> = { firstSnapshotMs: 1_500, startWaitMs: 1_000, stopWaitMs: 500, launchMs: 2_000 };

/** A PC where Studio may or may not be running, and nothing gets launched for real. */
function fakeSystem(overrides: Partial<StudioSystem> & { running?: boolean } = {}): StudioSystem & { launched: string[]; running: boolean } {
  const system = {
    launched: [] as string[],
    running: overrides.running ?? false,
    isStudioRunning: async () => system.running,
    studioPorts: overrides.studioPorts ?? (async () => []),
    isPortOpen: overrides.isPortOpen ?? ((host: string, port: number) => isTcpPortOpen(host, port)),
    launch(executablePath: string) {
      system.launched.push(executablePath);
    },
  };
  return system;
}

const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});

function studio(): MockLiveStudio {
  const mock = new MockLiveStudio();
  cleanup.push(() => mock.stop());
  return mock;
}

function controllerFor(
  mock: MockLiveStudio | null,
  options: { system?: StudioSystem; timings?: Partial<LiveStudioTimings>; ports?: number[]; ttStoreDir?: string | null } = {},
): LocalLiveStudioController {
  const controller = new LocalLiveStudioController({
    ports: options.ports ?? (mock ? [mock.port] : []),
    executablePath: "C:\\Program Files\\TikTok LIVE Studio\\1.38.0\\TikTok LIVE Studio.exe",
    ttStoreDir: options.ttStoreDir ?? null,
    system: options.system ?? fakeSystem(),
    timings: { ...FAST, ...options.timings },
  });
  cleanup.push(() => controller.close());
  return controller;
}

describe("LocalLiveStudioController", () => {
  it("reads Studio's state and runs every command over one socket", async () => {
    const mock = studio();
    const controller = controllerFor(mock);

    const probe = await controller.probe();
    expect(probe).toMatchObject({ connected: true, running: true, streamStatus: "stopped", scene: "Cena 1", highlightAble: true });
    expect(probe.vibeList).toEqual(mock.state.vibes);

    expect(await controller.start()).toEqual({ ok: true, detail: "Transmitindo pelo TikTok LIVE Studio" });
    expect((await controller.probe()).streamStatus).toBe("live");
    // Already live: start doesn't press the toggle again.
    expect((await controller.start()).ok).toBe(true);

    expect((await controller.highlight()).ok).toBe(true);
    expect((await controller.toggleRecording()).ok).toBe(true);
    expect((await controller.probe()).recording).toBe(true);
    expect((await controller.switchScene("Câmera em tela cheia")).ok).toBe(true);
    expect((await controller.probe()).scene).toBe("Câmera em tela cheia");
    expect((await controller.toggleSource("src-2")).ok).toBe(true);
    expect((await controller.triggerVibe("Vitória!")).ok).toBe(true);
    expect((await controller.probe()).playingVibe).toBe("vibe-win");
    expect((await controller.stop()).ok).toBe(true);
    expect((await controller.probe()).streamStatus).toBe("stopped");

    expect(mock.connections).toBe(1);
    expect(mock.actions.filter((a) => a.action === LIVE_STUDIO_ACTIONS.liveStartEnd)).toHaveLength(2);
  });

  it("sends the camera effect category by name, even when given its key", async () => {
    const mock = studio();
    const controller = controllerFor(mock);
    expect((await controller.setCameraEffect({ cameraEffectType: "popular", cameraEffectId: "fx-1" })).ok).toBe(true);
    expect(mock.actions.at(-1)?.payload).toEqual({ settings: { cameraSource: "default", cameraEffectType: "Populares", cameraEffectId: "fx-1" } });
    expect((await controller.setCameraEffect({ cameraEffectType: "nope", cameraEffectId: "fx-1" })).ok).toBe(false);
  });

  it("only toggles sources of the current scene", async () => {
    const mock = studio();
    const controller = controllerFor(mock);
    const result = await controller.toggleSource("src-2", "Câmera em tela cheia");
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("cena atual");
    expect(mock.actions).toHaveLength(0);
  });

  it("refuses a highlight while Studio doesn't allow one", async () => {
    const mock = studio();
    mock.state.highlight_able = false;
    const controller = controllerFor(mock);
    expect((await controller.highlight()).detail).toContain("live no ar");
    expect(mock.actions).toHaveLength(0);
  });

  it("re-joins by leaving first, so Studio never runs an action twice, and recovers pushes another client stopped", async () => {
    const mock = studio();
    const controller = controllerFor(mock, { timings: { rejoinMs: 50 } });
    expect((await controller.probe()).scene).toBe("Cena 1");

    // Another client (a Stream Deck) comes and goes: Studio stops pushing changes to everyone.
    const other = new WebSocket(`ws://127.0.0.1:${mock.port}/socket.io/?EIO=4&transport=websocket`, [LIVE_STUDIO_SUBPROTOCOL]);
    await new Promise<void>((resolve) => other.addEventListener("open", () => resolve()));
    other.send("40");
    other.send('42["stream_deck/join_room"]');
    await Bun.sleep(50);
    other.close();
    await Bun.sleep(100);
    mock.change({ scene: "Câmera em tela cheia" });
    expect(mock.listening).toBe(false);

    await Bun.sleep(60);
    expect((await controller.probe()).scene).toBe("Câmera em tela cheia");
    expect(mock.listening).toBe(true);

    await Bun.sleep(60);
    await controller.probe();
    expect((await controller.switchScene("Cena 1")).ok).toBe(true);
    expect(mock.actions.filter((a) => a.action === LIVE_STUDIO_ACTIONS.scene)).toHaveLength(1);
  });

  it("waits out Studio's empty snapshots while it starts up", async () => {
    const mock = studio();
    mock.emptySnapshots = 1;
    const controller = controllerFor(mock, { timings: { firstSnapshotMs: 2_500 } });
    expect((await controller.probe()).connected).toBe(true);
  });

  it("says when Studio refuses the connection, and doesn't try to open it again", async () => {
    const mock = studio();
    mock.authRequired = true;
    const system = fakeSystem();
    const controller = controllerFor(mock, { system });
    const probe = await controller.probe();
    expect(probe).toMatchObject({ connected: false, running: true, authRequired: true });
    expect(await controller.start()).toEqual({ ok: false, detail: AUTH_REQUIRED_DETAIL });
    expect(system.launched).toEqual([]);
  });

  it("finds Studio on a port outside its usual list", async () => {
    const mock = studio();
    const controller = controllerFor(mock, { ports: [1], system: fakeSystem({ studioPorts: async () => [mock.port] }) });
    expect(await controller.probe()).toMatchObject({ connected: true, port: mock.port });
  });

  it("doesn't open a second Studio while one is running but not answering, nor call its live ended", async () => {
    const mock = studio();
    mock.mainPage = false;
    const system = fakeSystem();
    const controller = controllerFor(mock, { system });
    expect(await controller.probe()).toMatchObject({ connected: false, running: true });
    expect((await controller.launch()).ok).toBe(false);
    expect(system.launched).toEqual([]);
    const stopped = await controller.stop();
    expect(stopped.ok).toBe(false);
    expect(mock.actions).toHaveLength(0);
  }, 15_000);

  it("opens Studio only when it isn't running, and calls a closed Studio's live ended", async () => {
    const system = fakeSystem({ running: false });
    const controller = controllerFor(null, { system });
    expect(await controller.probe()).toMatchObject({ connected: false, running: false });
    expect(await controller.stop()).toEqual({ ok: true, detail: "Desligada" });
    await controller.launch();
    expect(system.launched).toHaveLength(1);
  });

  it("presses start once when Studio accepts it but the live is slow, and lets a stop cancel the wait", async () => {
    const mock = studio();
    mock.liveStart = "never";
    const controller = controllerFor(mock, { timings: { startWaitMs: 5_000 } });
    const starting = controller.start();
    await Bun.sleep(300);
    const stopping = controller.stop();
    const started = await starting;
    expect(started.ok).toBe(false);
    expect(started.detail).toContain("cancelado");
    expect((await stopping).ok).toBe(true);
    expect(mock.actions.filter((a) => a.action === LIVE_STUDIO_ACTIONS.liveStartEnd)).toHaveLength(1);
  });

  it("reports a live that starts a little after the press", async () => {
    const mock = studio();
    mock.liveStart = 300;
    const controller = controllerFor(mock);
    expect((await controller.start()).ok).toBe(true);
    expect(mock.actions.filter((a) => a.action === LIVE_STUDIO_ACTIONS.liveStartEnd)).toHaveLength(1);
  });

  it("tells the agent when Studio's state changes", async () => {
    const mock = studio();
    const controller = controllerFor(mock);
    await controller.probe();
    let changes = 0;
    controller.onChange(() => {
      changes += 1;
    });
    mock.change({ recording: true });
    await Bun.sleep(50);
    expect(changes).toBeGreaterThan(0);
  });
});

describe("TikTok LIVE Studio scene file", () => {
  const sceneId = "f9d3a8fc-1463-47c7-91f5-e6441262639e";
  const stageUrl = "http://localhost:8080/s/abcdefgh12345678";
  const rotatedUrl = "http://localhost:8080/s/zyxwvuts87654321";

  function fixture(sceneSource: Record<string, unknown>, currentSceneNew = sceneId): string {
    const dir = mkdtempSync(path.join(tmpdir(), "lantern-ttstore-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const store = {
      UserService: { state: { userInfo: { username: "curiosabolha", display_id: "curiosabolha" } }, version: 1 },
      SourceService: {
        state: {
          currentSceneNew,
          scenes: [
            { id: sceneId, name: "Câmera em tela cheia" },
            { id: "other-scene", name: "Só bate-papo" },
          ],
          sceneSource,
        },
        version: 1,
      },
    };
    writeFileSync(path.join(dir, "services.json"), JSON.stringify(store, null, 2), "utf8");
    return dir;
  }

  function browserSource(url: string, name = "Vincular"): Record<string, unknown> {
    return { id: "src-stage", name, type: "browser", visible: true, payload: { url, cx: 1080, cy: 1920, enableAudio: true } };
  }

  it("reports the logged-in account and no stage source when the scenes have none", () => {
    const dir = fixture({
      [sceneId]: {
        order: ["src-1"],
        data: {
          "src-1": { id: "src-1", name: "Adesivo", type: "rankingSticker", visible: true },
          mine: browserSource("https://linktr.ee/eu", "vincular minhas redes"),
        },
        theme: "Default",
      },
    });
    expect(readLocalTikTokStore(dir)).toEqual({ tiktokUsername: "curiosabolha", stageInjected: false, stageSourceUrl: null });
  });

  it("sees a stage Browser Source written by hand into Studio's scene file", () => {
    const dir = fixture({
      [sceneId]: {
        order: ["src-1", "src-stage"],
        data: {
          "src-1": { id: "src-1", name: "Adesivo", type: "rankingSticker", visible: true },
          "src-stage": browserSource(stageUrl),
        },
        theme: "Default",
      },
    });
    expect(readLocalTikTokStore(dir)).toEqual({ tiktokUsername: "curiosabolha", stageInjected: true, stageSourceUrl: stageUrl });
  });

  it("picks up a stage source Studio rewrote, once the file changes", () => {
    const dir = fixture({
      [sceneId]: {
        order: ["src-stage"],
        data: { "src-stage": browserSource(stageUrl) },
        theme: "Default",
      },
    });
    const file = path.join(dir, "services.json");
    expect(readLocalTikTokStore(dir).stageSourceUrl).toBe(stageUrl);

    const saved = JSON.parse(readFileSync(file, "utf8"));
    saved.SourceService.state.sceneSource[sceneId].data["src-stage"].payload.url = rotatedUrl;
    writeFileSync(file, JSON.stringify(saved, null, 2), "utf8");
    utimesSync(file, new Date("2026-01-02T00:00:00Z"), new Date("2026-01-02T00:00:00Z"));
    expect(readLocalTikTokStore(dir).stageSourceUrl).toBe(rotatedUrl);
  });

  it("reports the stage source of another scene when the current one has none", () => {
    const dir = fixture(
      {
        [sceneId]: { order: ["src-1"], data: { "src-1": { id: "src-1", name: "Adesivo", type: "rankingSticker", visible: true } }, theme: "Default" },
        "other-scene": { order: ["src-stage"], data: { "src-stage": browserSource(stageUrl) }, theme: "Default" },
      },
      "other-scene",
    );
    expect(readLocalTikTokStore(dir)).toMatchObject({ stageInjected: true, stageSourceUrl: stageUrl });
  });

  it("prefers the current scene's stage source over an older one", () => {
    const dir = fixture({
      [sceneId]: { order: ["src-stage"], data: { "src-stage": browserSource(stageUrl) }, theme: "Default" },
      "other-scene": { order: ["old-stage"], data: { "old-stage": browserSource(rotatedUrl) }, theme: "Default" },
    });
    expect(readLocalTikTokStore(dir).stageSourceUrl).toBe(stageUrl);
  });

  it("reports the logged-in account found on a stage link's ttDisplayId", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lantern-ttstore-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(
      path.join(dir, "services.json"),
      JSON.stringify({
        SourceService: {
          state: {
            currentSceneNew: sceneId,
            sceneSource: {
              [sceneId]: {
                order: ["src-stage"],
                data: { "src-stage": browserSource(`${stageUrl}?ttDisplayId=outrapessoa`) },
                theme: "Default",
              },
            },
          },
        },
      }),
      "utf8",
    );
    expect(readLocalTikTokStore(dir)).toEqual({ tiktokUsername: "outrapessoa", stageInjected: true, stageSourceUrl: `${stageUrl}?ttDisplayId=outrapessoa` });
  });

  it("returns an empty store when Studio has never run on this PC", () => {
    const dir = fixture({ [sceneId]: { order: [], data: {}, theme: "Default" } });
    rmSync(path.join(dir, "services.json"));
    expect(readLocalTikTokStore(dir)).toEqual({ tiktokUsername: null, stageInjected: false, stageSourceUrl: null });
    expect(readLocalTikTokStore(null)).toEqual({ tiktokUsername: null, stageInjected: false, stageSourceUrl: null });
  });
});

describe("fitLiveStudioProbe", () => {
  it("trims a big Studio setup to fit a bridge message", () => {
    const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i));
    const probe: LiveStudioProbe = {
      connected: true,
      port: 28189,
      streamStatus: "live",
      scene: "Cena 0",
      installed: true,
      executablePath: "C:\\Studio.exe",
      sceneList: many(80, (i) => `Cena ${i}`).map((name) => ({ name, sources: many(90, (j) => `fonte-${j}-${"x".repeat(40)}`).map((id) => ({ id, label: id, visible: true })) })),
      vibeList: many(70, (i) => `vibe-${i}`).map((id) => ({ id, name: id })),
      cameraEffects: {
        sources: [],
        types: [],
        categories: many(30, (i) => `cat-${i}`).map((key) => ({ key, name: key, effects: many(150, (j) => `fx-${j}`).map((id) => ({ id, label: id })) })),
      },
    };
    const fitted = fitLiveStudioProbe(probe);
    expect(JSON.stringify(fitted).length).toBeLessThan(12_500);
    expect(fitted.sceneList).toHaveLength(50);
    expect(fitted.sceneList?.[0]?.sources.length).toBeGreaterThan(0);
    expect(fitted.vibeList?.length).toBeGreaterThan(0);
  });
});
