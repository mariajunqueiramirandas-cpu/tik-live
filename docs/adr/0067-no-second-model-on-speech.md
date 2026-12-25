# ADR-0067: No second model on what the host says

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** ADR-0012 (the output gate), ADR-0016 (output safety), ADR-0065 (which rejected turning moderation off)

## Context

Each line the host wrote went to a second request, on the same model, before it
aired. The host's prompt already carries the safety rules and reads the chat.
The owner wants one model doing the job, without the second check.

## Decision

- The host's lines, and the words it puts on screen (votes, challenges), pass
  only the free checks: blocklist, links and contact info, names that sound
  rude, length.
- The moderator still reviews what viewers write for the stage (a nickname for
  the host, a message shown big) and game rounds, which are written ahead of
  time. None of it delays speech.
- The host's prompt gains the rules only the moderator had: dangerous
  instructions and self-harm.
- `MODERATION_SPEECH=true` brings the review of every line back.
- The site and the dashboard no longer promise a second check.

## Options Considered

| Option | Assessment |
|---|---|
| No review of speech, with a switch back (chosen) | One request per turn; what the prompt misses airs |
| Keep it | Safest. In simulation it costs nothing up to about 1.2 s, because the voice is made at the same time |
| `MODERATION_ENABLED=false` | Also loses viewers' nicknames and messages on stage, which are refused without a moderator |

## Trade-off Analysis

A viewer who talks the host into something now has only the prompt and the
word checks against them, and a bad line can cost the TikTok account. The
delay saved depends on how slow the moderator is on a real live, which hasn't
been measured.

## Consequences

- Fewer requests: one less for every sentence.
- A moderator that is down no longer silences the host.
- The care level (Rigoroso, Padrão, Sem filtro) acts on speech through the prompt alone.

## Action Items

1. [x] Take the moderator off speech, move its missing rules to the prompt, fix the copy.
2. [ ] Read the first lives' transcripts for lines that shouldn't have aired.
