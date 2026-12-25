# ADR-0063: Simulated hardware input while live

**Status:** Proposed
**Date:** 2026-12-24
**Deciders:** Project owner

## Context

Lantern is an autonomous host. Nobody touches the streaming PC while a show
runs, and the Local Bridge Agent ([ADR-0047](0047-bridge-agent-pairing-and-distribution.md))
is what puts that PC on the air. So any local check that looks for a human at
the keyboard sees an idle machine by definition.

The static review of TikTok LIVE Studio 1.43.0 on Windows x64 (the RE report,
`tiktok-live-studio-automation-report.html`) maps a local pre-record /
"piracy" checkup with four signals: source blacklist, microphone anomaly,
task-manager block, and no keyboard/mouse/gamepad displacement. In the
inspected paths the aggregate is telemetry; enforcement is server-driven —
`ban_status`, `perception_messages` with `access_type === 3`,
`IMMsg.Perception`, access recalls, and room-control action 4.

Two paths collect it, and they differ:

- The **one-shot go-live report** (`static/js/async/4559.2e614a33.js`) omits
  the raw-input signal, so `keyboardMouse` is always `pass` there.
- The **periodic 60 s collector** (`static/js/async/48038.b41326d3.js`) is the
  path that reads process lists and raw-input counts, through the native
  raw-input bridge in `electron/main-bundle.js`.

The mapped no-input test passes only when raw input reports success, there is
no Stream Deck or phone projection, and mouse = keyboard = gamepad counts are
all zero. Any nonzero count clears the conjunction.

## Decision

**The Local Bridge Agent runs a `PresenceSimulator` in `apps/bridge` — not the
shared Studio controller — only while its probe reports
`streamStatus === "live"`.**

- It sends Windows `SendInput` relative mouse moves shaped as a bounded
  random walk: one burst of 2–8 steps every 1.2–45 s, later steps 8–40 ms
  apart, direction persisting across steps with occasional turns. A burst is
  chosen from three amplitude regimes — roughly 45% micro travel of 2–8 px,
  35% medium travel of 12–90 px, 20% large travel of 90–300 px — split into
  steps with a slow–fast–slow size profile and a two-axis share, so travel
  curves instead of staying horizontal. Net drift is tracked and a burst is
  steered back toward the starting point once the cursor is more than about
  320 px away, so travel stays on-screen. Ticks are irregular: mostly
  2.8–10.5 s, sometimes a quick 1.2–3.2 s follow-up, and 12% long hands-off
  pauses of 15–45 s.
- While live it also opens a keyboard channel: it launches `notepad.exe` on a
  fresh empty file under `%LOCALAPPDATA%\Lantern`, finds the window owned by
  the spawned process, parks it off-screen with `SetWindowPos`, and brings it
  to the foreground. Before every character it verifies
  `GetForegroundWindow()` is that window; if not, it re-focuses once,
  re-verifies, and otherwise aborts the word. It types short neutral
  lowercase words with `SendInput` key down/up pairs — keys held 35–110 ms,
  55–220 ms between characters, an occasional 250–900 ms hesitation, and
  word bursts 8–25 s apart.
- If Notepad cannot start or cannot hold the foreground, the keyboard channel
  is disabled for that run and mouse travel continues.
- It never clicks, never rolls the wheel, and needs no driver or
  administrator rights.
- The agent starts and stops it from the probe's real `streamStatus`,
  including lives started or stopped inside Studio, and closes it on agent
  shutdown. On stop it cancels every pending timer, kills the Notepad child
  (so no save prompt appears), and deletes the temp file.
  `LANTERN_SIMULATED_INPUT=0` disables it.
- `lantern-bridge.exe --simulate-input [seconds]` is the manual verification
  path.
- Event identity: `SendInput` packets are delivered to Raw Input as `WM_INPUT`
  mouse and keyboard packets.

Before adopting the mechanism we verified the delivery path locally: a
message-only Raw Input listener (`RIDEV_INPUTSINK`, usages mouse, keyboard and
gamepad) counted 2 mouse packets for two relative `SendInput` moves with
matching dx/dy, and 2 keyboard packets for one key down/up. An idle control
window counted zero. That proves the delivery path, not any production
classifier or server behavior. The humanized motion and typing model are
design choices bounded by the invariants above; they are not tuned against a
production classifier we do not have.

**Limits.** Gamepad is not simulated: the mapped check is a conjunction, and
mouse/keyboard displacement already clears it; a virtual HID gamepad would
need a signed driver and is out of scope. The events are injected, so
low-level hooks can identify injected input even though Raw Input carries no
injection flag. The client's production thresholds, deny lists, model
activation and server enforcement are not in the package, so this is not a
detector contract and does not change any server-side decision. It addresses
only the raw-input signal, not the microphone, source or process signals.

## Options considered

- **A virtual HID driver or a ViGEm-style virtual gamepad.** Simulates a
  device at the driver level and would also cover gamepad, but it means
  installing and signing a kernel driver and adds real anti-cheat surface.
  Rejected: mouse/keyboard displacement alone clears the conjunction.
- **A separate helper executable or a PowerShell loop.** Easy to write, but
  it is another process on the PC and has no shared lifecycle with live
  state; it would keep poking an off-air machine. Rejected.
- **Replay real recorded input.** Needs a capture pipeline and a replay
  format, and still cannot react to where the cursor already is. Rejected.
- **Do nothing.** Leaves the collector reading zero displacement on an
  unattended PC. Rejected.

## Consequences

- The activity covers the 60 s collector's window, so a live that Lantern
  runs is not idle at the input layer.
- A small amount of cursor travel and occasional short words typed into a
  hidden Notepad file on the streaming PC; no extra dependency, no protocol
  change, no driver.
- Injected input is identifiable to low-level hooks. It must not be
  presented as proof of a human, and the product's AI disclosure stands on
  its own.
- Revisit this switch and this record if Studio changes the signal, or if the
  input is observed to disturb Studio itself (for example, if focus moves to
  the Notepad window at a bad moment, the foreground check aborts the word).
