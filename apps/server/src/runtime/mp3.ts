/** Layer III bitrates in kbps by header index: MPEG 1, then MPEG 2 and 2.5. */
const BITRATES = [
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
] as const;
/** Sample rates by header index: MPEG 1. MPEG 2 halves them, 2.5 quarters them. */
const RATES = [44_100, 48_000, 32_000] as const;

interface FrameHeader {
  bytes: number;
  seconds: number;
}

/** The Layer III frame that starts at `at`, or null. */
function frameAt(data: Uint8Array, at: number): FrameHeader | null {
  if (at + 4 > data.length || data[at] !== 0xff) return null;
  const b = data[at + 1] as number;
  const c = data[at + 2] as number;
  // Sync, then the version (1 is reserved) and the layer (1 is Layer III).
  if ((b & 0xe0) !== 0xe0 || ((b >> 1) & 3) !== 1) return null;
  const version = (b >> 3) & 3;
  if (version === 1) return null;
  const mpeg1 = version === 3;
  const kbps = BITRATES[mpeg1 ? 0 : 1][c >> 4];
  const base = RATES[(c >> 2) & 3];
  if (!kbps || !base) return null;
  const rate = mpeg1 ? base : version === 2 ? base / 2 : base / 4;
  const bytes = Math.floor(((mpeg1 ? 144_000 : 72_000) * kbps) / rate) + ((c >> 1) & 1);
  return { bytes, seconds: (mpeg1 ? 1152 : 576) / rate };
}

/**
 * How long an MP3 plays, by walking its frames: right for constant and
 * variable bitrates, and for a file that was cut short. 0 when it isn't one.
 */
export function mp3Seconds(data: Uint8Array): number {
  let at = 0;
  // An ID3v2 tag comes first (its size is four 7-bit bytes).
  if (data.length > 10 && data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33) {
    at = 10 + (((data[6] as number) << 21) | ((data[7] as number) << 14) | ((data[8] as number) << 7) | (data[9] as number));
  }
  let seconds = 0;
  while (at < data.length) {
    const frame = frameAt(data, at);
    // Two in a row is a frame; one alone can be chance.
    if (frame && (at + frame.bytes >= data.length || seconds > 0 || frameAt(data, at + frame.bytes))) {
      if (at + frame.bytes > data.length) break;
      seconds += frame.seconds;
      at += frame.bytes;
    } else {
      at += 1;
    }
  }
  return seconds;
}
