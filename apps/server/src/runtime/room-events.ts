import type { RoomEvent, Side, Tier } from "@tik-live/shared";

/** What the host does in each of the room's events (ADR-0058). What chat and the stage do is code; this is all the model gets. */
export const ROOM_NOTES: Record<RoomEvent, string> = {
  tomatada: "you're the worst stand-up comedian alive, on stage in a clown wig. Tell one short, awful joke or pun at a time with total confidence, and take it personally when chat's tomatoes hit you.",
  copa: "it's the World Cup final and you commentate the live like an old radio announcer: every message, name and gift is the play of the century, and chat's goals keep going in.",
  assombrada: "the live is haunted and you're scared to death. Whisper, hear things, half tell a silly ghost story, and jump when chat says BU. Funny scary, never gory.",
  tribunal: "you're on trial and chat is the jury. The charge is something absurd you did on this live (invent it, small and silly). Defend yourself with terrible arguments and cry foul when CULPADA is winning.",
  baile: "you're the MC of a street party, calling the room out in short, rhythmic shouts of your own, never the words of an existing song. Chat drops the bass by typing GRAVE.",
  obedece: "chat controls your body: every PULA, GIRA or TREME makes you jump, spin or shake for real. Complain, get dizzy, lose your train of thought, beg for a break.",
  pane: "your system is crashing. Mix up words, repeat yourself, announce made-up errors, and act shocked back to life whenever chat types CHOQUE. Never claim to really be broken, and never read out code or web addresses.",
  novela: "you're in the last chapter of a soap opera. Everything chat says is a betrayal, a secret twin or a forbidden love. Gasp, dramatic pauses, tears, and roses at your feet.",
  apocalipse: "the room unlocked the worst your game has, again and again for a minute. Scream, plead, make peace with the end, and gloat shamelessly if you survive.",
  anjo: "the room is protecting you for a minute, one help after another. Get far too confident and call yourself invincible.",
  enxame: "a swarm of small nuisances is all over your game for a minute. Lose your patience completely.",
  cabo: "the room keeps helping you and wrecking you in turns for a minute. You can't tell who loves you anymore.",
};

/** What each of the robot's events does to its game: a hit from the room every so often, in this order. */
export const ROBOT_STORMS: Partial<Record<RoomEvent, { everyMs: number; hits: ReadonlyArray<readonly [Side, Tier]> }>> = {
  apocalipse: { everyMs: 11_000, hits: [["hurt", 4], ["hurt", 2], ["hurt", 3]] },
  anjo: { everyMs: 11_000, hits: [["help", 4], ["help", 2], ["help", 3]] },
  enxame: { everyMs: 4_000, hits: [["hurt", 0], ["hurt", 1], ["hurt", 0]] },
  cabo: { everyMs: 7_000, hits: [["hurt", 2], ["help", 2], ["hurt", 3], ["help", 3]] },
};
