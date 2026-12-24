import { z } from "zod";
import type { Outfit, Paint, VoiceEffect } from "./powers";

/**
 * What the whole room unlocks together (ADR-0058): each goal is an event
 * with a name, something that happens to the show for a few minutes, and a
 * part for chat in it. The first eight are the show's; the last four happen
 * to the robot while it plays (ADR-0053).
 */
export const SHOW_EVENTS = ["tomatada", "copa", "assombrada", "tribunal", "baile", "obedece", "pane", "novela"] as const;
export const ROBOT_EVENTS = ["apocalipse", "anjo", "enxame", "cabo"] as const;
export const ROOM_EVENTS = [...SHOW_EVENTS, ...ROBOT_EVENTS] as const;
export type RoomEvent = (typeof ROOM_EVENTS)[number];

export interface RoomEventInfo {
  /** On the bar and the poster: short enough to read in a second. */
  name: string;
  /** What happens, under the name. */
  about: string;
  /** What chat types while it's on: each one does something on stage. Chosen so no game or gift word is among them. */
  words: readonly string[];
  /** What typing it does, on the stage while it's on. */
  act?: string;
  /** What to type to vote for it: the vote never takes numbers, which belong to the games. */
  vote: string;
  /** How the stage changes, wherever a gift hasn't already bought it. */
  paint?: Paint;
  outfit?: Outfit;
  voice?: VoiceEffect;
  party?: boolean;
}

export const ROOM_EVENT_INFO: Record<RoomEvent, RoomEventInfo> = {
  tomatada: { name: "Tomatada", about: "A IA conta piada ruim e leva tomate", words: ["TOMATE"], act: "Digita no chat e taca nela", vote: "TOMATE", paint: "verde", outfit: "palhaço" },
  copa: { name: "Final da Copa", about: "Tudo vira narração, e o chat chuta", words: ["GOL"], act: "Digita no chat e faz o gol", vote: "COPA", paint: "amarelo", voice: "rádio" },
  assombrada: { name: "Live assombrada", about: "O chat assusta a IA até ela gritar", words: ["BU"], act: "Digita no chat e assusta ela", vote: "SUSTO", paint: "roxo", voice: "eco" },
  tribunal: { name: "Tribunal da IA", about: "A IA é ré, e o chat dá a sentença", words: ["CULPADA", "INOCENTE"], act: "Digita no chat a tua sentença", vote: "TRIBUNAL", paint: "preto" },
  baile: { name: "Baile da galera", about: "Luz, som, e o chat bate o grave", words: ["GRAVE"], act: "Digita no chat e bate o grave", vote: "BAILE", party: true },
  obedece: { name: "A IA obedece", about: "O chat manda no corpo dela", words: ["PULA", "GIRA", "TREME"], act: "Digita no chat e manda nela", vote: "MANDA", paint: "azul" },
  pane: { name: "Pane no sistema", about: "A IA pifa, e o chat dá choque", words: ["CHOQUE"], act: "Digita no chat e dá choque nela", vote: "PANE", paint: "preto", voice: "robô" },
  novela: { name: "Novela das oito", about: "Só traição, e o chat joga rosa", words: ["DRAMA"], act: "Digita no chat e joga uma rosa", vote: "NOVELA", paint: "rosa" },
  apocalipse: { name: "Apocalipse", about: "O pior do jogo, um atrás do outro", words: [], vote: "FIM" },
  anjo: { name: "Anjo da guarda", about: "Um minuto de ajuda sem parar", words: [], vote: "ANJO" },
  enxame: { name: "Enxame", about: "Miudezas em cima da IA sem descanso", words: [], vote: "ENXAME" },
  cabo: { name: "Cabo de guerra", about: "Uma ajuda, uma ferrada, sem parar", words: [], vote: "CABO" },
};

/**
 * Where the room's goal stands: filling up (`fill`), just reached (`land`:
 * the stage stops for it), on (`on`), or chat choosing the next (`vote`).
 * How full the bars are goes in `goals`, which moves far more often.
 */
export const roomViewSchema = z.object({
  phase: z.enum(["fill", "land", "on", "vote"]),
  event: z.enum(ROOM_EVENTS),
  /** How long this phase still has, relative to receipt; 0 while filling. */
  leftMs: z.number().min(0),
  /** How long the event is (or was, when it started). */
  lastsMs: z.number().min(0),
  /** A taste, unlocked with likes: the same event, for less time. */
  taste: z.boolean(),
  /** Reached, and waiting for the game on screen to end. */
  waiting: z.boolean(),
  /** How many times chat typed each of the event's words. */
  counts: z.array(z.number().int().min(0)).max(3),
  /** Who took it there, most first, and how many more. */
  thanks: z.array(z.string().max(40)).max(3),
  others: z.number().int().min(0),
  options: z.array(z.object({ event: z.enum(ROOM_EVENTS), votes: z.number().int().min(0) })).max(2),
});
export type RoomView = z.infer<typeof roomViewSchema>;

/** Where the small things on the way to a goal are, as shares of the bar. */
export const ROOM_MARKS = [1 / 3, 2 / 3] as const;
