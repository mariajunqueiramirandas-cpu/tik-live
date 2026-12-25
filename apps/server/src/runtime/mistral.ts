import { Chat } from "@mistralai/mistralai/sdk/chat";

// Import only the chat SDK. The full client pulls in LiveKit for realtime
// audio, which the read-only server image cannot install at startup.
export interface MistralClient {
  chat: Pick<Chat, "complete" | "stream">;
}

export function createMistralClient(apiKey: string, serverURL: string): MistralClient {
  return { chat: new Chat({ apiKey, serverURL }) };
}

/** The words in a reply or a streamed delta. A model that reasons sends a list of chunks, its thinking included: only the text ones are the answer. */
export function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let text = "";
  for (const chunk of content) {
    if (typeof chunk === "object" && chunk !== null && "type" in chunk && chunk.type === "text" && "text" in chunk && typeof chunk.text === "string") {
      text += chunk.text;
    }
  }
  return text;
}

/** How long a model may think before it answers. "none" is off, for models that allow it. */
export type ReasoningEffort = "none" | "low" | "medium" | "high";

/** Efforts each model has refused, so only its first request pays for finding out. */
const refused = new Map<string, Set<ReasoningEffort>>();

/**
 * Sends a request with `effort`, or the least the model takes. Which efforts a
 * model takes varies (Mistral Large 4 answers "none" with a 400, Mistral Small
 * 4 has no "low"), and leaving it out means "high" on some of them. A refusal
 * moves on to "low", then to the model's own default: a setting must never
 * leave the show without a host or a moderator.
 */
export async function withEffort<T>(model: string, effort: ReasoningEffort, send: (params: { reasoningEffort?: ReasoningEffort }) => Promise<T>): Promise<T> {
  for (const level of new Set<ReasoningEffort>([effort, "low"])) {
    if (refused.get(model)?.has(level)) continue;
    try {
      return await send({ reasoningEffort: level });
    } catch (err) {
      if (!refusesEffort(err)) throw err;
      refused.set(model, (refused.get(model) ?? new Set()).add(level));
    }
  }
  return send({});
}

function refusesEffort(err: unknown): boolean {
  if (!(err instanceof Error) || !("statusCode" in err) || (err.statusCode !== 400 && err.statusCode !== 422)) return false;
  return /reasoning/i.test(`${err.message} ${"body" in err ? String(err.body) : ""}`);
}
