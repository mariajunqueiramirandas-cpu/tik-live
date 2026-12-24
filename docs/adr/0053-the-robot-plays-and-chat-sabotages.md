# ADR-0053: The robot plays by itself, and gifts wreck it or help it

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Amends:** ADR-0036 (the like goal rests meanwhile), ADR-0028 and ADR-0035 (the run of show waits while the robot plays), ADR-0039 (gift powers are off meanwhile), ADR-0051 (one more kind of moment),
ADR-0052 (where a sticker lands)

## Context

People send gifts to see the host suffer. The owner wants the host to play
games for hours while viewers pay to wreck it (or to save it), with three
conditions: about five games of our own that don't get old, no tokens spent
on playing, and dearer gifts changing more.

## Decision

### A small robot plays, not a model

Each game is a pure function of plain data in `packages/shared/src/arcade`:
`stepArcade(state)` moves it 1/60 s, `hitArcade(state, hit)` lands a gift.
The robot is ordinary code inside that step. The model never sees a move.

It plays like a person, not like a solver: it sees late (a reaction time),
aims with error, gets greedy, and panics when it's hit. Three moods change
all of that and are named on stage:

| Mood | On stage | How it plays |
|---|---|---|
| `safe` | Robô Medroso | slow, wide margins, hardly ever loses by itself |
| `normal` | Robô Esperto | well, with a risk now and then |
| `wild` | Robô Doido | fast and greedy, crashes a lot |

The mood changes between runs, and it's a mood, not a dice roll: a record
makes it cocky, a run ended by a viewer makes it scared. After four minutes
in one run it tires and starts to slip, so no run lasts forever.

### Five games

| Game | It loses when | Cheapest to dearest that hurts | Cheapest to dearest that helps |
|---|---|---|---|
| Não derruba a louça | the stack on its head falls | mosca, banana, gato, terremoto, piano | +1 peça, cola, mãozinha, bandejão, ninja |
| Pinguins no gelo fino | it runs into water, a seal or its own line | bola de neve, foca, orca, nevasca, iceberg | +1 peixe, remendo, cardume, congela, quebra-gelo |
| O chão é lava | the lava catches it | pedrada, buraco, meteoro, maré, vulcão | +2 metros, mola, chuva, jato, foguete |
| Capivara na Marginal | a vehicle hits it | motoboy, carro, ônibus, comboio, carreta | +1 faixa, sinal, capacete, passarela, feriado |
| Goleiro contra o chat | three goals get in | chutinho, cantinho, bomba, bombardeio, temporal | +1 defesa, luvona, zagueiro, golzinho, muralha |

A game stays for at least three runs and four minutes, at most nine minutes,
then the next one comes off a shuffled deck.

### The gift ladder: the price picks the side

The price of a gift says whether it helps or wrecks, and the sides take
turns on the way up (`GIFT_LADDER` in `packages/shared/src/arcade/gifts.ts`):

| Price (coins) | Gift on the menu | Side |
|---|---|---|
| 1 | Rosa | helps |
| 2 | Pulseira (Team Bracelet) | wrecks |
| 5 | Coração (Finger Heart) | helps |
| 10 | Banana (Banana Peel) | wrecks |
| 20 | Perfume | helps |
| 30 | Rosquinha (Doughnut) | wrecks |
| 99 | Coroinha (Little Crown) | helps |
| 199 | Óculos (Sunglasses) | wrecks |
| 500 | Dinheiro (Money Gun) | helps |
| 1,000 and up | Galáxia (Galaxy) | wrecks |

- **The steps sit where gifts are.** TikTok publishes no list, so the prices
  come from third-party ones read on 2026-12-24 (beetgames.com's list for
  Brazil, updated the day before, up to 499; cointoks.com, October 2026,
  for 500 and 1,000). TikTok has hundreds of gifts, but they cluster on few
  prices: 57 cost 1, 28 cost 10, 57 cost 99 or 100. Only one costs 2.
- **A price between two steps goes to the nearest one**, and to the dearer
  one when it's exactly halfway (15, 149 and 750), so nobody gets less than
  what they paid for and the same price always does the same thing.
