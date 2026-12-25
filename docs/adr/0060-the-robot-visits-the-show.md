# ADR-0060: The robot visits the normal show

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Amends:** ADR-0053 (the robot no longer has to take the whole show), ADR-0057 (sums pause during a visit), ADR-0059 (two more tags)

## Context

A live was either the normal show or the robot's games. The owner wants one
that is "basically how it was normally" with the robot's games added, and the
host deciding when.

## Decision

A third mode, `persona.arcadeMixed`, beside the two there were. All three are
on the character page, and in the studio for the live that's on. The default
stays the normal show. It's a separate field, so an older version of the code
reads a saved persona as a normal show.

### Who decides

- **The host calls it** with `[robot]`, from 5 minutes after the opening or the
  last visit, and may call the last run with `[back]` after 2 minutes.
- **The show calls it if the host doesn't**: at the end of a segment once 12
  minutes have passed, or at the first free moment after 20. `[stay]` holds it
  back at the 12, like any automatic game.
- **It never cuts anything short**: not a minigame, a podium, a vote, a
  challenge or a viewer's pick. When viewers' picks fill the show, the ones
  not opened yet wait from minute 20 on, and open when the robot goes.

A visit is one game: it ends with the first run that's over after 4 minutes.
Records and the games already played carry over to the next visit, within a
stream. The segment it came into goes on with the time it had left.

### Gifts around a switch

The same gift is a prize in one mode and helps or wrecks the robot in the
other, and viewers watch a few seconds behind. So:

- A banner says it 8 seconds before the robot comes in. Gifts are still prizes.
- For 12 seconds after a switch, in or out, a gift does **both**: what the old
  menu said and what the new one says. One meant for the robot that comes
  after it left hits it when it plays again in the same stream.
- A gift between two runs keeps the robot for one more, so it always lands.
- When the robot goes, the prize menu comes up at once.

### What was already running

| | During a visit |
|---|---|
| A viewer's five-minute sum | Its clock stops; gifts to the robot don't count in it |
| The king | Reigns on, by the same clock, and gifts to the robot count for the crown |
| A new king's pick, or one not opened yet | Waits, and opens after |
| Paint, clothes, voice, badge, plaque | Stay on stage, on their own clocks |
| Votes, challenges, minigames | The robot waits for them |

## Measuring it

`live-sim.ts --arcade off,mixed,on`, two hours, three audiences, small gifts,
a host that never calls (so only the fallback). Costs are estimates of
everything an hour spends:

| | Calm (8 watching) | Busy (40) | Full (200) |
|---|---|---|---|
| Visits an hour | 2.7 | 2.8 | 2.8 |
| Robot / minigames, share of the show | 26% / 36% | 26% / 34% | 27% / 34% |
| Messages answered, normal → mixed | 81% → 80% | 46% → 47% | 10% → 10% |
| Cost an hour, normal → mixed | US$ 0.81 → 0.80 | US$ 1.12 → 1.13 | US$ 1.36 → 1.39 |

With many gifts of 30 or more, viewers' picks take most of the show and the
robot gets 13% to 20% of it. When the real model calls it, only a real stream
shows.

## Consequences

- A visit can run past 4 minutes: it waits for the run to end, and gifts can
  keep it going.
- Everyone's own like goal against the robot starts over on each visit.
- A like goal reached during a visit isn't celebrated, as in ADR-0053.
