import { readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * TikTok LIVE Studio keeps its saved state, scenes included, in
 * `%APPDATA%\TikTok LIVE Studio\TTStore\services.json`. It reads the file once
 * when it starts and writes its whole in-memory state back over it later.
 * This module only reads it: Studio owns its scenes.
 */
export function findDefaultTTStoreDir(customDir?: string | null): string | null {
  if (customDir !== undefined) return customDir;
  if (process.env.TIKTOK_LIVE_STUDIO_STORE_DIR) return process.env.TIKTOK_LIVE_STUDIO_STORE_DIR;
  if (process.env.APPDATA) return path.join(process.env.APPDATA, "TikTok LIVE Studio", "TTStore");
  return null;
}

/** A stage link's path: `/s/<stage key>`. */
const STAGE_PATH = /\/s\/[A-Za-z0-9_-]{16,64}/;

type SourceData = Record<string, unknown> & { type?: unknown; name?: unknown; payload?: unknown };

interface TTStoreServicesShape {
  UserService?: { state?: { userInfo?: { username?: string; display_id?: string } } };
  AccountService?: { state?: { accountList?: Array<{ displayId?: string }> } };
  SourceService?: {
    state?: {
      currentScene?: string;
      currentSceneNew?: string;
      sceneSource?: Record<string, { order?: string[]; data?: Record<string, SourceData>; theme?: string }>;
    };
  };
}

export interface LocalTikTokStore {
  tiktokUsername: string | null;
  /** Some scene has a Browser Source showing a stage link. */
  stageInjected: boolean;
  /** That source's URL, so a rotated stage key shows as stale. */
  stageSourceUrl: string | null;
}

const EMPTY_STORE: LocalTikTokStore = { tiktokUsername: null, stageInjected: false, stageSourceUrl: null };

function rootOf(parsed: TTStoreServicesShape & { services?: TTStoreServicesShape }): TTStoreServicesShape {
  return parsed.services ?? parsed;
}

function urlOf(source: SourceData | undefined): string {
  const url = (source?.payload as { url?: unknown } | undefined)?.url;
  return typeof url === "string" ? url : "";
}

let cache: { file: string; stamp: string; value: LocalTikTokStore } | null = null;

/** The logged-in account and our stage source, read from Studio's saved state (cached until the file changes). */
export function readLocalTikTokStore(customDir?: string | null): LocalTikTokStore {
  const dir = findDefaultTTStoreDir(customDir);
  if (!dir) return EMPTY_STORE;
  const file = path.join(dir, "services.json");
  let stamp: string;
  try {
    const stat = statSync(file);
    stamp = `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return EMPTY_STORE;
  }
  if (cache && cache.file === file && cache.stamp === stamp) return cache.value;

  let value: LocalTikTokStore = EMPTY_STORE;
  try {
    const root = rootOf(JSON.parse(readFileSync(file, "utf8")) as TTStoreServicesShape);
    const userInfo = root.UserService?.state?.userInfo;
    const accountDisplayId = root.AccountService?.state?.accountList?.[0]?.displayId;
    let tiktokUsername: string | null =
      (typeof userInfo?.username === "string" && userInfo.username.trim()) ||
      (typeof userInfo?.display_id === "string" && userInfo.display_id.trim()) ||
      (typeof accountDisplayId === "string" && accountDisplayId.trim()) ||
      null;

    // The current scene's stage source wins: that's the one the live shows.
    const state = root.SourceService?.state;
    const currentId = state?.currentSceneNew || state?.currentScene;
    const scenes = Object.entries(state?.sceneSource ?? {}).sort(([a], [b]) => Number(b === currentId) - Number(a === currentId));
    let stageSourceUrl: string | null = null;
    for (const [, sceneEntry] of scenes) {
      for (const source of Object.values(sceneEntry?.data ?? {})) {
        const url = urlOf(source);
        if (!url) continue;
        if (STAGE_PATH.test(url) && !stageSourceUrl) stageSourceUrl = url;
        if (!tiktokUsername) {
          const match = url.match(/[?&]ttDisplayId=([A-Za-z0-9._-]+)/);
          if (match?.[1]) tiktokUsername = decodeURIComponent(match[1]);
        }
      }
    }
    value = { tiktokUsername, stageInjected: stageSourceUrl !== null, stageSourceUrl };
  } catch {
    value = EMPTY_STORE;
  }
  cache = { file, stamp, value };
  return value;
}
