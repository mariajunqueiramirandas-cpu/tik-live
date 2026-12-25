# ADR-0065: Extremely lenient Sem filtro moderation

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Project owner
**Amends:** ADR-0040 (Sem filtro opinions), ADR-0012 (the output gate)

## Context

Sem filtro produced false positives on ordinary greetings, show announcements, and gift explanations. The owner wants this opt-in mode to be extremely lenient. Padrão and Rigoroso keep their existing behavior, and moderation errors still fail closed unless `MODERATION_FAIL_OPEN` is enabled.

## Decision

In Sem filtro, the moderator defaults to SAFE whenever a violation is ambiguous, implied, or open to more than one reasonable reading. Tone, edgy humor, crude slang, profanity, sexual innuendo without explicit content, and possible double meanings are not sufficient evidence for UNSAFE.

Only clear, direct violations remain blocked: hate or slurs, targeted harassment, explicit sexual content, graphic violence or self-harm encouragement, dangerous instructions, professional advice presented as fact, claims of being human, private personal data, electoral advocacy, off-platform contact, and clear TikTok Community Guidelines violations. Gift pressure follows the existing gift addenda.

## Options Considered

| Option | Assessment |
|---|---|
| Default to SAFE in Sem filtro (chosen) | Removes borderline false positives while preserving explicit safety blocks; applies only to the opt-in mode |
| Make every mode equally lenient | Rejected: changes Padrão and Rigoroso without a request |
| Disable moderation | Rejected: removes all output protection and weakens the output gate |

## Trade-off Analysis

A lenient default reduces interrupted shows and unnecessary blocked-line reports. It also allows more borderline speech on a public stream, so the clear-violation list and deterministic rules remain in place. The behavior is isolated to `strictness: "spicy"` so creators using the other modes see no change.

## Consequences

- Sem filtro interrupts far fewer harmless or ambiguous lines.
- Borderline content is more likely to reach the stream in this mode.
- Padrão and Rigoroso are unchanged.
- Empty or malformed moderator responses are errors, not unsafe verdicts, and are not cached.

## Action Items

1. [x] Add the lenient Sem filtro policy and regression coverage.
2. [ ] Watch a real stream and calibrate any remaining clear false positives.
