import type { PerksCard } from "@tik-live/shared";
import { Slot } from "./slot";

/**
 * The gift ladder (ADR-0039, ADR-0054): a gift of so many diamonds changes
 * something on the show, right away and on screen. The prices sit where
 * TikTok's own gifts do, and the robot's games (ADR-0053) use the same first
 * steps, so a price means the same size of thing all over the show.
 *
 * A viewer's gifts add up for a minute, and each step they climb past gives
 * them that step: ten, then ten more, is the 10 step and then the 20 one.
 */
export const PERK_IDS = ["sticker", "vip", "paint", "outfit", "pick", "voice", "anthem", "boss", "nick", "mood", "party", "takeover", "legend", "owner", "king"] as const;
export type PerkId = (typeof PERK_IDS)[number];

/** What a step puts on the show: for how long, or true for what happens once (or stays until the stream ends). */
export interface PerkGives {
  paint?: number;
  outfit?: number;
  voice?: number;
  mood?: number;
  nick?: number;
  party?: number;
  title?: number;
  boss?: number;
  pick?: true;
  anthem?: true;
  legend?: true;
}

export interface Perk {
  id: PerkId;
  diamonds: number;
  /** As the alert and the host say it: "<name> ativou Dono da live!". */
  label: string;
  /** Its sign on the menu: a few words, read on a phone in a second. */
  card: string;
  /** What it does, for the host. */
  note: string;
  gives: PerkGives;
}

const MIN = 60_000;

export const PERKS: readonly Perk[] = [
  { id: "sticker", diamonds: 1, label: "Figurinha", card: "vira figurinha", note: "gets a sticker with their name on the wall", gives: {} },
  { id: "vip", diamonds: 5, label: "Fura-fila", card: "fura a fila", note: "cuts the line: for the next few minutes, their messages are answered first", gives: {} },
  { id: "paint", diamonds: 10, label: "Pinta o paredão", card: "pinta o paredão", note: "repainted the whole wall", gives: { paint: 1.5 * MIN } },
  { id: "outfit", diamonds: 20, label: "Veste a IA", card: "veste a IA", note: "dressed you up", gives: { outfit: 2 * MIN } },
  { id: "pick", diamonds: 30, label: "Escolha do jogo", card: "escolhe o jogo", note: "picks the next minigame, and cuts the line", gives: { pick: true } },
  { id: "voice", diamonds: 50, label: "Muda a voz", card: "muda a voz", note: "changed how your voice sounds", gives: { voice: 2 * MIN, pick: true } },
  { id: "anthem", diamonds: 99, label: "Hino pessoal", card: "ganha um hino", note: "gets a personal anthem from you, and picks the next minigame", gives: { anthem: true, pick: true } },
  { id: "boss", diamonds: 199, label: "Dono da live", card: "vira dono da live", note: "is the DONO DA LIVE (a crown on screen, you treat them like royalty and do what they ask when it's safe), and picks the next minigame", gives: { boss: 5 * MIN, pick: true } },
  { id: "nick", diamonds: 299, label: "Batiza a IA", card: "batiza a IA", note: "gets to name you: a badge on you shows it, and you go by it", gives: { nick: 10 * MIN, boss: 5 * MIN, pick: true } },
  { id: "mood", diamonds: 500, label: "Manda no humor", card: "manda no humor", note: "decides how you behave", gives: { mood: 3 * MIN, boss: 8 * MIN, pick: true } },
  { id: "party", diamonds: 1_000, label: "Baile", card: "abre o baile", note: "threw a party with their name on it: lights, a gold wall, confetti", gives: { party: 2 * MIN, boss: 10 * MIN, anthem: true, pick: true } },
  { id: "takeover", diamonds: 2_000, label: "A live é sua", card: "a live é sua", note: "took over: the live is called after them", gives: { title: 10 * MIN, party: 2 * MIN, boss: 15 * MIN, anthem: true, pick: true } },
  { id: "legend", diamonds: 5_000, label: "Lenda da live", card: "vira lenda", note: "is a LEGEND: a gold plaque with their name stays up until the stream ends, and the live is called after them", gives: { legend: true, title: 15 * MIN, party: 3 * MIN, boss: 20 * MIN, anthem: true, pick: true } },
  {
    id: "owner",
    diamonds: 10_000,
    label: "Manda em tudo",
    card: "manda em tudo",
    note: "is in charge of EVERYTHING: the wall, your clothes, your voice, your name and your mood, with a gold plaque until the stream ends",
    gives: { legend: true, title: 20 * MIN, party: 3 * MIN, boss: 30 * MIN, paint: 5 * MIN, outfit: 10 * MIN, voice: 5 * MIN, nick: 20 * MIN, mood: 5 * MIN, anthem: true, pick: true },
  },
  {
    id: "king",
    diamonds: 29_999,
    label: "Rei da casa",
    card: "rei da casa",
    note: "is the KING OF THE HOUSE for an hour, in charge of everything, with a gold plaque until the stream ends: the biggest moment this show has",
    gives: { legend: true, title: 60 * MIN, party: 5 * MIN, boss: 60 * MIN, paint: 10 * MIN, outfit: 30 * MIN, voice: 10 * MIN, nick: 60 * MIN, mood: 10 * MIN, anthem: true, pick: true },
  },
];

