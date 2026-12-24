import type { Hit, Side, Tier } from "./types";

/**
 * The gift ladder (ADR-0053): the price of a gift says which side it's on,
 * and the sides take turns on the way up: 1 helps, 2 wrecks, 5 helps... TikTok
 * has hundreds of gifts and changes them every month, but they cluster on a
 * few prices, and the price is what a viewer sees before sending. Each step
 * sits on a price that has gifts in Brazil (December 2026), named after one
 * people know. The dearest gifts wreck.
 */
export interface GiftStep {
  price: number;
  side: Side;
  tier: Tier;
  /** The gift on the menu, in the app's Portuguese. */
  gift: string;
}

export const GIFT_LADDER: readonly GiftStep[] = [
  { price: 1, side: "help", tier: 0, gift: "Rosa" },
  { price: 2, side: "hurt", tier: 0, gift: "Pulseira" },
  { price: 5, side: "help", tier: 1, gift: "Coração" },
  { price: 10, side: "hurt", tier: 1, gift: "Banana" },
  { price: 20, side: "help", tier: 2, gift: "Perfume" },
  { price: 30, side: "hurt", tier: 2, gift: "Rosquinha" },
  { price: 99, side: "help", tier: 3, gift: "Coroinha" },
  { price: 199, side: "hurt", tier: 3, gift: "Óculos" },
  { price: 500, side: "help", tier: 4, gift: "Dinheiro" },
  { price: 1_000, side: "hurt", tier: 4, gift: "Galáxia" },
];

/** The step a gift of this price is on: the nearest one, and the dearer of the two when it's exactly halfway. */
export function giftStep(price: number): GiftStep {
  let best = GIFT_LADDER[0] as GiftStep;
  for (const step of GIFT_LADDER) if (Math.abs(price - step.price) <= Math.abs(price - best.price)) best = step;
  return best;
}

/**
 * What a gift does. One gift's price picks the side, so a combo never changes
 * sides halfway; the total climbs that side's steps, so ten roses do more
 * than one.
 */
export function giftHit(diamonds: number, count: number, by: string): Hit {
  const { side, price } = giftStep(diamonds / Math.max(1, count));
  const steps = GIFT_LADDER.filter((step) => step.side === side);
  let i = steps.findIndex((step) => step.price === price);
  while (i < steps.length - 1 && diamonds >= (steps[i + 1] as GiftStep).price) i += 1;
  const { tier, price: from } = steps[i] as GiftStep;
  const next = steps[i + 1]?.price;
  // Growing up to 1.5 on the way to the next step, and up to 2.5 past the last one.
  const over = next === undefined ? 1.5 * Math.min(1, (diamonds - from) / (9 * from)) : 0.5 * Math.min(1, (diamonds - from) / (next - from));
  return { side, tier, power: 1 + Math.max(0, over), by };
}
