# ADR-0071: The music has a volume, and starts low

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** ADR-0055 (the show's music)

## Context

The owner said the music is far too loud. Its level was a constant in the
stage: a creator could turn it on or off, nothing between.

## Decision

- `persona.sound.volume`, 0 to 100, with a slider in the studio's "Música" pane
  and in Personagem › Voz e som. It applies to the live on air.
- **Unset is 50, about 12 dB under what it was**, for everyone, existing hosts
  included. 100 is the old level. The slider is squared, so equal steps sound
  roughly equal.
- The music still ducks to 30% under speech, on top of the volume.
- The stage applies it last, after the analyser, so the bars that move with the
  music look the same at any volume.
- It travels in the `dj` message. The same track sent again with another volume
  changes only how loud it is, and a stage that connects late gets it too.

Sound effects keep their level.

## Consequences

- Stages open during the deploy keep the old level until they reload.
- The default was chosen by calculation, not by ear on a phone.

## Action items

- [ ] Listen on a phone during a real live and adjust `DJ_VOLUME_DEFAULT`.
