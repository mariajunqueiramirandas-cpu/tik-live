# ADR-0069: Likes move the room on to the next event

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** ADR-0058 (what happens after a taste)

## Context

Likes open a 45-second taste of the room's event (ADR-0058). After it, the
room went back to filling for the same event: only the full event, opened by
diamonds, led to the vote on the next. In a room that likes a lot and gives
little, the goal never changed. A simulated 90 minutes of a small room
reached the like goal 11 times, all 11 for "A IA obedece".

## Decision

When a taste ends, chat votes on the next event, for free, as after a full
one. The event that just played goes to the end of the line. Diamonds already
in the bar stay in it and count toward the event chat picks.

## Options Considered

| Option | Assessment |
|---|---|
| Vote after a taste (chosen) | The goal changes every time, and the room decides; whoever gave has a heavier vote (ADR-0057) |
| Go to the next one without a vote | Simpler, but changes what people gave toward without asking |
| Likes and diamonds each with an event of their own | Two events to explain on a card people read in two seconds |

## Consequences

- The same 90 minutes now go through all eight events before one repeats.
- Someone who gave toward one event may see their diamonds open another.
- The like target still follows the room's pace, so in a steady room the
  number can stay the same while the event changes.

## Action Items

1. [x] The vote after a taste.
