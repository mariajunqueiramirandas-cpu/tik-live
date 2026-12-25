# ADR-0062: Public studio demo and shared visual identity

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** [ADR-0011](0011-design-direction.md) for the landing page and [ADR-0061](0061-dashboard-workspace.md) for the shared theme

## Context

The owner wants the public page to look like the dashboard. Creators also
need to see how an AI host responds to a viewer before setting up an account.

## Decision

Share the dashboard's Geist typography, neutral colors, mark and character
covers. Keep the landing page prerendered, with prices supplied by the server.
Show the real stage next to a simulated chat. Let visitors try a question,
a follow or a rose locally, with no login, TikTok action or paid request.

## Options Considered

### Local studio demo (chosen)

| Dimension | Assessment |
|---|---|
| Interaction | A visitor can trigger a reaction and see the reply |
| Cost | WebGL rendering in the browser while the demo runs |

### Static studio image

| Dimension | Assessment |
|---|---|
| Interaction | Shows the layout without reactions |
| Cost | One image and no renderer |

## Trade-off Analysis

The demo shows the product in use. Keeping it local avoids collecting
messages and allows the page to work without provider credentials.

## Consequences

The broadcast retains its own typography and colors. The page starts
with a still preview for visitors who prefer reduced motion. Character
links lead straight to the creation form with the selected preset.

## Action Items

- [x] Verify server-rendered prices and local demo interactions.
- [x] Check mobile layout, reduced motion and accessibility.
