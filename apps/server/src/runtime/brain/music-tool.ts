import type Anthropic from "@anthropic-ai/sdk";
import { DJ_MOODS, type DjMood } from "@tik-live/shared";

export const PLAY_MUSIC_TOOL_NAME = "play_music";

/**
 * The host's music tool (ADR-0054): it asks the DJ for a recorded track by
 * energy, and the DJ picks one. The call is fire-and-forget: nothing is sent
 * back to the model, the turn just ends.
 */
export const PLAY_MUSIC_TOOL: Anthropic.Beta.BetaTool = {
  name: PLAY_MUSIC_TOOL_NAME,
  description:
    "Has the DJ switch to another recorded track right now, under your voice. Use it when a viewer asks for music or a change of music, when you rap or sing (the track is your beat), or for a big show moment. You choose the energy, not the song: you'll hear its title in the next brief, so don't name one. At most once per turn, and not again within a few minutes. Say your line first, then call the tool.",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      mood: { type: "string", enum: [...DJ_MOODS], description: "calm: relaxed, for talking. groove: a steady beat to rap over. hype: party energy." },
    },
    required: ["mood"],
    additionalProperties: false,
  },
};

/** The mood a tool call asks for, or null when it isn't one. */
export function readMusicCall(input: unknown): DjMood | null {
  const mood = (input as { mood?: unknown } | null)?.mood;
  return DJ_MOODS.find((m) => m === mood) ?? null;
}
