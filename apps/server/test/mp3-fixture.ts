/** Frames of silence-sized MP3 (MPEG 1 Layer III, 128 kbps, 44.1 kHz: 417 bytes, 26 ms each) behind an ID3 tag. */
export function fakeMp3(seconds: number): Uint8Array<ArrayBuffer> {
  const frames = Math.ceil((seconds * 44_100) / 1152);
  const data = new Uint8Array(20 + frames * 417);
  data.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 10]);
  for (let i = 0; i < frames; i++) data.set([0xff, 0xfb, 0x90, 0x64], 20 + i * 417);
  return data;
}
