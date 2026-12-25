# ADR-0061: Dashboard workspace and character templates

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Supersedes:** [ADR-0042](0042-dashboard-visual-refresh.md) for the dashboard
**Amends:** [ADR-0011](0011-design-direction.md) for dashboard typography, color and navigation

## Context

New creators need a way to explore characters before they have a host.
During a live session, creators need to find the right studio, check the
audience and act on problems quickly. The owner asked for the visual
restraint of Vercel and Cursor across both workflows.

## Decision

Load Geist and a neutral dark theme from the dashboard entry point.
Use white for primary actions, green for live status and red for stop
and error states. Keep the stage preview in the character's own colors.

Show live counts and monthly usage above the host list. When the list
is empty, use that space for the first creation action. The template
gallery reads the existing presets and links to the creation form with
a preset ID. The creator can review the selection before submitting.
The sidebar, mobile drawer and command palette all lead to the gallery.

Use the space available beside the sidebar to choose the column count.
Keep pause and speech controls beside the live preview and chat. Put show
tools, audience goals and rankings in rows below them. On phones, stack
the tools and keep the pause button at the bottom of the screen.

## Options Considered

### Dashboard theme and shared preset gallery (chosen)

| Dimension | Assessment |
|---|---|
| Scope | Dashboard routes, including dialogs and mobile navigation |
| Maintenance | Each new preset needs a cover matching its ID |
| Data | Existing channel, billing and preset data |

### Change the shared theme alone

| Dimension | Assessment |
|---|---|
| Scope | Also changes pages that share the base stylesheet |
| Maintenance | Fewer styles to maintain |
| Data | Leaves discovery inside the creation form |

## Trade-off Analysis

A separate theme keeps the public site and broadcast typography stable.
It adds a dashboard stylesheet and one self-hosted font. Static covers
let people browse several characters without starting a WebGL preview
for each one.

## Consequences

The gallery illustrations represent each character's mood. The creation
form and studio show the actual stage. No schema or protocol changes
are needed.

## Action Items

- [x] Check the overview with an empty account and a simulated live host.
- [x] Cover template selection on mobile and run accessibility checks.
