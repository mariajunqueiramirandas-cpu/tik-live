# ADR-0064: The agent does not write TikTok LIVE Studio scenes

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner

## Context

[ADR-0048](0048-live-studio-bridge-reliability.md) made the agent write the
stage's Browser Source into TikTok LIVE Studio's saved scenes
(`TTStore/services.json`): a one-click dashboard action, a deferred save when
Studio was open, an automatic update when the stage key rotated, and a
readback with a `.lantern-backup` copy.

Studio owns that file. It reads `services.json` once at start-up and writes its
whole in-memory state back later, so a write made while Studio is open is
either ignored or overwritten. The write only worked while Studio was closed,
which is the opposite of when a creator is preparing a live, and it put the
agent in the business of editing scene graphs it did not create. The
"configured" badge also read the file, not Studio's live state, so it could
disagree with what the creator saw.

The owner's call is that Lantern stops trying to configure Studio's scenes.
The creator keeps their own scene layout; Lantern still drives the live and
the explicit actions the creator asks for.

## Decision

**The agent and server never write Studio's `services.json` and never add or
edit scene sources.**

- The stage source feature is removed end to end: the `inject_stage` bridge
  action, its dashboard button, the deferred `stagePending` save, and the
  automatic refresh after a stage-key rotation.
- The remaining Studio store access is read-only. The probe still reports the
  logged-in account and, when a scene already has a stage Browser Source,
  `stageInjected` and `stageSourceUrl`. The dashboard compares that URL with
  the host's current stage link and tells the creator to update the source
  inside Studio when it is stale.
- Explicit scene switching and source visibility actions stay. They are
  user-initiated Studio actions over the Stream Deck socket, not file edits.
  The bridge keeps no path to the scene file.
- Onboarding tells the creator to add the stage as a Browser Source once;
  changing the stage key no longer changes their scene.

## Options considered

- **Keep the deferred write** (ADR-0048's behavior). It works only while
  Studio is closed, fights Studio's own state, and can clobber a creator's
  scene. Rejected.
- **Keep only the one-click injection.** Same file ownership problem, and a
  creator who wanted the source would add it in Studio anyway. Rejected.
- **Patch Studio's in-memory scene over the action socket.** No protocol
  action was confirmed for creating a Browser Source; the socket exposes
  switching and visibility, not scene composition. Rejected as unproven.
- **Do nothing.** Leaves the agent editing scenes the creator did not ask it
  to edit. Rejected.

## Consequences

- A creator adds the stage Browser Source to their scene once, in Studio.
  Rotating the stage key means editing that source's URL in Studio; the
  dashboard reports the stale link instead of changing it.
- No `.lantern-backup` file, no pending write, no write/readback race, and no
  scene edit while Studio is running.
- The agent's only Studio inputs are the Stream Deck socket and read-only
  store reads; the cloud RTMP path is unaffected.
- This removes the stage-source write introduced by ADR-0048. The rest of
  that ADR (one client, one socket, no lost stops) stands.
