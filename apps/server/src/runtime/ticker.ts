import type { GiftAsks, Ticker } from "@tik-live/shared";
import { PUSH_WORDS } from "./arcade/push";
import { PERKS } from "./perks";

/** The dearest step the ticker lists: the ones above only come up on the menu, so the line gets round to the small gifts sooner. */
const TICKER_TOP = 1_000;

type TickerLine = Ticker["lines"][number];

/**
 * The always-on support ticker (ADR-0041): what gifts pay for and what they
 * get on the show, between the free ways to help. Every line is one of the
 * show's own rules, so none of it promises anything the show doesn't do.
 */
export function supportTicker(options: { perks: boolean; asks: GiftAsks }): Ticker {
  const gifts: TickerLine[] = [
    { way: "gift", text: "Presentes pagam as contas da IA" },
    { way: "gift", text: "Todo presente: seu nome na live" },
    ...(options.perks ? PERKS.filter((perk) => perk.diamonds >= 5 && perk.diamonds <= TICKER_TOP).map((perk) => ({ way: "gift" as const, text: perk.card, diamonds: perk.diamonds })) : []),
    { way: "gift", text: "Top Doadores: coroa pro 1º lugar" },
    { way: "gift", text: "Presente no jogo: power-up pra todos" },
  ];
  const free: TickerLine[] = [
    { way: "like", text: "Toque na tela pra curtir" },
    { way: "follow", text: "Siga pra não perder a próxima" },
    { way: "share", text: "Compartilhe com um amigo" },
  ];
  // Gifts come up most; a channel that asks actively puts two of them between each free way to help.
  const run = options.asks === "active" ? 2 : 1;
  const lines: TickerLine[] = [];
  let nextFree = 0;
  gifts.forEach((line, i) => {
    lines.push(line);
    if ((i + 1) % run === 0 && nextFree < free.length) lines.push(free[nextFree++] as TickerLine);
  });
  while (nextFree < free.length) lines.push(free[nextFree++] as TickerLine);
  return { title: "APOIE A LIVE", lines };
}

/** While the robot plays (ADR-0053): how to push its game for free, how full each bar is, and what gifts do to it. */
export function arcadeTicker(push: { hurt: number; help: number; target: number }): Ticker {
  return {
    title: "DE GRAÇA NO CHAT",
    lines: [
      { way: "share", text: `Digita ${PUSH_WORDS.hurt}: ${push.hurt} de ${push.target}` },
      { way: "share", text: `Digita ${PUSH_WORDS.help}: ${push.help} de ${push.target}` },
      { way: "gift", text: "1 ajuda, 2 ferra, 5 ajuda, 10 ferra" },
      { way: "like", text: "Bata tua meta de curtidas e ferre a IA" },
    ],
  };
}
