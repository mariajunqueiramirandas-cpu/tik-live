import { GAME_KINDS, type GameKind } from "@tik-live/shared";

/**
 * What the host can do to its own show (ADR-0056), written as a tag in a line
 * of speech, the way effects are: `[vote: Pizza ou hambúrguer? | Pizza |
 * Hambúrguer]`. Reading a tag decides nothing: `HostControls` does.
 */
export const CONTROL_NAMES = ["start", "vote", "game", "challenge", "show", "stay", "next", "later"] as const;
export type ControlName = (typeof CONTROL_NAMES)[number];

export type HostControl =
  /** Opens the show with another of its segments, by its number in the brief. */
  | { name: "start"; option: number }
  | { name: "vote"; title: string; options: string[] }
  /** Without a kind, the show draws one. */
  | { name: "game"; kind?: GameKind }
  | { name: "challenge"; kind: "likes" }
  | { name: "challenge"; kind: "chat"; word: string }
  /** Puts the viewer message with this id on screen. */
  | { name: "show"; id: number }
  | { name: "stay" }
  | { name: "next" }
  | { name: "later"; idea: string };

/** What the host just told viewers would happen: if it can't, the line can't air either. */
export const ANNOUNCED: ReadonlySet<ControlName> = new Set(["start", "vote", "game", "challenge"]);

/** The longest a tag may be; past it, an open bracket is just a bracket. */
export const TAG_MAX = 240;
const TITLE_MAX = 48;
const OPTION_MAX = 22;
const IDEA_MAX = 160;

const TAG = new RegExp(`\\[(${CONTROL_NAMES.join("|")})(?:\\s*:\\s*([^\\]]*))?\\]`, "i");

export function isControlName(name: string): name is ControlName {
  return (CONTROL_NAMES as readonly string[]).includes(name.toLowerCase());
}

/** The first control in a piece of model text. "unreadable" when there's a tag that says nothing usable. */
export function controlTag(raw: string): HostControl | { name: ControlName; unreadable: true } | undefined {
  const tag = TAG.exec(raw);
  if (!tag) return undefined;
  const name = (tag[1] as string).toLowerCase() as ControlName;
  return read(name, plain(tag[2] ?? "")) ?? { name, unreadable: true };
}

function read(name: ControlName, text: string): HostControl | undefined {
  switch (name) {
    case "stay":
    case "next":
      return { name };
    case "start": {
      const option = /^\d{1,2}$/.test(text) ? Number(text) : 0;
      return option ? { name, option } : undefined;
    }
    case "game": {
      if (!text) return { name };
      const kind = text.toLowerCase() as GameKind;
      return GAME_KINDS.includes(kind) ? { name, kind } : undefined;
    }
    case "challenge": {
      const [kind, word, extra] = text.split(/\s+/);
      if (kind?.toLowerCase() === "likes" && !word) return { name, kind: "likes" };
      // One short word: it's typed on a phone and printed big.
      if (kind?.toLowerCase() === "chat" && word && !extra && /^\p{L}{2,12}$/u.test(word)) return { name, kind: "chat", word: word.toUpperCase() };
      return undefined;
    }
    case "show": {
      const id = /^e?(\d{1,7})$/i.exec(text)?.[1];
      return id ? { name, id: Number(id) } : undefined;
    }
    case "later":
      return /\p{L}/u.test(text) && text.length <= IDEA_MAX ? { name, idea: text } : undefined;
    case "vote": {
      const [title = "", ...options] = text.split("|").map((part) => part.trim());
      const distinct = new Set(options.map((option) => option.toLowerCase())).size === options.length;
      // A number as an option would read as a ballot for another one.
      const fits = options.every((option) => /\p{L}/u.test(option) && option.length <= OPTION_MAX);
      return title && title.length <= TITLE_MAX && options.length >= 2 && options.length <= 3 && distinct && fits ? { name, title, options } : undefined;
    }
  }
}

/** Words for the stage: no emoji, markup or line breaks. */
export function plain(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, "")
    .replace(/[*_#`~<>\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
