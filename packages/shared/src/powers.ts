import { z } from "zod";

/**
 * What a gift can change on the show for a while (ADR-0054). Each option is
 * a word its giver can type in chat to change it, so words never repeat
 * across the lists.
 */

/** The wall's paint. */
export const PAINTS = ["azul", "roxo", "verde", "rosa", "amarelo", "preto"] as const;
export type Paint = (typeof PAINTS)[number];

/** What the host wears. */
export const OUTFITS = ["cartola", "palhaço", "boiadeiro", "diabinho", "pirata", "flor"] as const;
export type Outfit = (typeof OUTFITS)[number];

/** How the host's voice sounds: an effect the stage puts on it, so it costs nothing and is there on the next line. */
export const VOICES = ["robô", "esquilo", "gigante", "rádio", "eco"] as const;
export type VoiceEffect = (typeof VOICES)[number];

/** How the host behaves. */
export const MOODS = ["novela", "narrador", "vilão", "poeta", "vovó", "coach"] as const;
export type HostMood = (typeof MOODS)[number];

const by = z.string().max(40);
const leftMs = z.number().min(0);

/**
 * Everything gifts are doing to the show right now, whole, each with who
 * gave it and how long it has left (relative to receipt).
 */
export const giftPowersSchema = z.object({
  paint: z.object({ kind: z.enum(PAINTS), by, leftMs }).optional(),
  outfit: z.object({ kind: z.enum(OUTFITS), by, leftMs }).optional(),
  voice: z.object({ kind: z.enum(VOICES), by, leftMs }).optional(),
  mood: z.object({ kind: z.enum(MOODS), by, leftMs }).optional(),
  /** The host's name badge: what a viewer called it. */
  nick: z.object({ text: z.string().max(40), by, leftMs }).optional(),
  /** A party on stage: one gifter's, or the whole room's for reaching the gift goal. */
  party: z.object({ by, room: z.boolean(), leftMs }).optional(),
  /** The show carries a gifter's name instead of the segment's title. */
  title: z.object({ by, leftMs }).optional(),
  /** The host is this viewer's biggest fan. */
  fan: z.object({ by, leftMs }).optional(),
  /** Names on the gold plaque until the stream ends, newest first. */
  legends: z.array(by).max(5),
  /** The words a giver can type right now to change what they gave. */
  hint: z.object({ by, words: z.array(z.string().max(20)).min(1).max(8), leftMs }).optional(),
});
export type GiftPowers = z.infer<typeof giftPowersSchema>;

/** A viewer's gifts add up for a while: what they're at, and the prize the sum gets at `target` diamonds (ADR-0057). */
export const giftSumSchema = z.object({
  name: z.string().max(40),
  diamonds: z.number().int().min(1),
  target: z.number().int().min(1),
  prize: z.string().max(40),
  leftMs,
});
export type GiftSumView = z.infer<typeof giftSumSchema>;

/** The king of the live (ADR-0057): whoever gave the most lately. */
export const kingSchema = z.object({
  name: z.string().max(40),
  leftMs,
  /** The sum that takes the crown. */
  beat: z.number().int().min(1),
  /** Who already passed them, and when they take over: a new king is safe for a while first. */
  next: z.object({ name: z.string().max(40), inMs: z.number().min(0) }).optional(),
});
export type KingView = z.infer<typeof kingSchema>;
