import { Chat } from "@mistralai/mistralai/sdk/chat";

// Import only the chat SDK. The full client pulls in LiveKit for realtime
// audio, which the read-only server image cannot install at startup.
export interface MistralClient {
  chat: Pick<Chat, "complete" | "stream">;
}

export function createMistralClient(apiKey: string, serverURL: string): MistralClient {
  return { chat: new Chat({ apiKey, serverURL }) };
}
