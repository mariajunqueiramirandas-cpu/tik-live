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
 * The built-in voices: Brazilian Portuguese voices from Voxtral TTS's preset
 * library. Each was checked for a native Brazilian accent, the same speaker
 * from line to line, and live-host energy. The names are ours.
 */
export const VOXTRAL_VOICES: VoxtralVoice[] = [
  {
    id: "pt_br_female_casual",
    name: "Bia",
    description: "Animada e carismática, com um sotaque brasileiro leve. Fala direto com quem está assistindo.",
    tags: ["feminina", "animada", "brasileira"],
  },
  {
    id: "pt_br_female_cheerful",
    name: "Joana",
    description: "Clara e simpática, com sotaque neutro brasileiro.",
    tags: ["feminina", "clara", "simpática"],
  },
  {
    id: "pt_br_female_confident",
    name: "Carol",
    description: "Confiante e sorridente, com jeito de influenciadora.",
    tags: ["feminina", "confiante", "elegante"],
  },
  {
    id: "pt_br_male_casual",
    name: "Theo",
    description: "Jovem e cheio de energia, ótimo para games e reações.",
    tags: ["masculina", "jovem", "enérgica"],
  },
  {
    id: "pt_br_male_deep",
    name: "Samuel",
    description: "Grave e acolhedor, com um leve rouco.",
    tags: ["masculina", "grave", "acolhedora"],
  },
  {
    id: "pt_br_male_friendly",
    name: "Lucas",
    description: "Tranquilo e próximo, como um papo entre amigos.",
    tags: ["masculina", "jovem", "tranquila"],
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
