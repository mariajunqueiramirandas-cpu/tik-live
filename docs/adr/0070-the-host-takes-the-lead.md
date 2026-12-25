# ADR-0070: The host takes the lead

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** ADR-0012 (audience-aware pacing), ADR-0029 (when the final vote opens), ADR-0035 (games in talk segments), ADR-0040 (how often challenges come), ADR-0059 (when the host uses its controls)

## Context

The owner said the host needs to be far more proactive, and that the live
feels stuck in waits of about six minutes between games. Both came from
numbers and words in the harness:

- With one to four people watching, the host let 20 s of silence pass before
  it spoke, and 60 s with none. Most lives are that small.
- The brief for a quiet moment began "Nothing in chat needs you right now".
  The prompt said to answer and stop, and to use a vote, game or challenge
  "not every turn".
- An automatic talk segment runs five to eight minutes, up to five more when
  it does well, and had no game. The host itself could start one only every
  five minutes. Challenges came every six.

## Decision

- **Silence.** The host speaks up after 4 s with five or more people watching
  (was 7), 7 s with one to four (was 20) and 20 s with none (was 60). It still
  stops filling after ten minutes with nobody there.
- **The host is told to start something.** After 75 s with nothing for the room
  to do, whoever started the last thing, the brief of a
  quiet turn, or of an answer with nobody else waiting, says "Yours now, use one".
  It lists the vote, game, challenge or robot visit that's open, and `[stay]` and
  `[next]`, because keeping a good talk or leaving a dead one is a move too. At most
  once a minute, so other quiet moments keep their variety. The checks of
  ADR-0059 are the same: it can only do what the code allows.
- **Answers lead somewhere.** When chat is calm, the brief asks for an answer
  that opens the next thing. With people waiting, it's still answer and move on.
- **A games show never goes long without a game.** Once 2.5 minutes pass
  without one, a segment with no game of its own gets a short one (3 rounds). It
  waits for a challenge, a vote, a pick or a room event to finish. A show whose
  segments have no games gets none.
- **Shorter waits.** The host may start a game every 2 minutes (was 5).
  Challenges start at 3 minutes and come every 4 (was 4 and 6). The final vote
  opens 90 s before its segment ends (was 3 minutes), because no game runs
  over it.
- **The prompt** has a section on leading: always have something going, go
  after people by name, say things people have to answer.

## Measuring it

`live-sim.ts --controls scripted --mix roses`, three audiences of 60 minutes
each, before and after:

| | 3 watching | 8 watching | 40 watching | 200 watching |
|---|---|---|---|---|
| Silences over 10 s, an hour | 65 → 3 | 7 → 0 | 0 → 0 | 0 → 0 |
| Share of the time talking | 52% → 64% | 73% → 75% | 83% → 84% | 81% → 81% |
| Longest wait without a game | 8.0 min → 3.9 min | 8.7 min → 4.6 min | 11.8 min → 5.9 min | 10.8 min → 7.3 min |
| Typical wait without a game | 2.4 min → 2.1 min | 2.8 min → 2.2 min | 5.0 min → 3.5 min | 7.6 min → 3.0 min |
| Votes, games and challenges the host started, an hour | 4.0 → 4.7 | 5.3 → 4.3 | 4.3 → 1.7 | 1.3 → 1.3 |
| Messages answered | 89% → 87% | 85% → 81% | 56% → 54% | 12% → 10% |
| Age of an answer, 1 in 10 is older | 17 s → 19 s | 20 s → 24 s | 26 s → 27 s | 24 s → 22 s |
| Estimated cost, an hour | US$ 0.53 → US$ 0.66 | US$ 0.79 → US$ 0.82 | US$ 1.10 → US$ 1.12 | US$ 1.49 → US$ 1.49 |

The host's own starts hardly move, and fall in the medium room, because the show
now starts more by itself and each start resets the 75 seconds. The longest waits left are mostly the room's own event (ADR-0058), three
minutes in which chat is already playing.

**The model is a stand-in.** This measures what the harness allows, not whether
the real model's lines are bolder. That needs a real live.

## Consequences

- A small live costs more, since the host talks more.
- With more games, slightly fewer messages get an answer, and some wait longer.
- More games also means shorter stretches of plain talk. `[stay]` still holds
  games back for 90 seconds when the talk is good.

## Action items

- [ ] On a real live, read the "host controls" log: does the model start something when told to?
