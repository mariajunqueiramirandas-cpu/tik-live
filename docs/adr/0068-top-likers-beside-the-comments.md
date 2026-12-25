# ADR-0068: The top likers, beside the comments

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** ADR-0050 (nothing drawn below y 1310)

## Context

Liking is free and most of the room does it, but the stage names only the
first liker, and in a game not even that when up next needs the room. The
server already sends five.

ADR-0050 left everything below y 1310 empty, because TikTok's notices and
comments go there. A new screenshot of a real stream (920 × 2000) shows that
short comments and "entrou" notices take only the left side, up to about
x 600, and that TikTok's input bar starts at y 1908.

## Decision

- The top five likers of the last 15 minutes sit at x 660 to 1032, y 1384 to
  1840, always, at rest and in games (`LikersCard`).
- A long comment can run over the sheet's left side. So the sheet is black
  (comments are white), and the place's number is on that side: the order
  says it anyway.
- Its size never changes. The first free place says "Toque na tela!".
- Nothing a viewer needs to follow the show goes there. The rest of the area
  stays empty, and an e2e test checks both.

## Options Considered

| Option | Assessment |
|---|---|
| Right of the comments (chosen) | Uses empty space; a long comment covers part of it |
| A bigger card by the character | Always readable, but that column is full, more so in a game |
| Taking turns on the moment stage | The top three already do; it's gone during games |

## Consequences

- The first liker shows twice at rest. The strip by the character stays, for
  when comments cover the sheet.
- Phones shaped differently put the comments elsewhere.

## Action Items

1. [x] The sheet, and the e2e test for the area around it.
2. [ ] Look at it on a real live with a busy chat, and on an iPhone.
