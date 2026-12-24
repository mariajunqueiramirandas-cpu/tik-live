/**
 * List prices used to estimate AI spend (USD per million tokens). Estimates
 * only: they power budgets and the owner's cost view, not billing.
 */
export interface ModelPrice {
  input: number;
  output: number;
  /** Cached input bills at 10% of the input price (Mistral prompt caching). */
  cacheRead: number;
  /** Mistral has no cache-write premium: fresh input bills at the standard rate. */
  cacheWrite: number;
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  "mistral-5-flash": { input: 0.5, output: 1.5, cacheRead: 0.05, cacheWrite: 0.5 },
  "mistral-5-nano": { input: 0.1, output: 0.3, cacheRead: 0.01, cacheWrite: 0.1 },
  "mistral-large-latest": { input: 2, output: 6, cacheRead: 0.2, cacheWrite: 2 },
  "mistral-medium-latest": { input: 0.4, output: 1.2, cacheRead: 0.04, cacheWrite: 0.4 },
  "mistral-small-latest": { input: 0.1, output: 0.3, cacheRead: 0.01, cacheWrite: 0.1 },
};

export interface TokenUsage {
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}

/**
 * Text-to-speech list prices on the Mistral API, in USD per million UTF-8 bytes of
 * input (direction tags included). Voxtral bills bytes, so accented
 * Portuguese costs a little more per character than ASCII.
 */
export const TTS_PRICES: Record<string, number> = {
  "voxtral-mini-tts-3-1": 16,
  "voxtral-mini-tts-3-0": 16,
  "voxtral-4b-tts-2603": 16,
};

/** Unknown models are priced like the dearest Voxtral model, so budgets err on the safe side. */
export function estimateTtsCostUsd(model: string, inputBytes: number): number {
  return (inputBytes * (TTS_PRICES[model] ?? 16)) / 1_000_000;
}

export function estimateCostUsd(model: string, usage: TokenUsage): number {
  const price = MODEL_PRICES[model] ?? MODEL_PRICES["mistral-5-nano"]!;
  return (
    (usage.inputTokens * price.input +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite +
      usage.outputTokens * price.output) /
    1_000_000
  );
}
