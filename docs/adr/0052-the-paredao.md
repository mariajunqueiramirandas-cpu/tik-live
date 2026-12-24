# ADR-0052: The paredão

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Amends:** ADR-0009 (what the stage draws), ADR-0023 (how game boards are built), ADR-0024 (sounds), ADR-0046 (hype mode), ADR-0049 (how the HUD's cards look)

## Context

The owner thinks the stage looks like generated work: dark blue gradients,
glass cards with a glowing border, the same card in ten colors for ten
games, a glossy blob for a host. Two things follow from that on a LIVE:

- Someone scrolling past sees one more dark screen with neon on it.
- Every gift gets the same party. Rainbow edges, lasers, an air horn and
  three stamps went off for a 1-diamond rose and for a 1,000-diamond galaxy
  alike, so there was no reason to send the dear one.

The layout wasn't the problem. What a viewer needs is where it should be
(ADR-0049), inside the frame measured on a phone (ADR-0050).

## Decision

The show happens in front of a **paredão de som**, the wall of speakers of a
Brazilian street party, and everything a viewer reads is **printed and
pasted on it**, the way those parties are announced: lambe-lambe posters,
price signs, stickers.

Four rules hold it together. `packages/engine/src/text/kit.ts` is the print
shop they live in.

1. **Ink on paper.** Flat, matte, a black line around it. No glows, no
   glass, no gradient borders.
2. **Metal is money.** Foil and gold belong to gifts and to nothing else, so
   a gift is the one thing on the stage that shines.
3. **Two wood types.** Gasoek One for names, numbers and shouting, Anton for
   anything longer. Both are open source (OFL) and served by us.
4. **Slammed, not faded.** Things arrive the way paper does: thrown on,
   pasted from the top down, pegged on a line. When one lands the wall
   takes the hit, and the speakers' cones jump.

### The wall and the host

`stage/wall.ts` paints the boxes once into a data texture (paint, black
parts, LEDs), and `WALL_FRAGMENT` colors, lights and moves it. The cones
move with the voice, the music's bass and what's slammed on the wall. The
host floats in a speaker of its own, printed in its two colors with a black
line and halftone instead of a gradient. The stock background becomes
vermilion paint; any other color a creator picked becomes the paint.

The top gifter **names the wall**: "PAREDÃO DE DUDA", on the only gold sheet
at rest.

### Gifts are album stickers

`stage/stickers.ts`. A gift is a *figurinha* with the giver's name across
the bottom in the biggest type on it. It's slammed onto the stage, then
flies to a row on the wall and stays there. The class comes from the
diamonds:

| Class | Diamonds | What it adds | Stays on the wall |
|---|---|---|---|
| Figurinha | 1–9 | paper; the lights answer | 2 min |
| Brilhante | 10–99 | silver edge, sunglasses on the host, a shout | 5 min |
| Holográfica | 100–999 | holographic foil, the stage goes dark for it, the air horn | 12 min |
| Lendária | 1,000–4,999 | solid gold, and the wall turns to gold for 45 s | 30 min |
| Suprema | 5,000+ | the name first, letter by letter, across the stage; then the sticker; gold for 2 min | 1 h |

- The same gift from the same person within 7 seconds counts up on the
  sticker that's already there (×2, ×3) and can climb to the next class.
- When several arrive, the dearest goes first and turns get shorter.
- During a game a small one lands on the host's face, clear of the
  question. A big one takes the stage.
- Each class has its own sound (`giftSound`), timed to the frame the sticker
  lands on. The air horn is no longer for everyone: it starts at 100
  diamonds.

The rainbow edge and the lasers of ADR-0046 are gone. Sunglasses,
hitmarkers and shouts stay, spread over the classes.

### Every game is a different printed thing

`game/board.ts` prints a board's pieces on one shared sheet and, each frame,
only moves, turns, crops and shades them. `game/boards/` has one layout per
game, each with its own wall paint and its own moment at the reveal:

| Game | What it is | The reveal |
|---|---|---|
| Quiz | an exam sheet | the teacher's red pen goes round the answer |
| Verdadeiro ou falso | a tabloid headline over two fields of color | the border moves to how the chat split, then the verdict is stamped |
| Isso ou aquilo | two rival posters filling with ink (strips pulled from the edge for 3 or 4) | the loser hangs by a corner |
| Palavra embaralhada | printer's wood blocks on a tray | the blocks walk into order |
| Adivinhe o número | flip cards over a builder's tape | the card spins and lands on the number |
| Conta rápida | the bakery's bill | the total is slammed on in red |
| Charadas | a cordel booklet pegged on a line | it turns over: the answer is on the back |
| Dedo mais rápido | a city bus with the word on its sign | the winner's time |
| Cabo de guerra | two territories and a rope | the winners take the whole ground |
| Batata quente | a potato that sweats, turns red and panics | fries |
| Placar, pódio | an album page with three slots | each player's sticker is slammed into place |

In the last five seconds the clock swells and turns red, the speakers' rings
go red and the wall thumps once a second. The winner's name always comes a
beat after the answer, in the biggest type of the round.

## Consequences

- A stopped scroll sees a red wall of speakers and black wood type, which no
  other LIVE has.
- What a gift buys is visible to everyone before and after it's sent: the
  row on the wall shows the classes side by side.
- On a software rasterizer (4 cores, 720 × 1280) a frame went from about 10
  to about 14 ms at rest and from 15 to 20 ms with a gift, inside the 33 ms
  of a 30 fps broadcast. A new board is printed in 5 to 70 ms, once per
  content change, while the old one is coming down.
- A board is code that draws, not a list of cards. A new game takes longer
  to draw and can't look like the last one.
- `EFFECTS`, the stage protocol and the safe frame don't change. `SOUNDS`
  gains five.
- The dashboard keeps its own look for now.

### Read on a phone

The phone shows the 1080 px stage about 360 points wide, a third of its size,
so 26 px type is under 9 points. The first cut kept the old HUD's sizes and
its small lines failed there. What a viewer needs is now 36 px or more,
with smaller type only when a long text would be cut. The room comes from
showing less at once:

- In a game one goal shows at a time and they take turns (6 s); one about to
  be reached, or just reached, goes first.
- In a game up next shows only in its last minute, over the paredão's owner,
  and the top liker's strip gives it the room. A vote or a pick takes the
  whole column.
- The support card shows two ways to help at a time; the gift showcase drops
  the "every gift" line when it doesn't fit whole.
- The gift wall keeps four stickers at a readable size, not six.
- A vote drops its percentages before it cuts an option's name: the bars
  already say it.
- The AI notice says "Isso é uma IA" in 26 px type with a thin edge and no
  slip behind it, small by the owner's choice. It's the one line allowed
  under 30 px. It stays on all the time, white on the dark wall, and nothing
  is drawn over it: TikTok asks for the disclosure, and people send this host
  money.
- "Dedo mais rápido": lit lamps touch and are brighter, unlit ones almost
  disappear, so the word is the brightest thing on the board.

## Alternatives considered

- **A lighter skin over the same boards.** Cheaper, and the owner's
  complaint would stand: ten games, one card.
- **3D boxes in WebGL.** Heavier on the machines that broadcast without a
  GPU, and the wall behind the show would compete with it.
- **Generated pictures for the gifts and boards.** They'd need licensing and
  loading, and can't carry a live name in their own type.

## Action items

1. [x] The kit, the wall, the host, the HUD.
2. [x] Gift stickers and their sounds.
3. [x] A board per game.
4. [x] Pictures of the stage from a real browser as a CI artifact
   (`e2e/pictures.e2e.ts`).
5. [ ] Watch a real LIVE on a phone and adjust sizes and how long the
   classes hold the stage.
6. [ ] The dashboard in the same language.
