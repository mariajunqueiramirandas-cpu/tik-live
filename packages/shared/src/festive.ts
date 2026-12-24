import type { Persona } from "./persona";

/** What the show is dressed up for (ADR-0056). */
export const FESTIVE = ["natal"] as const;
export type Festive = (typeof FESTIVE)[number];

const DEFAULT_ZONE = "America/Sao_Paulo";

/** The month and day where the host lives; São Paulo when it has no time zone, or one this runtime doesn't know. */
function monthDay(at: number, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, month: "2-digit", day: "2-digit" }).formatToParts(at);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    return `${get("month")}-${get("day")}`;
  } catch {
    return timeZone === DEFAULT_ZONE ? "" : monthDay(at, DEFAULT_ZONE);
  }
}

/** The dress-up that's on at `at`: Christmas on December 24 and 25, unless the owner turned it off. */
export function festiveAt(persona: Pick<Persona, "christmas" | "timezone">, at: number): Festive | null {
  if (persona.christmas === false) return null;
  const day = monthDay(at, persona.timezone ?? DEFAULT_ZONE);
  return day === "12-24" || day === "12-25" ? "natal" : null;
}

/** For the host's brief, one line, on the turns where there's room for it. */
export function festiveNote(festive: Festive, at: number, timeZone: string | undefined): string {
  const eve = monthDay(at, timeZone ?? DEFAULT_ZONE) === "12-24";
  return `Mood: it's Christmas ${eve ? "Eve" : "Day"}; you're in a Santa hat, with lights and snow on stage. Let it color a joke or a story now and then; keep it festive, not religious (not everyone celebrates), and never repeat a Christmas greeting.`;
}
