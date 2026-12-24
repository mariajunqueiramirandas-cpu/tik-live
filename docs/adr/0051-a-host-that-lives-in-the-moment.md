# ADR-0051: A host that lives in the moment

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner
**Amends:** ADR-0022 (turn length, what gives way), ADR-0026 (the director's order, what the conversation keeps, the fold budget), ADR-0031 (questions the host comes back to), ADR-0033 (what the chronicler writes), ADR-0040 (announcing challenges), ADR-0046 (gifts first becomes the default of a setting)

## Context

The owner wants a host that's more spontaneous and vivid, one that doesn't
carry a long line of things to say that no longer fit what's happening, and
wants it to use fewer tokens.

We ran the real director, triage, turn engine and speech pipeline through a
simulated LIVE (see [Measuring it](#measuring-it)). On a busy stretch (15
messages and 2 gifts a minute) the old host answered 17% of the messages,
and the typical answer was **29 seconds** old. Three things in the design
caused it, and no single constant would have fixed them:

- **It worked through a list.** `Director.chooseTurn` was a fixed ladder
  (gifts, game, vote, cue, request, segment, chat, milestone, filler), and
  triage gave equal messages out oldest first. Whatever waited longest went
  next, questions that expired were put back ("owed"), and show cues never
  expired: with a full chat, 13 of 16 challenges were announced after they
  had ended.
- **It wrote speeches.** A turn wrote up to four sentences at once. The last
  one aired 8 to 13 seconds after the host had looked at the room, and
  nothing checked whether it still made sense.
- **It opened every stream the same way.** Ideas, calls to passers-by and
  challenges went in the same order each time, and the gift brief dictated
  the same shouts.

And every turn re-read the full brief of every past turn: the clock, the
audience, the game's state, all of it only true back then.

## Decision

One rule replaces the ladder and the queues: **the host says what is worth
most right now, one short beat at a time, and looks again before the next.**

### The floor

`brain/floor.ts`. Each time the host is free, the director lists every
**moment** it could take (`moments()`): the gifts waiting, a game round, a
vote, a challenge, the owner's request, chat, a goal, the host's unfinished
thought, the next segment, filler. Each has a **worth** at that instant, and
the one worth most gets the beat. Chat's worth is triage's score, and it
halves every 12 seconds for a remark and every 20 for a question.

- Nothing is owed a turn for having waited. The "owed question" machinery is
  gone; a question nobody reached in a minute is let go.
- Below `WORTH_SAYING` the host stays quiet.
- The show's clockwork keeps its old order at the top, because it's
  time-bound. What changed is that a challenge or a pick is only announced
  with at least 12 seconds left on its clock, and with the time that's
  really left.

### Beats

A turn is one or two sentences (`beatSentences`). The opening, a game round,
the owner's request, an anthem and a big gift keep their room. When a story
needs more, the host ends with **`[more]`** and the rest becomes a `thread`
moment: worth picking up for a few seconds, for three beats at most, and
only if nobody said anything better meanwhile.

### Three chances to let go

1. **Before writing:** worth has faded, so it never gets the floor.
2. **While it's on stage:** the end of a beat is worth less every second;
   when someone waiting is worth more, the lines still queued are dropped
   (`Director.letGo`). The sentence playing always finishes, and the next
   beat is written meanwhile, so there's no gap. A line that answers someone
   who hasn't been answered yet stays.
3. **Right before it airs:** `SpeechPipeline` asks each line if it still
   fits (`stillFits`). Loose talk over 14 seconds old, or about something
   that ended, doesn't air. The host learns about it from an `<unsaid>` note.

### A slow mind, without another call

The chronicler already reads the show every few minutes. It now also returns
up to three **ideas**: a running joke, a story left open, something a viewer
said they'd do, each backed by a quote. A quiet moment comes back to one of
those before it reaches for a stock idea. They go in the room as data
(`<idea>`), never in the director's brief, because they may retell what a
viewer wrote. Stock ideas, calls and challenges start from another point
each stream.

### Whose turn when gifts and chat compete

"Gifts first" (ADR-0046) is the owner's decision and stays the default. It's
now the setting `safety.giftFloor` ("Vez dos presentes" on the safety page):

- **`first`**: every gift goes ahead of everything, at once, as before. The
  thank-you for a small one is a sentence, not a speech.
- **`balanced`**: gifts of 30 diamonds or more still do. Small ones gain
  worth as they wait, are thanked together or in the same breath as an
  answer, and don't cut the host off.

### Fewer tokens

Once a turn is over, the conversation keeps a one-line **memo** of its brief
instead of all of it. The brief comes after the cache breakpoint, so
replacing it doesn't cost a cache miss. The fold budget goes from 16k/32k to
12k/24k tokens and keeps 12 turns word for word instead of 8.

### Measuring it

`apps/server/test/sim/live-sim.ts` runs the real runtime on a virtual clock
with a stand-in model, voice, moderator and audience. The audience is the
same for the same seed whatever the host does, so versions can be compared;
a short run of it is part of the test suite. Real streams log a "stream
pulse" when they end: the age of the lines and answers, what they were
about, and the cost of the host, chronicler, games, moderator and voice
apart.

An hour of show, four audiences each, before and after:

| | Before | After, gifts first | After, balanced |
|---|---|---|---|
| **Calm** (4 messages, 0.3 gifts a minute) | | | |
| Messages answered | 76% | 79% | 79% |
| Age of an answer, typical | 12.1 s | 8.8 s | 9.7 s |
| Estimated cost an hour | US$ 0.201 | US$ 0.177 | US$ 0.178 |
| **Busy** (15 messages, 2 gifts a minute) | | | |
| Messages answered | 17% | 32% | 30% |
| Age of an answer, typical | 29.2 s | 13.2 s | 13.6 s |
| Answers to messages over 20 s old | 68% | 27% | 26% |
| Thank-yous, share of the talking | 39% | 13% | 10% |
| A gift waits, typical / slowest tenth | 3.5 / 12.9 s | 3.0 / 5.0 s | 8.9 / 33.7 s |
| Challenges announced after they ended | 5 of 10 | 0 of 9 | 0 of 9 |
| Estimated cost an hour | US$ 0.262 | US$ 0.253 | US$ 0.227 |
| **Full** (40 messages, 8 gifts a minute) | | | |
| Messages answered | none | 4% | 4.5% |
| Age of an answer, typical | no answers | 10.6 s | 11.1 s |
| Thank-yous, share of the talking | 94% | 54% | 33% |
| A gift waits, typical / slowest tenth | 10.2 / 15.6 s | 4.5 / 10.3 s | 10.4 / 31.3 s |
| Challenges announced after they ended | 13 of 16 | 0 of 3 | 0 of 8 |
| Estimated cost an hour | US$ 0.293 | US$ 0.339 | US$ 0.277 |

These are simulated: the latencies and the tokens per character are
assumptions listed in the file, and the stand-in model says nothing in
particular. They show what the host does with its time, not how funny it is.

## What stays, and what goes

| | |
|---|---|
| **Goes** | the ladder in `chooseTurn`; `takeLapsed` and the owed question; oldest-first between equal messages; show cues with no expiry; three- and four-sentence answers; full briefs in the history; the fixed shouts in the gift brief |
| **Stays** | triage's scores and filters; the append-only cached conversation; the sentence as the unit of speech; the safety gate; games, votes, challenges, segments and their clocks; memory; the chronicler |

The rest is good at its job. The trouble was only in how the next thing to
say was picked, how much was said at once, and that nothing was ever let go.

## Options considered

### Option A: Tune the ladder

| | |
|---|---|
| Pros | Small change |
| Cons | Each fix is another special case; anything new added to the show queues up the same way |

### Option B: Two models: a fast one that reacts, a slow one that plans

| | |
|---|---|
| Pros | The usual answer for "quick and deep" agents |
| Cons | Another call on every turn, a second conversation to keep cached, and two voices that drift apart. A one-line beat over the same cached conversation costs as little and stays in character. The slow half already existed: the chronicler |

### Option C: Let the model choose what to do each turn

| | |
|---|---|
| Pros | The most freedom |
| Cons | A game's clock and a gift's thank-you can't depend on a model's mood, and it can't be tested. The model does choose how to say it, when to pass and when to leave a thought open |

### Option D: The floor (chosen)

| | |
|---|---|
| Pros | One rule for everything; no extra call; new things only need a worth; plain code that tests can pin down |
| Cons | Worth values are judgment calls, tuned in a simulation until real streams say otherwise |

## Trade-off analysis

Looking again before each beat means more turns: 470 an hour instead of 333
on a busy stretch. Each one is cheaper, so the total falls on calm and busy
streams. With a full chat and gifts first it **rises by about 16%**: the host
thanks people almost one by one, and answers that a gift cuts off were
already written.

`balanced` gives a gift-heavy stream back to the show (a third of the
talking is thank-yous instead of half, and more challenges get to run), but
it doesn't get noticeably more people answered, and small gifts wait two to
three times longer. So gifts first stays the better default.

## Consequences

- The host moves with the room, and may leave an old question unanswered
  where it used to come back to it half a minute later.
- Stories take several beats and can be interrupted. That's the point, but a
  model that overuses `[more]` would ramble; three beats is the cap.
- With a full chat most messages still go unanswered: one voice can't answer
  40 people a minute. They're in the room the host sees.
- The prompt changed, so the prompt cache starts cold once after the deploy.

## Action items

1. [x] The floor, beats, `[more]`, letting go, ideas, memos
2. [x] `giftFloor` setting and its control on the safety page
3. [x] The simulation, a regression test on it, and the stream pulse log
4. [ ] Compare the first real streams' pulse with the simulation and tune
   `WORTH` and the half-lives
5. [ ] Listen to a recording for overused `[more]` and for repeated gift lines
