import { TIER_DIAMONDS, type Hit, type Side, type Tier } from "./types";

/**
 * Which side a gift is on: hearts help, everything else hurts. One rule a
 * viewer can keep in their head, and it covers gifts nobody listed: TikTok
 * has hundreds, they change every month, and their names arrive in English
 * or in Portuguese ("Finger Heart", "Coração com os dedos").
 */
const HEART = /heart|hearts|cora[cç][aã]o|cora[cç][oõ]es|\blove|\bamor|❤|💖|🫶/i;

export function giftSide(giftName: string): Side {
  return HEART.test(giftName) ? "help" : "hurt";
}

/** The tier and strength of so many diamonds. A combo counts as one gift of its total. */
export function giftPower(diamonds: number): { tier: Tier; power: number } {
  let tier = 0;
  while (tier < 4 && diamonds >= (TIER_DIAMONDS[tier + 1] as number)) tier += 1;
  const from = TIER_DIAMONDS[tier] as number;
  const next = TIER_DIAMONDS[tier + 1];
  const power = next !== undefined ? 1 + 0.5 * Math.min(1, (diamonds - from) / (next - from)) : 1 + Math.min(1.5, (1.5 * (diamonds - from)) / 4_800);
  return { tier: tier as Tier, power: Math.max(1, power) };
}

export function giftHit(giftName: string, diamonds: number, by: string): Hit {
  return { side: giftSide(giftName), ...giftPower(diamonds), by };
}
