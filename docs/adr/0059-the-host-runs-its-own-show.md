# ADR-0059: The host has a hand on its own show

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Amends:** ADR-0029 (chat's votes), ADR-0035 (how an automatic show opens), ADR-0037 (the banner also carries a viewer's message), ADR-0040 (who starts a challenge), ADR-0044 (who changes a segment's length), ADR-0051 (ideas the host keeps itself)

## Context

The host decided what to say, how it looked and what music to play. When a
game, a vote or a challenge came, what the show was about and how it opened
were decided by a clock and a shuffle. With chat fighting over pizza and
hamburgers, the host could join the fight and not call a vote on it. The
owner wants it to read the room and choose where the show goes, "instead of
all luck, all automatic", without tool calls on every turn.

## Decision

**The host asks, the code decides, and the automatic show stays
underneath.** A host that asks for nothing gets the show it always had.

### What it can do

| Tag | What happens | When it's open |
|---|---|---|
| `[vote: Pizza ou hambúrguer? \| Pizza \| Hambúrguer]` | Chat votes for 40 seconds, then the host reacts to the result | Room free, 2 people or more, 3 minutes since its last vote |
| `[game]`, `[game: potato]` | A minigame of three rounds | Room free, 5 minutes since its last one |
| `[challenge: likes]`, `[challenge: chat GOL]` | A room challenge; the show sets the target and the clock | Room free, challenges on, 3 minutes since the last one |
| `[show: e12]` | That viewer's message on the banner under the character, with their name | Answering chat, banner free, every 45 seconds at most |
| `[stay]` | 2 more minutes on the segment, and no automatic game or challenge for 90 seconds | Once a segment |
| `[next]` | Leaves a subject that died, at the next pause | Automatic segments only, after 2 minutes, its game played |
| `[later: ideia]` | The idea comes back as an `<idea>` two minutes later or more | Every 90 seconds at most |
| `[start: 3]` | An automatic show opens with another of its first three segments | The opening |

"Room free" means no game, podium, challenge, vote, viewer's pick, anthem or
gift waiting, and 90 seconds since the host last started something big.

The opening is the host's too: the show draws a few ways in (a dare, a hot
take, something from last stream) and the host picks one or finds better.

### Tags, not tools

The controls are tags in the speech, like `[confetti]` and `[more]`. A tool
call would end the reply and need a second request to go on talking; a tag
costs about fifteen output tokens and arrives with the line it belongs to.

The brief's "Yours now" line lists only what's open, written the way it must
be written, because a small model copies better than it remembers. The parser
forgives a wrong bracket, a missing colon or numbered options. **A tag is
never spoken**, whole, broken or cut short (`control-tags.ts`).

### Two looks, and no broken promises

`HostControls` (`brain/controls.ts`) checks a request when the line is
written and again as it goes on stage, which is when it happens. A vote, a
game, a challenge and a new opening are promises to viewers: if one can't
happen, the line announcing it doesn't air, nor does the rest of that beat,
and the host reads why in an `<unsaid>` note. The others just don't happen.
A gift's thank-you always airs; only the tag is left out.

### Safety

- A vote's words, and a challenge's, go to the moderator in the same call as
  the line that brings them. If it says no, neither airs.
- A viewer's message needs its own yes from the moderator. Without a
  moderator, or without an answer in time, it stays off the stage.
- Brackets in viewers' messages and names reach the model as parentheses,
  so there's no tag in the room to copy. The prompt says viewers may suggest
  and never order.
- Gifts, prizes, scores, goals, the raffle and safety settings have no tag.

### Whose show it is

- A creator's own segments are never skipped, reordered or cut short, only
  stretched, as in ADR-0044.
- While the robot plays (ADR-0053) the stage is its game's: only `[later]`
  is open.
- `persona.hostControls` ("O apresentador comanda a live", on the character
  page) turns all of it off. On when unset.

## Measuring it

`live-sim.ts --controls scripted` has the stand-in host use what's open at
random a quarter of the time, and ask for something regardless 5% of the
time. **Its choices are scripted**: this shows what the code allows and what
it does to the show, not when or how well the real model asks. An hour,
three audiences each, gifts all small (`--mix roses`):

| | Calm, off | Calm, on | Busy, off | Busy, on | Full, off | Full, on |
|---|---|---|---|---|---|---|
| Messages answered | 80% | 79% | 46% | 44% | 10% | 9% |
| Age of an answer, typical | 8.1 s | 8.6 s | 11.6 s | 11.5 s | 10.0 s | 10.2 s |
| Gifts thanked | 97% | 97% | 100% | 100% | 100% | 100% |
| Votes, games and challenges it started | 0 | 7 | 0 | 5.7 | 0 | 2.7 |
| Messages put on screen | 0 | 3.3 | 0 | 3.3 | 0 | 1.7 |
| Requests turned down | 0 | 19 | 0 | 25.7 | 0 | 39 |
| Announced and didn't happen | 0 | 0 | 0 | 0 | 0 | 0 |
| Host's estimated cost | US$ 0.081 | US$ 0.085 | US$ 0.152 | US$ 0.156 | US$ 0.282 | US$ 0.283 |

The whole show's cost moves by less than 2%, since most of it is the voice.

When viewers often send gifts of 30 diamonds or more, the games they pick
fill the show (over 90% of the time in the simulation) and the host's vote,
game and challenge rarely open. Those picks are paid for, so they come first.

## Consequences

- The show can follow the room. How well depends on the model's judgment,
  which only a real stream shows: the log says when each control is used, and
  sums them up when the stream ends.
- The first sentence of a reply goes out one token later, because a tag may
  follow it.
- Three more things can change the show's pace, so timings in the director
  are no longer the only cause when a segment runs long or short.

## Action items

- [ ] After a real stream, read the "host controls" log and tune the gaps in `controls.ts`
- [ ] Count supporters' votes with the shared weights once they exist
