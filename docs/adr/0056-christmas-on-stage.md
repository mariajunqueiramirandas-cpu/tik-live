# ADR-0056: Christmas on stage

**Status:** Accepted
**Date:** 2026-12-24
**Deciders:** Project owner

## Context

The owner goes live on Christmas Eve and wants the show dressed up for it,
without having to remember to turn anything on or off.

## Decision

**The show dresses up by itself on December 24 and 25**, in the channel's
time zone (São Paulo when it has none), unless the owner turns off "Visual
de Natal" on the character page (`persona.christmas`, on when unset).

- **One rule, in one place** (`festiveAt` in `packages/shared`). The channel
  manager asks it every few seconds and tells the stages with a `festive`
  message, so it comes and goes on a server that's already running, in the
  middle of a stream, and for a stage that connects late.
- **The wall's part is behind everything.** Lights along the top boxes, down
  both edges and around the host's speaker, and light snow, draw right over
  the wall (`stage/festive.ts`). Cards, games, stickers, the caption and
  the face go over them. Snow thins out where the caption goes and stays
  clear of the AI notice.
- **It's still the paredão (ADR-0052):** flat inks and black outlines, slow
  lights, no gold.
- **The hat gives way to gifts.** An outfit a gift bought (ADR-0054) replaces
  it, and it drops back on when that ends.
- **Cheap to draw:** two instanced draws and one sprite. Motion is in the
  vertex shader. The quality governor thins the snow with the other
  particles. The code loads only when it's on.
- **The host gets one line** in its brief on the turns where it picks the
  subject (opening, filler, a new segment): festive rather than religious,
  and no repeated greetings. Answers to viewers don't carry it.

## Consequences

- Another date means another entry in `FESTIVE` and its own drawing.
