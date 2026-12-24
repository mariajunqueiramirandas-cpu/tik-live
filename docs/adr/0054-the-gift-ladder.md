# ADR-0054: The gift ladder

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Amends:** ADR-0039 (the powers, how gifts add up, what happens to a dethroned "dono da live"), ADR-0036 (what the gift goal gives), ADR-0041 (the showcase and the ticker's lines)

## Context

The owner wants many more rewards between one gift and the next, more
things changing on the show, and to earn far more from the lives. There were
four powers (5, 30, 99 and 199 diamonds). Nothing told a 1-diamond rose from
a 4-diamond one, and a 30,000-diamond lion bought the same five-minute crown
as a 199-diamond pair of sunglasses.

## Decision

**Fifteen steps, each of which changes something people can see or hear, for
a while, with the giver's name on it** (`runtime/perks.ts`):

| Diamonds | Step | What changes | For |
|---|---|---|---|
| 1 | Figurinha | their sticker on the wall (ADR-0052) | 2 min |
| 5 | Fura-fila | their messages are answered first | 3 min |
| 10 | Pinta o paredão | the whole wall changes color | 1.5 min |
| 20 | Veste a IA | the host wears a hat, a clown's wig, horns... | 2 min |
| 30 | Escolha do jogo | they pick the next minigame | once |
| 50 | Muda a voz | robot, squirrel, giant, radio or echo | 2 min |
| 99 | Hino pessoal | the host sings about them | once |
| 199 | Dono da live | the crown | 5 min |
| 299 | Batiza a IA | the host wears a name badge they write | 10 min |
| 500 | Manda no humor | soap opera, football commentator, villain... | 3 min |
| 1,000 | Baile | a party with their name: gold wall, lights, dancing | 2 min |
| 2,000 | A live é sua | the show's title is "LIVE DE <name>" | 10 min |
| 5,000 | Lenda da live | a gold plaque with their name | until the end |
| 10,000 | Manda em tudo | all of the above at once | up to 30 min |
| 29,999 | Rei da casa | the same, longer | up to 1 h |

From 5 up every step cuts the line, from 30 up they pick a game, from 199 up
they're "dono da live" (longer the dearer), and from 1,000 up they also get
the anthem.

The prices sit on gifts sold in Brazil in December 2026, by third-party
lists (TikTok publishes none): Rosa 1, Coração com os dedos 5, Rosa especial
10, Perfume 20, Rosquinha 30, 99 to 100 (several), Óculos de sol 199, Corgi
299, Pistola de dinheiro 500, Galáxia 1,000, Baleia 2,150, Carro esportivo
7,000, Interestelar 10,000, Leão 29,999. **The rule only reads the
diamonds**, so a gift nobody listed lands on the step below its price. The
robot's games (ADR-0053) have their own ladder on the same prices, where the
price also picks the side: that rule holds while the robot plays, and this
one the rest of the time.

### At once, every time, for almost nothing

The change goes to the stage in the same instant as the gift
(`runtime/stage-powers.ts`), before the host says a word. No model draws,
voices or decides anything: the voice is an audio effect the stage puts on
the next line, the mood is one line in the brief the host reads anyway. The
thank-you the gift was getting already tells the room what changed, so no
turn is added.

### The giver is in charge of it

Colors, clothes, voices and moods start on the next option in a fixed
rotation. **It's never a draw.** For as long as it's theirs, the giver types
a word ("verde", "pirata") and it changes. The stage shows them the words
for 25 seconds. Nobody else's message does anything.

The name badge starts as "Fã de <name>". What they type after "nome" goes
through the free checks (length, letters only, links, orders, the blocklist,
rude puns) and then the moderator, which has a stricter brief for names. It
only goes up on a yes: with no moderator, or one that fails, the answer is
no. Four tries. The "é uma IA" badge never changes.

### Nobody gets robbed

Each thing on the show has one holder at a time (`runtime/slot.ts`).
Whoever comes gets it at once. The one before keeps the time they had left
and gets it back afterwards, the dearest gift first. The throne works the
same way: it can always be taken, and the king comes back.

### Climbing

A viewer's gifts add up for a minute after their last one, and each step
they climb past gives them that step (10, then 10 more, is 10 and then 20).
Before, unlocking spent the credit, so ten small gifts never got past the
first step.

### Reasons to give that don't press anyone

- **The first one.** A viewer's first gift ever has "1º PRESENTE" on its
  sticker and cuts the line even if it's a single rose. The menu says so.
- **Together.** Reaching the gift goal throws a party for the whole room
  ("BAILE DA GALERA") with the names of who took it there, a rose included.
  It never cuts short a party somebody paid for.
- **Others see it.** The change, whose it is and how long it has left stay
  left of the host.
- **Tomorrow.** Who gave 30 diamonds or more on earlier streams is announced
  when they come in ("voltou pra live!"); from 1,000, with their name across
  the stage. It costs nothing: they already gave.

### A menu, not a wall of text

The showcase has three pages of five signs, two or three words each. The
cheap page comes up every other time. The ticker takes turns through the
steps up to 1,000.

## What it must never become

- No draws, no odds, nothing staked (ADR-0038, 0043).
- No "you're only 5 away" to one viewer by name, no guilt, no claim that the
  live will end. The host explains the ladder to the whole room.
- Nothing off the stream and nothing of value outside it.

## What TikTok's rules mean for this

TikTok's own monetization page for LIVE didn't allow being read by our
tools, so **these are third parties quoting it (read 2026-12-24), and the
owner should read the page himself**:
<https://www.tiktok.com/live/creators/en-US/rules_and_guidance/live_monetization_guidelines>.

- **The biggest risk isn't the ladder.** TikFinity quotes: a stream "run
  mainly by automation or AI, without you actually taking part, isn't
  eligible for monetization". Livecade quotes the test as "meaningful
  creator presence". A live the AI hosts alone may earn nothing or lose
  gifts, whatever a gift does. The owner taking part, on camera or by voice,
  is what the rule asks for. Nothing in this ADR replaces that.
- **On-screen gift menus are not banned as such.** Livecade says TikTok's own
  Small Gift Guidance uses "Rose = Pick my next character" as an example.
- **Asking "mechanically and repeatedly" is.** Light gift mode should stay
  the default, and the active mode is the riskier one.
- **The host is responsible** for what third-party tools do on their LIVE.
- **Money.** No official page we could read says what TikTok keeps. Third
  parties put the creator's share at about half, around US$ 0.005 a diamond:
  a galaxy is about US$ 5.

Sources: [TikFinity](https://blog.tikfinity.com/tiktok-live-rules/),
[Livecade](https://livecade.io/docs/fix-live-restrictions/),
[TTCalculator](https://ttcalculator.net/learn/tiktok-gifts/),
[StreamRise's gift list](https://stream-rise.com/pt-br/tiktok-gift-prices),
[LIVE Gifts on TikTok](https://support.tiktok.com/en/live-gifts-wallet/tiktok-live/live-gifts-on-tiktok).

## Measuring it

`bun apps/server/test/sim/live-sim.ts --minutes 60 --mix plain|ladder`, two
seeds, against the version before (estimates; the audience is the same).
`plain` is the usual mix of gifts. `ladder` sends every step, the dear ones
far more often than a real live: the worst case for piling up.

| An hour with | Mix | Chat answered, before → after | Cost, before → after | Steps unlocked | Time bought that was shown |
|---|---|---|---|---|---|
| 8 watching, 0.3 gifts/min | plain | 79% → 79% | US$ 0.175 → 0.177 | 12 | |
| 40 watching, 2 gifts/min | plain | 31% → 32% | US$ 0.249 → 0.252 | 73 | all |
| 200 watching, 8 gifts/min | plain | 4% → 4% | US$ 0.337 → 0.350 | 354 | all |
| 40 watching, 2 gifts/min | ladder | 33% → 32% | US$ 0.251 → 0.259 | 78 | all but one badge (70%) |
| 200 watching, 8 gifts/min | ladder | 4% → 3% | US$ 0.343 → 0.361 | 372 | 55% to 100% |

In the last row more time is bought than the hour has, so part of it is
still waiting when it ends. The busy room answers almost nobody with or
without the ladder: with gifts first (ADR-0046) the thank-yous take the time.

None of this says what people will send. That takes real lives.

## Consequences

- A new change is one entry in a list, a drawing and a word.
- With everything on (10,000 and up) the stage is loud. That's the point,
  and it's rare.
- The voice effects make the host a little harder to understand for two
  minutes.
- While the robot plays (ADR-0053) gift powers are off, and what was already
  on keeps running.
- `safety.giftPerks` turns the ladder off, entrances and room party included.

## Alternatives considered

- **A mystery box.** It would sell, and it's a paid draw. No.
- **The throne goes to the highest bidder.** An auction pushes two people to
  outspend each other, and a 199 gift under a big king would get nothing.
- **Points to spend in a shop.** Rejected in ADR-0037, still too much to
  explain.
- **Let the giver write what the host must say or do.** The mood list does
  the same job without anyone's words reaching the voice.

## Action items

1. [x] The ladder, the slots, the stage's side, the menu.
2. [x] Entrances, first gifts, the room's party.
3. [ ] The owner reads TikTok's page and decides how he takes part.
4. [ ] After three real lives, compare how many people gifted and on which
   steps, and move the prices nobody uses.
