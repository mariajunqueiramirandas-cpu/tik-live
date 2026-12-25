# ADR-0058: What the room unlocks

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Supersedes:** ADR-0036 (the like and gift goals), and the room's party of ADR-0054

## Context

"Missing 380 diamonds" said a number and never what for. The owner found the
goals meaningless and asked for much better ones. Someone who arrives in the
middle should get it in two seconds on a phone: what's filling, with what,
and what happens when it's full.

## Decision

**A goal is an event.** It has a name, a picture, something that happens to
the show, and a word chat types to take part. Eight in the show: Tomatada,
Final da Copa, Live assombrada, Tribunal da IA, Baile da galera, A IA
obedece, Pane no sistema, Novela das oito. Four hit the robot's game
(ADR-0053): Apocalipse, Anjo da guarda, Enxame, Cabo de guerra.

**Two bars, two jobs.** Diamonds from everyone together open the event for
three minutes (one in the robot's games). Likes open a 45-second taste of the
same event, and while an event is on, each full bar of likes adds 30 seconds,
up to two minutes. In the robot's games likes keep the race they already have.

**Marks on the way.** At a third and two thirds of the diamond bar the room
gets a small piece of the event at once.

**It lands.** A poster with the event, what it is and who took it there, then
the event with its clock. It waits for a game, a podium, a challenge or a
viewer's own pick to finish; the show's games wait for it.

**Chat chooses the next**, for free, in 30 seconds, by typing a word (numbers
belong to the games). Votes weigh what they do everywhere (ADR-0057), and the
card says so. The one that lost comes back soon.

**Targets follow the room.** First from how many are watching, then from the
last minutes' pace, asking a little more than that. One gift counts at most
500 toward the pace. A target never goes up on people who are on their way,
and comes down when it's too much. A target set in the persona is kept, and
is now what each event takes.

**One huge gift** opens one event, a minute longer for each extra goal it was
worth (up to three), and the next bar starts at most half full.

**Gifts come first.** The event's paint, clothes, voice and party show only
where no gift has bought them.

It all runs in code: the host's lines are the only tokens. No luck, no false
urgency, no begging.

## Consequences

- `room` and `throw` join the stage protocol; `goals` fills from zero.
- Words typed for an event don't reach the host as messages, so a flood of
  "TOMATE" costs nothing.
- Adding an event is an entry in `packages/shared/src/room.ts`, a note for
  the host, and a drawing.
