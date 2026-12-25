import type { Look } from "@tik-live/shared";
import { useId } from "react";

/** Shared by the public site, sign-in page and dashboard. */
export function LanternMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={Math.round(size * 28 / 26)} viewBox="0 0 26 28" fill="currentColor" aria-hidden>
      <path d="M13 0 25 7 13 14 1 7Z" />
      <path d="m1 10 5 2.92v10L1 20zm7 4.08 4 2.34v10L8 24.1z" fill="#999" />
      <path d="m25 10-5 2.92v10L25 20zm-7 4.08-4 2.34v10l4-2.32z" />
    </svg>
  );
}

/** A host's colors as a tiny orb (or waveform), so hosts are recognizable in lists. */
export function HostSwatch({ look, size = 28 }: { look: Look; size?: number }) {
  const id = `swatch-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  if (look.character === "voice-line") {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden style={{ flex: "none" }}>
        <rect width="32" height="32" rx="9" fill={look.background} />
        <path d="M4 16c3 0 3-6 6-6s3 12 6 12 3-12 6-12 3 6 6 6" stroke={look.primary} strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M4 16c3 0 3 4 6 4s3-8 6-8 3 8 6 8 3-4 6-4" stroke={look.secondary} strokeWidth="1.5" fill="none" strokeLinecap="round" opacity="0.8" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden style={{ flex: "none" }}>
      <defs>
        <radialGradient id={id} cx="38%" cy="32%" r="72%">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.3" stopColor={look.primary} />
          <stop offset="1" stopColor={look.secondary} />
        </radialGradient>
      </defs>
      <circle cx="16" cy="16" r="13" fill={`url(#${id})`} />
    </svg>
  );
}
