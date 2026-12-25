import { hintPages, rowsThatFit } from "../src/text/powers";
import { describe, expect, it } from "bun:test";
import type { Challenge } from "@tik-live/shared";
import { alertDetail } from "../src/engine";
import { alertVerb, likerPlaces, nextLabel, nextMood, toastLine, toastSlots, voteTab } from "../src/text/hud";
import { formatClock, goalLeft, goalNear, goalPercent, pickHeader, ringFraction, wrapLines } from "../src/text/kit";
import { lasting, TASTE_LABEL, thanksLine } from "../src/text/room";
import { challengeBarText, challengeFraction, challengeHeadline, MomentQueue, tileReveal, type MomentKind } from "../src/text/spotlight";

const likes: Challenge = { kind: "likes", title: "DESAFIO DAS CURTIDAS", detail: "toque na tela", value: 640, target: 1_000, remainingMs: 30_000, durationMs: 45_000, result: null, winner: null };
const raffle: Challenge = { kind: "raffle", title: "SORTEIO RELÂMPAGO", detail: "digite EU", value: 1, target: 0, remainingMs: 20_000, durationMs: 25_000, result: null, winner: null };

describe("gift powers, the king and challenges (ADR-0039, ADR-0040)", () => {
  it("counts down in minutes and seconds, never 'já já'", () => {
    expect(formatClock(299.2)).toBe("5:00");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(7)).toBe("0:07");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(-3)).toBe("0:00");
  });

  it("fills a challenge's bar to its target, full once won, and never for a raffle", () => {
    expect(challengeFraction(likes)).toBeCloseTo(0.64);
    expect(challengeFraction({ ...likes, value: 1_500 })).toBe(1);
    expect(challengeFraction({ ...likes, value: 980, result: "won" })).toBe(1);
    expect(challengeFraction({ ...likes, result: "lost" })).toBeCloseTo(0.64);
    expect(challengeFraction({ ...likes, target: 0 })).toBe(0);
    expect(challengeFraction({ ...raffle, value: 40 })).toBe(0);
  });

  it("says how a challenge is going, and how it ended", () => {
    expect(challengeHeadline(likes)).toEqual({ title: "DESAFIO DAS CURTIDAS", line: "640 / 1.000" });
    expect(challengeHeadline({ ...likes, value: 12_400, target: 10_000, result: "won" })).toEqual({ title: "CONSEGUIMOS!", line: "12,4 mil / 10 mil" });
    expect(challengeHeadline({ ...likes, result: "lost" }).title).toBe("QUASE!");
    expect(challengeHeadline(raffle)).toEqual({ title: "SORTEIO RELÂMPAGO", line: "1 participante" });
    expect(challengeHeadline({ ...raffle, value: 41, result: "won", winner: "lu.desenha" })).toEqual({ title: "GANHOU: lu.desenha", line: "41 participantes" });
    expect(challengeHeadline({ ...raffle, value: 0, result: "lost" }).title).toBe("NINGUÉM PARTICIPOU");
  });

  it("says what's left on a running challenge's bar, and only the count once it's over", () => {
    expect(challengeBarText(likes)).toBe("640 / 1.000 · FALTAM 360");
    expect(challengeBarText({ ...likes, value: 999 })).toBe("999 / 1.000 · FALTA 1");
    expect(challengeBarText({ ...likes, value: 1_000 })).toBe("1.000 / 1.000");
    expect(challengeBarText({ ...likes, result: "lost" })).toBe("640 / 1.000");
    expect(challengeBarText(raffle)).toBe("1 participante");
  });

  it("names who chooses on a one-viewer pick", () => {
    expect(pickHeader("mari.souza")).toBe("ESCOLHA DE MARI.SOUZA");
  });

  it("pops the gift showcase's tiles in one after another", () => {
    expect(tileReveal(0, 0)).toBe(0);
    expect(tileReveal(0.3, 0)).toBe(1);
    expect(tileReveal(0.3, 1)).toBeCloseTo(0.6);
    expect(tileReveal(0.1, 2)).toBe(0);
    expect(tileReveal(0.66, 3)).toBe(1);
  });

  it("words the alerts as name cards: the name, then what they did", () => {
    expect(alertDetail({ t: "alert", kind: "crown", name: "caio" })).toBe("assumiu a coroa!");
    expect(alertDetail({ t: "alert", kind: "perk", name: "duda", perk: "Dono da live" })).toBe("Dono da live!");
    expect(alertDetail({ t: "alert", kind: "perk", name: "duda" })).toBe("um poder!");
    expect(alertDetail({ t: "alert", kind: "raffle", name: "lu" })).toBe("ganhou o sorteio!");
    expect(alertVerb("gift")).toBe(" enviou ");
    expect(alertVerb("perk")).toBe(" ativou ");
    expect(alertVerb("crown")).toBe(" ");
    expect(toastLine("gift", "Rose ×5")).toBe("enviou Rose ×5");
    expect(toastLine("perk", "Dono da live!")).toBe("ativou Dono da live!");
    expect(toastLine("follow", "começou a seguir")).toBe("começou a seguir");
  });

  it("stacks as many name cards as fit, at most three, none when there's no room", () => {
    expect(toastSlots(584, 694)).toBe(1);
    expect(toastSlots(552, 780)).toBe(2);
    expect(toastSlots(334, 440)).toBe(1);
    expect(toastSlots(500, 590)).toBe(0);
    expect(toastSlots(200, 1800)).toBe(3);
  });
});

