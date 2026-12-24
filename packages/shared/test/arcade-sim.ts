/**
 * The arcade without a stage (ADR-0052): how long runs last and how often
 * they're lost, by game, mode and gifts.
 *
 *   bun packages/shared/test/arcade-sim.ts [--runs 40] [--game garcom]
 */
import { ARCADE_HZ, ARCADE_KINDS, BOT_MODES, hitArcade, newArcade, stepArcade, type ArcadeKind, type ArcadeState, type BotMode, type Hit } from "../src/arcade";

export interface RunResult {
  seconds: number;
  score: number;
}

/** Plays one run of `kind` in `mode`; `hits` is asked every tick what to throw at it. Stops at `cap` seconds. */
export function playRun(kind: ArcadeKind, mode: BotMode, seed: number, hits?: (t: number, s: ArcadeState) => Hit | null, cap = 900): RunResult {
  let s = newArcade(seed, kind);
  // The mood is drawn from the seed: look for one that starts the way we want.
  for (let i = 1; s.mode !== mode; i++) s = newArcade(seed + i * 7_919, kind);
  while (s.phase !== "over" && s.tick < cap * ARCADE_HZ) {
    stepArcade(s);
    const hit = s.phase === "play" ? hits?.((s.tick - s.startedAt) / ARCADE_HZ, s) : null;
    if (hit) hitArcade(s, hit);
  }
  return { seconds: (s.tick - s.startedAt) / ARCADE_HZ, score: s.score };
}

export function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

/** The share of runs that end within `within` seconds of one gift sent at `at`, less the share that would have ended anyway. */
export function deadliness(kind: ArcadeKind, mode: BotMode, hit: Hit, runs: number, at: number, within = 8): number {
  let alive = 0;
  let died = 0;
  for (let i = 0; i < runs; i++) {
    let sent = false;
    let seen = false;
    const result = playRun(kind, mode, i * 101 + 5, (t) => {
      if (sent || t < at) return null;
      sent = seen = true;
      return hit;
    }, at + within + 4);
    if (!seen) continue;
    alive += 1;
    if (result.seconds < at + within) died += 1;
  }
  return alive ? died / alive : 0;
}

if (import.meta.main) {
  const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  const runs = Number(arg("--runs") ?? 40);
  for (const kind of ARCADE_KINDS.filter((k) => !arg("--game") || k === arg("--game"))) {
    for (const mode of BOT_MODES) {
      const start = performance.now();
      const results = Array.from({ length: runs }, (_, i) => playRun(kind, mode, i * 101 + 5));
      const spent = (performance.now() - start) / results.reduce((sum, r) => sum + r.seconds, 0);
      const secs = results.map((r) => r.seconds);
      const scores = results.map((r) => r.score);
      const rate = (scores.reduce((a, b) => a + b, 0) / secs.reduce((a, b) => a + b, 0)) * 60;
      // Halfway through a typical run, when there's something to lose.
      const at = quantile(secs, 0.5) * 0.5;
      const hurt = ([0, 1, 2, 3, 4] as const).map((tier) => Math.round(100 * deadliness(kind, mode, { side: "hurt", tier, power: 1, by: "x" }, runs, at)));
      const none = Math.round(100 * deadliness(kind, mode, { side: "help", tier: 0, power: 1, by: "x" }, runs, at));
      console.log(
        `${kind.padEnd(9)} ${mode.padEnd(6)} s p10/50/90 ${[0.1, 0.5, 0.9].map((q) => Math.round(quantile(secs, q))).join("/").padEnd(12)} score p50 ${String(quantile(scores, 0.5)).padEnd(4)} /min ${rate.toFixed(1).padEnd(5)} dies in 8 s: none ${none}% tiers ${hurt.join(" ")}%  ${(spent).toFixed(2)} ms/s`,
      );
    }
  }
}
