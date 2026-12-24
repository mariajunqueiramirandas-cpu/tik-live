export type Rgb = [number, number, number];

/** "#7CF5FF" → [0.486, 0.961, 1] (sRGB, 0..1). */
export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? [...clean].map((c) => c + c).join("") : clean;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToCss([r, g, b]: Rgb, alpha = 1): string {
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`;
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Perceived lightness (0..1), for picking readable ink colors. */
export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The paredão's own color: vermilion, the hottest a wall gets before the host's cyan stops popping off it. */
export const VERMILION = "#E8381B";

/**
 * The wall's paint for a look's background color (ADR-0052). Backgrounds
 * were picked for a dark sea; on painted wood the same hue has to be bright
 * enough to take light. The stock background gets the paredão's vermilion.
 */
export function wallPaint(background: string): string {
  if (background.toUpperCase() === "#0B0420") return VERMILION;
  const [r, g, b] = hexToRgb(background);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const spread = max - min;
  if (spread < 0.02) return "#4A4A50";
  const hue = max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  const chroma = 0.72;
  const x = chroma * (1 - Math.abs((hue % 2) - 1));
  const low = 0.1;
  const [pr, pg, pb] = hue < 1 ? [chroma, x, 0] : hue < 2 ? [x, chroma, 0] : hue < 3 ? [0, chroma, x] : hue < 4 ? [0, x, chroma] : hue < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return `#${[pr, pg, pb].map((v) => Math.round((v + low) * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}