/** Gifts from one viewer add up this long after their last one. */
export const CREDIT_MS = 60_000;
/** How long cutting the line lasts. */
export const VIP_MS = 3 * 60_000;
/** How long the cheapest "dono da live" reigns. */
export const BOSS_MS = 5 * 60_000;

export interface Boss {
  id: string;
  name: string;
  until: number;
}

export interface Unlock {
  perk: Perk;
  /** The "dono da live" this gift pushed aside, if any. They get the rest of their time back afterwards. */
  dethroned?: { id: string; name: string };
  /** Their first gift ever: it gets the next step up even when it's a single rose. */
  debut?: true;
}

/** The dearest step these diamonds reach. */
export function perkFor(diamonds: number): Perk | undefined {
  let best: Perk | undefined;
  for (const perk of PERKS) if (diamonds >= perk.diamonds) best = perk;
  return best;
}

export class GiftPerks {
  private readonly credit = new Map<string, { diamonds: number; at: number }>();
  private readonly vips = new Map<string, number>();
  private readonly throne = new Slot<null>();

  /**
   * A gift came in: adds to the viewer's credit and unlocks the dearest step
   * it climbs to, or its own step when it climbs none. Null when it's worth
   * the sticker alone. A new "dono da live" sits down at once; the one before
   * gets the rest of their time when they get up.
   */
  gift(viewerId: string, name: string, diamonds: number, now: number, debut = false): Unlock | null {
    const last = this.credit.get(viewerId);
    const before = last && now - last.at < CREDIT_MS ? last.diamonds : 0;
    const total = before + diamonds;
    this.credit.set(viewerId, { diamonds: total, at: now });
    const climbed = perkFor(total);
    let perk = climbed && climbed.diamonds > before ? climbed : perkFor(diamonds);
    const lifted = debut && perk?.id === "sticker";
    if (lifted) perk = PERKS.find((p) => p.id === "vip");
    if (!perk || perk.id === "sticker") {
      this.trim();
      return null;
    }
    const reign = perk.gives.boss ?? 0;
    this.vips.set(viewerId, Math.max(this.vips.get(viewerId) ?? 0, now + Math.max(VIP_MS, reign)));
    const dethroned = reign ? this.throne.take({ id: viewerId, name, value: null, price: perk.diamonds }, reign, now) : null;
    this.trim();
    return { perk, ...(dethroned ? { dethroned: { id: dethroned.id, name: dethroned.name } } : {}), ...(lifted ? { debut: true as const } : {}) };
  }

  /** The "dono da live" now, if anyone. */
  boss(now: number): Boss | null {
    const holder = this.throne.at(now);
    return holder && { id: holder.id, name: holder.name, until: holder.until };
  }

  /** How this viewer's messages rank: the boss first, then whoever cut the line. */
  rank(viewerId: string, now: number): "boss" | "vip" | undefined {
    if (this.boss(now)?.id === viewerId) return "boss";
    const until = this.vips.get(viewerId);
    if (until === undefined) return undefined;
    if (until <= now) {
      this.vips.delete(viewerId);
      return undefined;
    }
    return "vip";
  }

  /** The stream ended (or the creator reset it): every power goes. */
  clear(): void {
    this.credit.clear();
    this.vips.clear();
    this.throne.clear();
  }

  private trim(): void {
    if (this.credit.size > 5_000) this.credit.delete(this.credit.keys().next().value as string);
    if (this.vips.size > 5_000) this.vips.delete(this.vips.keys().next().value as string);
  }
}

/** The menu comes in pages of five steps, so a phone never gets the whole ladder at once. */
export const PERK_PAGE = 5;
const PAGE_TITLES: ReadonlyArray<{ title: string; every: string }> = [
  { title: "SEU PRESENTE MUDA A LIVE", every: "Primeiro presente já fura a fila" },
  { title: "SUBINDO A ESCADA", every: "Presentes seguidos somam por 1 min" },
  { title: "NÍVEL LENDÁRIO", every: "Seu nome manda na live" },
];
/** The cheap page comes up every other time: most of the room has never sent a gift. */
const PAGE_ORDER = [0, 1, 0, 2] as const;

/** The menu the stage shows, one page at a time: `turn` counts how often it has been up. */
export function perksCard(turn = 0): PerksCard {
  const page = PAGE_ORDER[turn % PAGE_ORDER.length] as number;
  const { title, every } = PAGE_TITLES[page] as (typeof PAGE_TITLES)[number];
  return { title, every, rows: PERKS.slice(page * PERK_PAGE, (page + 1) * PERK_PAGE).map((perk) => ({ diamonds: perk.diamonds, text: perk.card })) };
}

/** The powers on offer, in a line the host can say. */
export function perksSummary(): string {
  return PERKS.map((perk) => `${perk.diamonds} ${perk.diamonds === 1 ? "diamond" : "diamonds"}: ${perk.label} (${perk.card})`).join("; ");
}
