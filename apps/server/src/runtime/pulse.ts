import { estimateCostUsd } from "@tik-live/shared";
import { quantile } from "./latency";
import type { UsageReport } from "./usage";
import type { CueMeta } from "./voice/pipeline";

const CAP = 5_000;

export interface PulseSummary {
  /** Seconds from the moment the host decided what to say to the line airing. */
  lineAgeP50: number;
  lineAgeP90: number;
  /** Seconds from a viewer's message to the first line of its answer. */
  answerAgeP50: number;
  answerAgeP90: number;
  answers: number;
  /** Share of the lines, by what they were about (percent). */
  linesPct: Record<string, number>;
  /** Estimated AI spend (US cents), by who spent it. */
  centsBySource: Record<string, number>;
}

/**
 * How present the host was over one stream, and what each part of it cost
 * (ADR-0051): logged when the stream ends, so a change to how the host
 * behaves can be checked against a real LIVE and not just the simulation.
 */
export class StreamPulse {
  private lineAges: number[] = [];
  private answerAges: number[] = [];
  private lines: Record<string, number> = {};
  private cents: Record<string, number> = {};

  /** A line went on stage. */
  aired(meta: CueMeta | undefined, at: number): void {
    if (!meta || meta.startedAt === undefined) return;
    push(this.lineAges, at - meta.startedAt);
    if (meta.first && meta.turnKind === "react") push(this.answerAges, at - meta.originAt);
    this.lines[meta.turnKind] = (this.lines[meta.turnKind] ?? 0) + 1;
  }

  spent(report: UsageReport): void {
    const source = report.kind === "tts" ? "voice" : report.kind === "moderation" ? "moderation" : (report.source ?? "other");
    const usd = report.kind === "tts" ? (report.costUsd ?? 0) : estimateCostUsd(report.model, report);
    this.cents[source] = (this.cents[source] ?? 0) + usd * 100;
  }

  /** Returns the stream's summary and starts over, or null when the host never spoke. */
  drain(): PulseSummary | null {
    const { lineAges, answerAges, lines, cents } = this;
    this.lineAges = [];
    this.answerAges = [];
    this.lines = {};
    this.cents = {};
    const total = Object.values(lines).reduce((sum, n) => sum + n, 0);
    if (!total) return null;
    const seconds = (values: number[], q: number) => (values.length ? Math.round(quantile(values, q) / 100) / 10 : 0);
    return {
      lineAgeP50: seconds(lineAges, 0.5),
      lineAgeP90: seconds(lineAges, 0.9),
      answerAgeP50: seconds(answerAges, 0.5),
      answerAgeP90: seconds(answerAges, 0.9),
      answers: answerAges.length,
      linesPct: Object.fromEntries(Object.entries(lines).map(([kind, n]) => [kind, Math.round((n / total) * 100)])),
      centsBySource: Object.fromEntries(Object.entries(cents).map(([source, value]) => [source, Math.round(value * 100) / 100])),
    };
  }
}

/** The newest samples of a long stream are plenty. */
function push(samples: number[], value: number): void {
  samples.push(value);
  if (samples.length > CAP) samples.shift();
}
