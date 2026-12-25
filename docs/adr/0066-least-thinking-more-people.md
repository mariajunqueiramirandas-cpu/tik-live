# ADR-0066: The least thinking, more of the show, more people answered

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** ADR-0026 (effort and context budget), ADR-0051 (how many people a beat covers), ADR-0031 (when the show gets a beat)

## Context

Hosts run on Mistral 5 Nano. `HOST_EFFORT` was read from the environment but
never sent, so the model thought for as long as it does by default (LM Studio's
listing says `high`). Two things followed:

- Every line waited for the thinking, twice: the host's, then the moderator's.
- While a model thinks, replies come as lists of chunks. The chunk that ends
  the thinking also carries the first letters of the answer, and the host only
  read plain strings: "Hugo" went on air as "ugo". The chronicler and the game
  writer dropped such replies whole, so the show lost its summary and its notes
  about viewers, and games fell back to the offline bank.

The owner asked for thinking off, less delay, more context and more people
answered.

## Decision

- **Effort.** The host and the moderator ask for `low`, the least Mistral 5 Nano
  is listed as taking, so no request is spent on a `none` it would refuse.
  `HOST_EFFORT=none` stays available for models that can turn thinking off. A
  model that refuses its setting (400 or 422 naming it) gets `low`, then no
  setting, and the refusal is remembered. The chronicler and the game writer run in the
  background and keep the model's default.
- **Replies.** Every call reads text through `messageText`, which skips
  thinking chunks.
- **Context.** The conversation folds at 96k tokens (was 48k) and is cut at
  192k (was 96k), keeping 80 turns word for word (was 40). A turn's room shows
  32 messages (was 16) and 16 gifts and follows (was 10); a viewer comes with
  their last 6 messages (was 3) and 8 notes (was 4).
- **People.** A reaction covers up to 3 messages (was 2). With 3, or with 2 and
  more waiting, each gets one line of at most 6 words, past the persona's
  sentence limit if needed. The show takes its beat after 6 reactions (was 4).

## Options Considered

Simulated lives (`apps/server/test/sim/live-sim.ts`), 5 seeds of 15 minutes.
Share of messages answered, and median age of the answer:

| People per beat, words each, streak | Calm | Medium | Full |
|---|---|---|---|
| 2, as before, 4 | 81.9%, 7.5 s | 41.1%, 10.8 s | 5.4%, 10.0 s |
| 4, 8 words, 6 | 84.4%, 8.1 s | 41.8%, 14.2 s | 4.9%, 16.7 s |
| 2, 6 words when busy, 6 | 83.8%, 7.9 s | 44.7%, 9.9 s | 7.2%, 9.2 s |
| **3, 6 words when busy, 6 (chosen)** | **85.1%, 8.6 s** | **48.2%, 11.5 s** | **6.3%, 13.2 s** |

## Trade-off Analysis

Airtime is the limit, not how many messages a brief lists: four people per beat
answered fewer in a full room, and later. Short lines are what buys room. The
chosen mix answers the most in calm and medium rooms, at the price of somewhat
older answers. The simulator assumes the model keeps to the length it's given
and a fixed time to the first word, so it says nothing about the thinking.

Less thinking also means a moderator that weighs a line less. The rules that
run before it are unchanged, and errors still fail closed.

## Consequences

- A cached prefix twice as long can cost up to twice as much per turn, and a
  cache miss takes longer to read.
- The host still thinks a little before it speaks, so some delay stays.

## Action Items

1. [x] Send the effort, read chunks, raise the budgets, cover more people.
2. [ ] On a real live, check that Mistral 5 Nano takes `low`, and the time to the first word.