- **A combo keeps its gift's side.** One gift's price picks it; the total
  climbs that side's steps. Ten roses help as much as one gift of 5, and
  never wreck.
- **The dearest gifts wreck.** Watching the robot suffer is the point.

Each side has five effects per game, and a strength that keeps growing
between steps and past the last one. The menu under the game shows five steps
at a time, with the price, the gift's picture and name, and what it does, red
with a warning sign or green with a heart. The two pages take turns, and the
step somebody just sent lights up.

- The sender's name goes on what they sent (the ball, the truck, the
  meteor), and on the card at the end when it's their fault.
- Its sticker (ADR-0052) lands on the host's face, so the game stays in view
  while the gift hits it. Only a takeover (5,000 or more) takes the stage,
  and it moves to the host too while the bill about a run is up.
- A gift that lands between two runs waits for the next one. None is lost.
- Typing FERRA or AJUDA is free. Two bars fill as the room types (it takes
  about a fifth of the people watching), and the first to fill does
  something small, in chat's name. Then they rest for 45 seconds.

### Likes wreck it too

Two goals, both on screen, both following how this room is tapping
(`runtime/arcade/likes.ts`). A fixed number would be a joke in a room of a
thousand and out of reach in a room of ten.

**The room's** is the bar across the top of the game: how many likes are left
and what falls when it fills. Each goal is what the last three minutes' pace
would take 2.5 minutes to do, half a minute more for each one after, up to
five, plus a fifth on top. The effects go up with it, as gifts of 30, 30, 199,
199 and 1,000 coins. From 80% on the bar beats and shakes and the host begs
people to stop.

**Everyone has their own**, the same number for all: about two minutes at the
pace of the keenest fifth of who's tapping, higher when people get there too
often and lower when nobody does (30 to 2,000). Each next one is half a goal
higher and hits harder, never past the second tier. The closest person's name
and count are shown by the host, and their name lands on the game.

- A goal never goes up under somebody who's on their way to it. The room's
  comes down when it proves too much.
- People's goals hit at most every 20 seconds, and whoever got there
  meanwhile lands together ("mari e mais 3"). The room's hits at most every
  45.
- TikTok tells the room's total reliably, but in a big room not every
  person's likes ("not always triggered", says the connector). The room's
  goal uses the total. Personal goals are set from the same partial counts
  they're measured with, so they stay reachable, but somebody's number can
  run behind their taps.
- Meanwhile the stream's own like goal (ADR-0036) is off the screen: one
  number for likes at a time.

### What it must never become

- **Not a bet.** Nobody wins anything when the robot wins or loses, nothing
  is staked, and gifts never change a viewer's odds of getting something.
  Raffles, votes and gift powers are off while it plays.
- **Not begging.** The host suffers and pleads for mercy, but the brief says
  never to ask for a gift, name a price or tell anyone what to send.
- **Not cruelty.** Its rage is at what a viewer did, never at who they are.

### Same game on the server and on the stage

The server owns the game and steps it to the clock. The stage runs the same
code from the state it's sent (`arcade` message) a quarter of a second
behind, so a gift lands on the same frame in both. That's why the games only
use `+ - * /`, `Math.sqrt` and `Math.imul`, whose results are the same in
every engine, and keep their random generator inside the state. The whole
state goes over at the start, on every hit, and every five seconds.

### The show around it

While the robot plays it is the show: the segment on air is "A IA joga", the
run of show stops where it was, and quiet moments are about the game. A
minigame started by the owner covers it, and it waits underneath. It starts
from the studio, or by itself at the start of every stream when the persona's
switch is on (off by default).

The host hears about the game in every turn's brief (two sentences on the
state, one on how to take it). On top of that it gets a turn of its own only
for a start, a record, a run a viewer ended, a full FERRA or AJUDA bar, a new
game or a loss, at most every 40 seconds (15 for the big ones), and each
fades in seconds if chat or a gift is worth more. With something to watch,
silence is allowed to last 2.5 times longer.

