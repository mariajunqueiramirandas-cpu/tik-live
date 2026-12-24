import type { PerksCard } from "@tik-live/shared";

/**
 * The gift ladder (ADR-0039, ADR-0054): a gift of so many diamonds changes
 * something on the show, right away and on screen. The prices sit where
 * TikTok's own gifts do. While the robot plays, its games' own ladder (ADR-0053)
 * takes over and this one rests.
 *
 * Every gift gives its own step at once. A viewer's gifts also add up for
 * five minutes from the first one, and when the sum climbs to a dearer step
 * they get that one too: 99, then 100 more, is the anthem twice and the 199
 * step. The top is what one person really gives in five minutes: 1,000.
 */
export const PERK_IDS = ["sticker", "vip", "paint", "outfit", "pick", "voice", "anthem", "fan", "nick", "mood", "party", "takeover", "legend", "owner", "max"] as const;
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
  fan?: number;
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
  { id: "fan", diamonds: 149, label: "IA puxa-saco", card: "vira ídolo da IA", note: "is your idol now: you're their biggest fan and shameless about it", gives: { fan: 3 * MIN, pick: true } },
  { id: "nick", diamonds: 199, label: "Batiza a IA", card: "batiza a IA", note: "gets to name you: a badge on you shows it, and you go by it", gives: { nick: 6 * MIN, pick: true } },
  { id: "mood", diamonds: 299, label: "Manda no humor", card: "manda no humor", note: "decides how you behave", gives: { mood: 3 * MIN, pick: true } },
  { id: "party", diamonds: 399, label: "Baile", card: "abre o baile", note: "threw a party with their name on it: lights, a gold wall, confetti", gives: { party: 1.5 * MIN, pick: true } },
  { id: "takeover", diamonds: 500, label: "A live é sua", card: "a live é sua", note: "took over: the live is called after them", gives: { title: 5 * MIN, party: 1.5 * MIN, pick: true } },
  { id: "legend", diamonds: 700, label: "Lenda da live", card: "vira lenda", note: "is a LEGEND: a gold plaque with their name stays up until the stream ends, and the live is called after them", gives: { legend: true, title: 6 * MIN, party: 1.5 * MIN, pick: true } },
  {
    id: "owner",
    diamonds: 850,
    label: "Manda em tudo",
    card: "manda em tudo",
    note: "is in charge of EVERYTHING: the wall, your clothes, your voice, your name and your mood, with a gold plaque until the stream ends",
    gives: { legend: true, title: 7 * MIN, party: 1.5 * MIN, paint: 2 * MIN, outfit: 3 * MIN, voice: 2 * MIN, nick: 6 * MIN, mood: 3 * MIN, pick: true },
  },
  {
    id: "max",
    diamonds: 1_000,
    label: "Zerou a live",
    card: "zera a live",
    note: "BEAT THE LIVE, like the last boss of a game: in charge of everything, with a gold plaque until the stream ends: the biggest moment this show has",
    gives: { legend: true, fan: 5 * MIN, title: 10 * MIN, party: 2 * MIN, paint: 3 * MIN, outfit: 5 * MIN, voice: 3 * MIN, nick: 8 * MIN, mood: 3 * MIN, anthem: true, pick: true },
  },
];

/** Gifts from one viewer add up this long, counted from the first. */
export const SUM_MS = 5 * MIN;
/** Far past the top there's no other step: the top one lasts longer, up to this many times. */
const LONGER_MAX = 3;
/** How long cutting the line lasts. */
export const VIP_MS = 3 * 60_000;
/** Whoever gives is answered sooner and has a heavier vote this long after their last gift. */
export const PATRON_MS = 10 * MIN;

export interface Unlock {
  /** The dearest step this gift got them. */
  perk: Perk;
  /** The gift's own step, when what they've sent lately added up to a dearer one: they get both. */
  own?: Perk;
  /** Everything those put on the show, each for the longest of the two. */
  gives: PerkGives;
  /** Their first gift ever: it gets the next step up even when it's a single rose. */
  debut?: true;
}

/** What a viewer's gifts add up to right now, and what the sum gets next. */
export interface GiftSum {
  id: string;
  name: string;
  diamonds: number;
  next: Perk;
  until: number;
}

/** The dearest step these diamonds reach. */
export function perkFor(diamonds: number): Perk | undefined {
  let best: Perk | undefined;
  for (const perk of PERKS) if (diamonds >= perk.diamonds) best = perk;
  return best;
}

/** The time-limited things of one or two steps, the longest of each; `times` stretches them for a gift far past the top. */
function together(perks: readonly Perk[], times: number): PerkGives {
  const all: Record<string, number | true> = {};
  for (const { gives } of perks) {
    for (const [key, value] of Object.entries(gives)) all[key] = value === true ? true : Math.max(Number(all[key] ?? 0), Math.round(value * times));
  }
  return all as PerkGives;
}

export class GiftPerks {
  private readonly credit = new Map<string, { name: string; diamonds: number; until: number }>();
  /** What each viewer gave in the last five minutes, prizes or not: it's what the crown goes by. */
  private readonly given = new Map<string, { diamonds: number; until: number }>();
  /** The sums' clock stops while the robot visits (ADR-0060): when it stopped, and how long it has been stopped before. */
  private restingSince: number | null = null;
  private rested = 0;
  /** Whose sum the stage shows: whoever gifted last. */
  private latest = "";
  private readonly patrons = new Map<string, { sum: number; until: number }>();

