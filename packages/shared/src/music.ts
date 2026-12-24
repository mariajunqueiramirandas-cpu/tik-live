/** Short sounds for show moments. The stage synthesizes them; no samples. */
export const SOUNDS = ["pop", "chime", "whoosh", "tick", "start", "reveal", "win", "fail", "fanfare", "drumroll", "applause", "levelup", "airhorn", "hitmarker", "sticker", "shiny", "foil", "golden", "takeover"] as const;

/**
 * A gift's own sound, by diamonds (ADR-0052): each class of sticker lands
 * with a heavier hit and rings longer. The tiers are the stage's
 * (`giftTier` in packages/engine/src/stage/stickers.ts).
 */
export function giftSound(diamonds: number): Sound {
  if (diamonds >= 5_000) return "takeover";
  if (diamonds >= 1_000) return "golden";
  if (diamonds >= 100) return "foil";
  return diamonds >= 10 ? "shiny" : "sticker";
}
export type Sound = (typeof SOUNDS)[number];
