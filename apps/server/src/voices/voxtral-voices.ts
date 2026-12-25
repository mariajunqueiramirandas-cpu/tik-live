/** A Voxtral TTS voice creators can pick. */
export interface VoxtralVoice {
  /** Voxtral's voice id (preset name or custom voice id). */
  id: string;
  name: string;
  description: string | null;
  tags: string[];
}

export const VOXTRAL_VOICE_ID = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Voxtral 3 presets available in every workspace. Operators can add custom
 * workspace voices with VOXTRAL_TTS_VOICES.
 */
export const VOXTRAL_VOICES: VoxtralVoice[] = [
  {
    id: "voice_480",
    name: "Gabriela",
    description: "Voz feminina em português, com emoções controladas por tags no texto.",
    tags: ["feminina", "português", "predefinida"],
  },
];

export const DEFAULT_VOXTRAL_VOICE = VOXTRAL_VOICES[0]!.id;

/** Parses `id=Name, id=Name` into a voice list; returns an error message on a bad entry. */
export function parseVoxtralVoices(raw: string): VoxtralVoice[] | string {
  const voices: VoxtralVoice[] = [];
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) return `entry "${trimmed}" is not id=Name`;
    const id = trimmed.slice(0, eq).trim();
    const name = trimmed.slice(eq + 1).trim();
    if (!VOXTRAL_VOICE_ID.test(id)) return `voice id "${id}" is invalid (letters, digits, _ and -, up to 64 characters)`;
    if (!name) return `voice "${id}" has no name`;
    voices.push({ id, name, description: null, tags: [] });
  }
  if (!voices.length) return "the list is empty";
  return voices;
}