  /**
   * A gift came in. It gets its own step at once; the viewer's sum gets the
   * step it climbs to as well (only the dearest, when it passes several).
   * Null when it's worth the sticker alone. With `prizes` off, the gift went
   * to the robot's game: it counts for the crown, not for the prizes.
   */
  gift(viewerId: string, name: string, diamonds: number, now: number, debut = false, prizes = true): Unlock | null {
    const lately = this.given.get(viewerId);
    const still = lately !== undefined && now < lately.until;
    this.given.delete(viewerId);
    this.given.set(viewerId, { diamonds: (still ? lately.diamonds : 0) + diamonds, until: still ? lately.until : now + SUM_MS });
    if (!prizes) {
      this.notePatron(viewerId, this.total(viewerId, now), now);
      return null;
    }
    const at = this.clock(now);
    const last = this.credit.get(viewerId);
    const running = last !== undefined && at < last.until;
    const before = running ? last.diamonds : 0;
    const total = before + diamonds;
    this.credit.delete(viewerId);
    this.credit.set(viewerId, { name, diamonds: total, until: running ? last.until : at + SUM_MS });
    this.latest = viewerId;
    this.notePatron(viewerId, total, now);
    const mine = perkFor(diamonds);
    const climbed = perkFor(total);
    let perk = climbed && climbed.diamonds > before && climbed.diamonds > (mine?.diamonds ?? 0) ? climbed : mine;
    const lifted = debut && perk?.id === "sticker";
    if (lifted) perk = PERKS.find((p) => p.id === "vip");
    if (!perk || perk.id === "sticker") return null;
    const own = mine && mine !== perk && mine.id !== "sticker" ? mine : undefined;
    const top = PERKS.at(-1) as Perk;
    const gives = together(own ? [own, perk] : [perk], perk === top ? Math.min(LONGER_MAX, 1 + Math.log10(Math.max(1, diamonds / top.diamonds))) : 1);
    return { perk, gives, ...(own ? { own } : {}), ...(lifted ? { debut: true as const } : {}) };
  }

  /** The running sum of whoever gifted last, while there's a step above it to reach. */
  sum(now: number): GiftSum | null {
    const credit = this.credit.get(this.latest);
    const at = this.clock(now);
    if (!credit || at >= credit.until) return null;
    const next = PERKS.find((perk) => perk.diamonds > credit.diamonds);
    return next ? { id: this.latest, name: credit.name, diamonds: credit.diamonds, next, until: now + credit.until - at } : null;
  }

  /** What this viewer's gifts add up to right now. */
  total(viewerId: string, now: number): number {
    const given = this.given.get(viewerId);
    return given && now < given.until ? given.diamonds : 0;
  }

  /** The robot has the show: nobody's five minutes run out meanwhile. */
  rest(now: number): void {
    this.restingSince ??= now;
  }

  wake(now: number): void {
    if (this.restingSince !== null) this.rested += now - this.restingSince;
    this.restingSince = null;
  }

  private clock(now: number): number {
    return (this.restingSince ?? now) - this.rested;
  }

  private notePatron(viewerId: string, sum: number, now: number): void {
    const patron = this.patrons.get(viewerId);
    this.patrons.delete(viewerId);
    this.patrons.set(viewerId, { sum: Math.max(sum, patron && now < patron.until ? patron.sum : 0), until: now + PATRON_MS });
    this.trim();
  }

  /** The most they gave at once lately: how much sooner they're answered, and how heavy their vote is. */
  patron(viewerId: string, now: number): number {
    const patron = this.patrons.get(viewerId);
    return patron && now < patron.until ? patron.sum : 0;
  }

  /** The stream ended (or the creator reset it): every power goes. */
  clear(): void {
    this.credit.clear();
    this.given.clear();
    this.restingSince = null;
    this.rested = 0;
    this.latest = "";
    this.patrons.clear();
  }

  private trim(): void {
    if (this.credit.size > 5_000) this.credit.delete(this.credit.keys().next().value as string);
    if (this.given.size > 5_000) this.given.delete(this.given.keys().next().value as string);
    if (this.patrons.size > 5_000) this.patrons.delete(this.patrons.keys().next().value as string);
  }
}

/** The menu comes in pages of five steps, so a phone never gets the whole ladder at once. */
export const PERK_PAGE = 5;
const PAGE_TITLES: ReadonlyArray<{ title: string; every: string }> = [
  { title: "SEU PRESENTE MUDA A LIVE", every: "Primeiro presente já fura a fila" },
  { title: "SUBINDO A ESCADA", every: "Teus presentes somam por 5 min" },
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

/** Votes that count for more (ADR-0057), told on the vote itself. Never in a quiz or a score. */
export const VOTE_WEIGHTS = { gift: 2, big: 3, king: 5 } as const;
const BIG_VOTE = 99;

export function voteWeight(patron: number, king: boolean): number {
  return king ? VOTE_WEIGHTS.king : patron >= BIG_VOTE ? VOTE_WEIGHTS.big : patron > 0 ? VOTE_WEIGHTS.gift : 1;
}