## Measuring it

**Balance** (`bun packages/shared/test/arcade-sim.ts`, 40 runs a cell, no
gifts, median seconds a run lasts):

| Game | Medroso | Esperto | Doido |
|---|---|---|---|
| Não derruba a louça | 209 | 128 | 68 |
| Pinguins no gelo fino | 457 | 88 | 38 |
| O chão é lava | 112 | 74 | 61 |
| Capivara na Marginal | 178 | 60 | 31 |
| Goleiro contra o chat | 230 | 85 | 49 |

Chance that one gift that wrecks ends an Esperto run within eight seconds,
by the step it's on:

| Game | 2 | 10 | 30 | 199 | 1,000 |
|---|---|---|---|---|---|
| Não derruba a louça | 0% | 50% | 75% | 85% | 98% |
| Pinguins no gelo fino | 13% | 10% | 60% | 53% | 97% |
| O chão é lava | 3% | 3% | 15% | 95% | 85% |
| Capivara na Marginal | 13% | 16% | 28% | 50% | 63% |
| Goleiro contra o chat | 13% | 8% | 48% | 83% | 100% |

Now that the rose helps, about one gift in five wrecks instead of three in
four (assuming people keep sending what they send), so each one that wrecks
was made to hit harder. An hour of show, gifts only (likes and FERRA come on
top):

| Gifts a minute | Runs an hour | Ended by a viewer | With hearts against the rest |
|---|---|---|---|
| none | 26 | 0 | 0 |
| 2 | 33 | 7 | 12 |
| 8 | 43 | 22 | 39 |
| 20 | 51 | 41 | 79 |

If the robot has it too easy on a real LIVE, the first thing to change is
which side the ladder starts on, or how hard its steps hit.

**Cost** (`bun apps/server/test/sim/live-sim.ts --arcade off,on`, an hour,
estimates): playing costs nothing. What the host says costs about the same as
the normal show, because the game's turns take the place of segments,
minigames and filler.

| An hour with | Normal show | Robot playing | Chat answered |
|---|---|---|---|
| 8 watching, 4 messages and 0.3 gifts a minute | US$ 0.17 | US$ 0.16 | 79% → 84% |
| 40 watching, 15 messages and 2 gifts a minute | US$ 0.25 | US$ 0.28 | 31% → 53% |
| 200 watching, 40 messages and 8 gifts a minute | US$ 0.34 | US$ 0.38 | 4% → 11% |

## Consequences

- A gift now does something visible within half a second, with a name on it,
  and it depends on nothing a model says.
- A game can be tuned by running thousands of runs in seconds. A change to
  its numbers must be measured with the script above.
- Changing a game's code changes both sides at once: a stage page from an
  older build next to a newer server would drift between keyframes until it
  reloads.
- Somebody who sends only the dearest helping gift, over and over, can keep
  two of the games going for as long as they pay (penguins and capybara; it
  tires, but a new rescue arrives first).
- Records last one stream. Keeping the channel's all-time record needs a
  column, and can come later.
- TikTok's own LIVE Studio offers games that gifts act on, so the format is
  the platform's. The account risk is the one the whole product already has:
  TikTok says the creator answers for everything third-party tools do on
  their LIVE, realistic AI content must be labeled (the stage says it's an
  AI), and a LIVE that looks unattended may be shown to fewer people. The
  owner should be around.

## Alternatives considered

- **Let the model play.** Seconds of latency per move and thousands of
  tokens a minute, to play worse than twenty lines of code.
- **Send positions from the server at 30 Hz.** Simpler to reason about, but
  every hiccup of the network would show as a stutter.
- **A table of gift names per game.** More flavor for the gifts in it,
  nothing for the rest, and stale within a month.
- **Hearts help, the rest wrecks**, by the gift's name. The first version. But
  a viewer sees a drawing and a price, not a name, and a gift with a heart
  only in its drawing would have wrecked.
- **Let viewers pick a side first** (as in the tug of war). Better for a
  short round; over hours, nobody remembers which side they're on.
