import { GAME_KINDS, type GameKind } from "@tik-live/shared";

/**
 * What the host can do to its own show (ADR-0059), written as a tag in a line
 * of speech, the way effects are: `[vote: Pizza ou hambúrguer? | Pizza |
 * Hambúrguer]`. Reading a tag decides nothing: `HostControls` does.
 */
export const CONTROL_NAMES = ["start", "vote", "game", "challenge", "show", "stay", "next", "later", "robot", "back"] as const;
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
  | { name: "later"; idea: string }
  /** The robot comes in to play, and goes after the run it's on (ADR-0060). */
  | { name: "robot" }
  | { name: "back" };

/** What the host just told viewers would happen: if it can't, the line can't air either. */
export const ANNOUNCED: ReadonlySet<ControlName> = new Set(["start", "vote", "game", "challenge", "robot", "back"]);

/** The longest a tag may be; past it, an open bracket is just a bracket. */
export const TAG_MAX = 240;
const TITLE_MAX = 60;
const OPTION_MAX = 22;
const IDEA_MAX = 160;

/** Small models slip: another bracket, no colon, a stray space. Each of these still says what it means. */
const NAMES = [...CONTROL_NAMES, "rob[oô]"].join("|");
/** Where a name ends: `\b` doesn't know that "ô" is a letter. */
const END = "(?![a-zà-ú0-9_])";
const TAG = new RegExp(`\\[\\s*(${NAMES})${END}\\s*:?\\s*([^\\]]*)\\]|[({]\\s*(${NAMES})\\s*:\\s*([^)}\\]]*)[)}\\]]`, "i");
/** Every tag in a text, whole or cut short, right or wrong: none of it is ever spoken. */
const ANY_TAG = new RegExp(`${TAG.source}|\\[\\s*(?:${NAMES})${END}[^\\]]*$|[({]\\s*(?:${NAMES})\\s*:[^)}\\]]*$`, "gi");
const OPENS = new RegExp(`^(?:\\[|[({]\\s*(?:${NAMES})\\s*:)`, "i");

/** How each control is written, as the brief shows it: a small model copies better than it remembers. */
export function tagExample(name: ControlName, messageId?: string): string {
  switch (name) {
    case "vote":
      return "[vote: pergunta? | opção | opção]";
    case "challenge":
      return "[challenge: likes] or [challenge: chat PALAVRA]";
    case "show":
      return `[show: ${messageId ?? "e12"}]`;
    case "later":
      return "[later: ideia]";
    default:
      return `[${name}]`;
  }
}

export function isControlTag(tag: string): boolean {
  return TAG.exec(tag)?.[0] === tag;
}

export function withoutControlTags(raw: string): string {
  return raw.replace(ANY_TAG, " ");
}

/**
 * A tag starting at `at`: the index of its last character, -1 while it's
 * still arriving, or undefined when there's none. One that never closes ends
 * at its line break, or is left to `withoutControlTags`.
 */
export function tagEnd(text: string, at: number): number | undefined {
  const rest = text.slice(at, at + TAG_MAX);
  if (!OPENS.test(rest)) return undefined;
  const end = rest.search(rest[0] === "[" ? /[\]\n]/ : /[)}\]\n]/);
  if (end === -1) return rest.length < TAG_MAX ? -1 : at + rest.length - 1;
  return rest[end] === "\n" ? at + end - 1 : at + end;
}

/** The first control in a piece of model text. "unreadable" when there's a tag that says nothing usable. */
export function controlTag(raw: string): HostControl | { name: ControlName; unreadable: true } | undefined {
  const tag = TAG.exec(raw);
  if (!tag) return undefined;
  const name = (tag[1] ?? tag[3] ?? "").toLowerCase().replace(/^rob[oô]$/, "robot") as ControlName;
  return read(name, plain(tag[2] ?? tag[4] ?? "")) ?? { name, unreadable: true };
}

function read(name: ControlName, text: string): HostControl | undefined {
  switch (name) {
    case "stay":
    case "next":
    case "robot":
    case "back":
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
      // "1) Pizza." is Pizza.
      const parts = text.split("|").map((part) => part.trim()).filter(Boolean);
      const bare = (part: string) => part.replace(/^\d\s*[).:-]\s*/, "").replace(/[.,;:]+$/, "").trim().slice(0, OPTION_MAX + 1).replace(/^(.{1,22})(?:\s.*)?$/, "$1");
      // Two options and no question: the options are the question.
      const [title = "", ...options] = parts.length === 2 && !parts[0]?.endsWith("?") ? [`${bare(parts[0] ?? "")} ou ${bare(parts[1] ?? "")}?`, ...parts.map(bare)] : parts.map((part, i) => (i ? bare(part) : part));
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