describe("the HUD's hooks (ADR-0049)", () => {
  it("says what's left for a goal, and when it's close", () => {
    expect(goalLeft({ value: 3_240, target: 5_000 })).toBe("FALTAM 1.760");
    expect(goalLeft({ value: 4_999, target: 5_000 })).toBe("FALTA 1");
    expect(goalLeft({ value: 10_000, target: 60_000 })).toBe("FALTAM 50 mil");
    expect(goalLeft({ value: 6_000, target: 5_000 })).toBe("FALTAM 0");
    expect(goalNear({ value: 3_999, target: 5_000 })).toBe(false);
    expect(goalNear({ value: 4_000, target: 5_000 })).toBe(true);
    expect(goalNear({ value: 5_000, target: 5_000 })).toBe(false);
    expect(goalPercent({ value: 4_995, target: 5_000 })).toBe("99%");
    expect(goalPercent({ value: 3_240, target: 5_000 })).toBe("64%");
  });

  it("drains the up-next ring and gets more urgent as it comes", () => {
    expect(ringFraction(150, 150)).toBe(1);
    expect(ringFraction(75, 150)).toBe(0.5);
    expect(ringFraction(-2, 150)).toBe(0);
    expect(ringFraction(10, 0)).toBe(0);
    expect(nextMood(154)).toBe("calm");
    expect(nextMood(60)).toBe("soon");
    expect(nextMood(9.5)).toBe("final");
    expect(nextMood(0)).toBe("due");
    expect(nextLabel("game", false)).toBe("PRÓXIMO JOGO");
    expect(nextLabel("segment", false)).toBe("A SEGUIR");
    expect(nextLabel("podium", false)).toBe("PÓDIO DA RODADA");
    expect(nextLabel("game", true)).toBe("COMEÇA JÁ JÁ");
  });

  it("puts what to type on the vote's tab", () => {
    expect(voteTab(3)).toBe("VOTE: DIGITE 1 A 3");
    expect(voteTab(2)).toBe("VOTE: DIGITE 1 OU 2");
  });

  it("wraps a line into rows that fit, cutting only the last one", () => {
    // A fake font: every character is 10 px wide.
    const measure = (text: string) => text.length * 10;
    expect(wrapLines("Presentes pagam as contas da IA", 200, 2, measure)).toEqual(["Presentes pagam as", "contas da IA"]);
    expect(wrapLines("Curta a live", 200, 2, measure)).toEqual(["Curta a live"]);
    const cut = wrapLines("Siga pra não perder a próxima live de hoje à noite", 200, 2, measure);
    expect(cut).toHaveLength(2);
    expect(cut[1]!.endsWith("…")).toBe(true);
    expect(measure(cut[1]!)).toBeLessThanOrEqual(200);
    // A single word too long for the row is cut, not dropped.
    expect(wrapLines("PARALELEPÍPEDOOOOOOOOOOOO", 100, 1, measure)[0]!.endsWith("…")).toBe(true);
  });
});

