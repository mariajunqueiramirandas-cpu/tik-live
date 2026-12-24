# ADR-0057: What gifts add up to, and the king of the live

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Amends:** ADR-0054 (the steps' prices and times, how gifts add up, the paid "dono da live"), ADR-0039 and ADR-0029 (whose message goes first, what a vote is worth)

## Context

The ladder of ADR-0054 went up to 29,999 diamonds. The owner's view, which
he knows from his lives: 1,000 coins from one person in five minutes is the
most he'll see. Prizes nobody reaches only fill the menu. He also asked for
gifts to add up over a fixed period instead of a sliding minute, and for
whoever gives the most to be king, with real advantages, "like a Roblox
game pass", for long enough to enjoy it.

## Decision

### Fifteen steps, up to 1,000

1, 5, 10, 20, 30, 50 and 99 stay. Above them: 149 the host is their biggest
fan, 199 names the host, 299 picks its mood, 399 a party, 500 the live
carries their name, 700 a plaque, 850 everything at once, 1,000 "zerou a
live". Nothing lasts over ten minutes, so the next person who pays gets
their turn. A gift far past 1,000 gets the last step for longer, up to three
times.

### Five minutes, from the first gift

Every gift gives its own step at once. The viewer's gifts also add up for
five minutes from the first, and when the sum climbs to a dearer step they
get that too, only the dearest when it passes several. Then it starts over.
The stage shows the last gifter's sum, the next prize and the clock. It
states a fact: the host is told never to read it out or say how little is
missing.

### The king is whoever gave the most

`runtime/king.ts`. By the same sum, from 20 diamonds. A reign lasts ten
minutes, and giving 20 or more again starts them over. Whoever passes the king takes
the crown, except in the first three minutes: then they take over when
those end, and the stage says who and when. The king is answered first,
picks the next game, and gets an entrance. The crown isn't for sale by
itself any more, and a deposed king doesn't get it back: it's a race.

### What giving buys, and what it doesn't

- **Sooner answers.** For ten minutes after a gift, the more they gave the
  sooner. The king goes first.
- **Heavier votes.** Any gift makes a vote count 2, 99 makes it 3, the
  king's counts 5. The vote card says so, always.
- **Never an answer in a quiz, a point or a place on the podium.** Those
  stay earned (ADR-0043). No chance either, and nothing staked.

## Measuring it

`bun apps/server/test/sim/live-sim.ts --minutes 60 --mix ladder`, two seeds,
against the version before (the same audience, gifts up to 1,000).

| An hour with | Answered, gave nothing lately | Answered, gave lately | Cost |
|---|---|---|---|
| 8 watching | 75% → 76% | 77% → 87% | +2% |
| 40 watching | 31% → 28% | 38% → 48% | +1% |
| 200 watching | 3.2% → 2.4% | 5.7% → 9.5% | +1% |

With 40 watching every prize bought was shown for all of its time. In the
fullest room (8 gifts a minute, more prizes than an hour holds) names and
titles still wait their turn when it ends.

## Consequences

- Someone who never pays waits longer in a busy room. The table says how
  much. A room full of people who are ignored is a room nobody pays to be
  seen in, so this is the number to watch in real lives.
- The king and the hour's top gifter can be different people. The king's
  sheet covers the other one while there's a king.
- While the robot plays (ADR-0053), gifts still count for the crown and the
  sum, and give no step.

## Alternatives considered

- **Give every step the sum passes.** A queue of prizes nobody can follow.
- **Wait for the five minutes, then give the best prize once.** Who pays has
  to see it happen.
- **The crown to the highest sum, at once.** Two people would take it from
  each other every few seconds, and neither would enjoy it.