describe("the moment stage (ADR-0049)", () => {
  const everything = () => true;

  it("names who took the room there, and how long that lasts", () => {
    expect(thanksLine({ thanks: ["ana", "bia"], others: 0 })).toBe("ANA, BIA");
    expect(thanksLine({ thanks: ["ana", "bia", "caio"], others: 12 })).toBe("ANA, BIA, CAIO E +12");
    expect(lasting(180_000)).toBe("3 MIN");
    expect(lasting(45_000)).toBe(TASTE_LABEL);
  });

  it("shows one moment at a time for six seconds, a goal almost reached first", () => {
    const queue = new MomentQueue();
    queue.push("rank-likes", 0);
    queue.push("rank-gifts", 0);
    queue.push("goal", 0.5);
    expect(queue.tick(1, true, everything)).toBe("goal");
    expect(queue.tick(6.9, true, everything)).toBe("goal");
    expect(queue.tick(7.1, true, everything)).toBe("rank-gifts");
    expect(queue.tick(13.2, true, everything)).toBe("rank-likes");
    expect(queue.tick(19.3, true, everything)).toBeNull();
  });

  it("waits out a moment's cooldown, and ignores one already up or waiting", () => {
    const queue = new MomentQueue();
    queue.push("goal", 0);
    expect(queue.tick(0, true, everything)).toBe("goal");
    queue.push("goal", 1);
    expect(queue.tick(6.5, true, everything)).toBeNull();
    // Shown at 0: back no sooner than 30 s later.
    queue.push("goal", 20);
    expect(queue.tick(20, true, everything)).toBeNull();
    queue.push("goal", 31);
    expect(queue.tick(31, true, everything)).toBe("goal");
  });

  it("gives the stage away while something louder has it, and drops old news", () => {
    const queue = new MomentQueue();
    queue.push("rank-gifts", 0);
    expect(queue.tick(0, false, everything)).toBeNull();
    // Busy for 25 s: the ranking from back then is old news by now.
    expect(queue.tick(25, true, everything)).toBeNull();
    // Something up is cut when a banner takes the stage.
    queue.push("rank-likes", 30);
    expect(queue.tick(30, true, everything)).toBe("rank-likes");
    expect(queue.tick(31, false, everything)).toBeNull();
    expect(queue.tick(32, true, everything)).toBeNull();
  });

  it("skips what has nothing to show", () => {
    const queue = new MomentQueue();
    queue.push("rank-likes", 0);
    queue.push("goal", 0);
    const onlyLikes = (kind: MomentKind) => kind === "rank-likes";
    expect(queue.tick(0, true, onlyLikes)).toBe("rank-likes");
  });

  it("brings what the room is unlocking back when the stage has been quiet a while, with a ranking in between", () => {
    const queue = new MomentQueue();
    expect(queue.tick(0, true, everything)).toBeNull();
    expect(queue.tick(29, true, everything)).toBeNull();
    const shown: MomentKind[] = [];
    for (let t = 30; t < 180; t++) {
      const kind = queue.tick(t, true, everything);
      if (kind && kind !== shown.at(-1)) shown.push(kind);
    }
    expect(shown).toEqual(["goal", "rank-gifts", "goal", "rank-likes", "goal"]);
    // Goals off and nobody on the likers: the gifters.
    const giftsOnly = (kind: MomentKind) => kind === "rank-gifts";
    expect(queue.tick(190, true, giftsOnly)).toBeNull();
    expect(queue.tick(230, true, giftsOnly)).toBe("rank-gifts");
  });
});

describe("the card of what gifts changed", () => {
  it("lists only what fits above the moment stage, and pages the words a giver can type", () => {
    expect(rowsThatFit(106)).toBe(2);
    expect(rowsThatFit(20)).toBe(1);
    const pages = hintPages(["NOVELA", "NARRADOR", "VILÃO", "POETA"], 16, (text) => text.length);
    expect(pages).toEqual(["NOVELA", "NARRADOR · VILÃO", "POETA"]);
    expect(hintPages([], 10, (text) => text.length)).toEqual([]);
  });
});

describe("the top likers beside the comments (ADR-0068)", () => {
  it("always has five places: who's on it, the next one open, the rest empty", () => {
    const places = likerPlaces([{ name: "mari", value: 12_340 }, { name: "duda", value: 960 }]);
    expect(places).toEqual([{ kind: "liker", name: "mari", count: "12,3 mil" }, { kind: "liker", name: "duda", count: "960" }, { kind: "open" }, { kind: "empty" }, { kind: "empty" }]);
    const full = Array.from({ length: 7 }, (_, i) => ({ name: `v${i}`, value: 10 - i }));
    expect(likerPlaces(full).map((place) => place.kind)).toEqual(["liker", "liker", "liker", "liker", "liker"]);
  });
});
