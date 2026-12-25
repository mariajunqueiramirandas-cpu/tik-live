import { messageText, withEffort, type MistralClient, type ReasoningEffort } from "../mistral";
import { hostPicksMusic, wellFormedDeep, type DjMood, type Effect, type Persona, type SafetySettings } from "@tik-live/shared";
import type { Logger } from "../../log";
import type { UsageReport } from "../usage";
import { PLAY_MUSIC_TOOL, PLAY_MUSIC_TOOL_NAME, readMusicCall } from "./music-tool";
import { beatSentences, buildSystemPrompt, displayName, type TurnRequest } from "./prompt";
import { controlTag } from "./control-tags";
import { asksForMore, effectTags, SentenceSplitter, toUtterance, type Emotion, type Utterance } from "./sentences";

/** Things the host can do besides talking. */
export interface HostActions {
  /** The host asked the DJ for another track. */
  playMusic?(mood: DjMood): void;
  /** The host has more to say on this and would like the floor again ([more], ADR-0051). */
  keepThread?(): void;
  /** A control tag that came with no words of its own (ADR-0059). */
  control?(control: NonNullable<Utterance["control"]>): void;
}

/** How big the conversation is and how much of it came from the prompt cache, over recent turns. */
export interface ContextStats {
  /** Input tokens of the last turn (cached and fresh). */
  tokens: number;
  /** Share of recent turns' input read from the cache, 0-100. */
  cachedPct: number;
}

/** Produces what the host says next, one sentence at a time, as fast as possible. */
export interface HostBrain {
  readonly name: string;
  generate(turn: TurnRequest, signal: AbortSignal, actions?: HostActions): AsyncGenerator<Utterance>;
  /** `speechLanguage: null` lifts a previous voice's language. */
  reconfigure(update: { persona?: Persona; safety?: SafetySettings; speechLanguage?: string | null }): void;
  /** Prompt cache health, for the studio. */
  contextStats?(): ContextStats | null;
  /** Bytes every request carries besides the conversation (system prompt, tools), for the request size budget. */
  requestOverheadBytes?(): number;
}

/** Turns the cache hit rate is averaged over. */
const CACHE_WINDOW = 20;
/** Rough characters per output token, to meter a reply cut off before the API reported its usage. */
const CHARS_PER_TOKEN = 3;
/**
 * A reply stream that goes this long without an event has stalled. The SDK's
 * timeout only covers waiting for the response to start, so without this a
 * stalled stream leaves the host "thinking" and the show silent for good.
 */
export const STREAM_STALL_MS = 20_000;

export class HostStalledError extends Error {
  constructor(ms: number) {
    super(`the Mistral API sent nothing for ${ms / 1000} s`);
    this.name = "HostStalledError";
  }
}

export interface MistralHostOptions {
  client: MistralClient;
  persona: Persona;
  safety: SafetySettings;
  /** The only language the voice speaks, if it has one (BCP 47). */
  speechLanguage?: string;
  model: string;
  /** How long it may think before the first word: every bit of it is silence on stream. */
  effort: ReasoningEffort;
  /** Stable per-conversation key for Mistral prompt caching (cached input bills at 10%). */
  cacheKey?: string;
  onUsage?: (usage: UsageReport) => void;
  log?: Logger;
  /** Tests shorten STREAM_STALL_MS. */
  stallMs?: number;
}

/**
 * The host's brain on Mistral (ADR-0026). The show is one conversation: a
 * system prompt (persona and rules) and tools, then every turn so far
 * as room → director's brief → reply, then this turn's room and brief.
 * Text is streamed and cut into sentences so speech starts before the reply is done.
 */
export class MistralHost implements HostBrain {
  readonly name: string;
  private system: string;
  private readonly recent: Array<{ total: number; cached: number }> = [];

  constructor(private readonly options: MistralHostOptions) {
    this.name = options.model;
    this.system = this.buildSystem();
  }

  reconfigure(update: { persona?: Persona; safety?: SafetySettings; speechLanguage?: string | null }): void {
    if (update.persona) this.options.persona = update.persona;
    if (update.safety) this.options.safety = update.safety;
    if (update.speechLanguage === null) delete this.options.speechLanguage;
    else if (update.speechLanguage) this.options.speechLanguage = update.speechLanguage;
    this.system = this.buildSystem();
  }

  contextStats(): ContextStats | null {
    const last = this.recent.at(-1);
    if (!last) return null;
    const total = this.recent.reduce((sum, turn) => sum + turn.total, 0);
    const cached = this.recent.reduce((sum, turn) => sum + turn.cached, 0);
    return { tokens: last.total, cachedPct: total ? Math.round((cached / total) * 100) : 0 };
  }

  async *generate(turn: TurnRequest, signal: AbortSignal, actions: HostActions = {}): AsyncGenerator<Utterance> {
    const { log } = this.options;
    for (let attempt = 0; ; attempt++) {
      let spoke = false;
      try {
        for await (const utterance of this.attempt(turn, signal, actions)) {
          spoke = true;
          yield utterance;
        }
        return;
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof HostStalledError) log?.warn(`host turn stalled: ${err.message}`);
        else if (err instanceof Error && err.message.includes("429")) log?.warn("rate limited by the Mistral API");
        else if (err instanceof Error && err.message.includes("connection")) log?.warn("could not reach the Mistral API");
        else log?.error("host generation failed", err);
        throw err;
      }
    }
  }

  requestOverheadBytes(): number {
    const music = hostPicksMusic(this.options.persona);
    return Buffer.byteLength(JSON.stringify({ system: this.system, ...(music ? { tools: [PLAY_MUSIC_TOOL] } : {}) }));
  }

  private buildSystem(): string {
    return buildSystemPrompt(this.options.persona, this.options.safety, this.options.speechLanguage, "inline");
  }

  /** The conversation as Mistral chat messages, with the director's brief inline in each user turn. */
  private messages(turn: TurnRequest): Array<{ role: "system" | "user" | "assistant"; content: string }> {
    const { head, history, room, brief } = turn.context;
    const out: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: this.system },
    ];
    history.forEach((exchange, i) => {
      const text = i === 0 && head ? `${head}\n\n${exchange.room}` : exchange.room;
      out.push({ role: "user", content: `${text}\n\n<director>\n${exchange.brief}\n</director>` });
      out.push({ role: "assistant", content: exchange.reply });
    });
    const roomText = history.length === 0 && head ? `${head}\n\n${room}` : room;
    out.push({ role: "user", content: `${roomText}\n\n<director>\n${brief}\n</director>` });
    return out;
  }

  private async *attempt(turn: TurnRequest, signal: AbortSignal, actions: HostActions): AsyncGenerator<Utterance> {
    const { client, model, persona, log } = this.options;
    const music = hostPicksMusic(persona);
    const local = new AbortController();
    const abort = () => local.abort();
    signal.addEventListener("abort", abort, { once: true });
    let stalled = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        stalled = true;
        local.abort();
      }, this.options.stallMs ?? STREAM_STALL_MS);
    };
    alive();

    const stream = await withEffort(model, this.options.effort, (reasoning) =>
      client.chat.stream(
        wellFormedDeep({
          model,
          messages: this.messages(turn),
          ...(music ? { tools: [PLAY_MUSIC_TOOL], tool_choice: "auto" as const } : {}),
          maxTokens: 4000,
          ...reasoning,
          ...(this.options.cacheKey ? { promptCacheKey: this.options.cacheKey } : {}),
        }),
        { signal: local.signal },
      ),
    );

    const splitter = new SentenceSplitter();
    const maxUtterances = sentenceCap(turn, persona.maxSentences);
    let emotion: Emotion = "neutral";
    let produced = 0;
    let usage: { model: string; input: number; cacheRead: number; cacheWrite: number; output: number } | null = null;
    let streamed = 0;
    let finished = false;
    let reported = false;
    const toolCalls: Array<{ id: string; name: string; arguments: string }> = [];
    const report = () => {
      if (!usage || reported) return;
      reported = true;
      if (!finished) usage.output = Math.max(usage.output, Math.ceil(streamed / CHARS_PER_TOKEN));
      this.recent.push({ total: usage.input + usage.cacheRead + usage.cacheWrite, cached: usage.cacheRead });
      if (this.recent.length > CACHE_WINDOW) this.recent.shift();
      this.options.onUsage?.({
        kind: "turn",
        source: "host",
        model: usage.model,
        inputTokens: usage.input,
        cacheReadTokens: usage.cacheRead,
        cacheWriteTokens: usage.cacheWrite,
        outputTokens: usage.output,
      });
    };

    let orphanFx: Effect[] = [];
    const take = function* (sentences: string[]) {
      for (const sentence of sentences) {
        if (asksForMore(sentence)) actions.keepThread?.();
        const utterance = toUtterance(sentence, emotion);
        if (!utterance) {
          const control = controlTag(sentence);
          if (control) actions.control?.(control);
          orphanFx = [...orphanFx, ...effectTags(sentence)].slice(0, 2);
          continue;
        }
        if (orphanFx.length) {
          utterance.fx = [...new Set([...orphanFx, ...(utterance.fx ?? [])])].slice(0, 2);
          orphanFx = [];
        }
        emotion = utterance.emotion;
        produced += 1;
        yield utterance;
      }
    };

    try {
      for await (const chunk of stream) {
        alive();
        const data = chunk.data;
        if (!data) continue;
        if (data.usage) {
          const prompt = data.usage.promptTokens ?? 0;
          const cached = data.usage.promptTokensDetails?.cachedTokens ?? 0;
          usage = {
            model: data.model ?? model,
            input: Math.max(0, prompt - cached),
            cacheRead: cached,
            cacheWrite: 0,
            output: data.usage.completionTokens ?? 0,
          };
        }
        const choice = data.choices?.[0];
        if (!choice) continue;
        const delta = choice.delta;
        // The chunk that ends the thinking also carries the first letters of the answer.
        const words = messageText(delta?.content);
        if (words) {
          streamed += words.length;
          yield* take(splitter.push(words));
          if (produced >= maxUtterances) {
            local.abort();
            return;
          }
        }
        if (delta?.toolCalls) {
          for (const tc of delta.toolCalls) {
            const existing = toolCalls.find((t) => t.id === tc.id);
            if (existing) {
              existing.arguments += (tc.function as { arguments?: string })?.arguments ?? "";
            } else {
              toolCalls.push({
                id: tc.id ?? "",
                name: (tc.function as { name?: string })?.name ?? "",
                arguments: (tc.function as { arguments?: string })?.arguments ?? "",
              });
            }
          }
        }
        if (choice.finishReason) {
          finished = true;
        }
      }
      yield* take(splitter.flush());

      for (const tc of toolCalls) {
        if (tc.name !== PLAY_MUSIC_TOOL_NAME) continue;
        const mood = readMusicCall(tc.arguments);
        if (mood) actions.playMusic?.(mood);
        else log?.warn("the host asked for music without saying which mood");
      }
    } catch (err) {
      if (stalled && !signal.aborted) throw new HostStalledError(this.options.stallMs ?? STREAM_STALL_MS);
      if (local.signal.aborted) return;
      throw err;
    } finally {
      clearTimeout(watchdog);
      report();
      signal.removeEventListener("abort", abort);
    }
  }
}

/** Where a reply is cut off: one sentence past what the brief asked for. */
function sentenceCap(turn: TurnRequest, maxSentences: number): number {
  if (turn.kind === "game" || turn.kind === "perk") return maxSentences + 3;
  return beatSentences(turn, maxSentences) + (turn.brief ? 0 : 1);
}

/**
 * A canned, offline host. Lets the whole pipeline (stage, voice, director)
 * run without any API key, and is used by tests and test-mode channels on
 * servers without Mistral credentials.
 */
export class ScriptedHost implements HostBrain {
  readonly name = "scripted";
  private fillerIndex = 0;

  constructor(private persona: Persona) {}

  reconfigure(update: { persona?: Persona }): void {
    if (update.persona) this.persona = update.persona;
  }

  async *generate(turn: TurnRequest): AsyncGenerator<Utterance> {
    for (const line of this.lines(turn)) {
      const utterance = toUtterance(line);
      if (utterance) yield utterance;
    }
  }

  private lines(turn: TurnRequest): string[] {
    const name = (item: TurnRequest["items"][number]) => ("viewer" in item.event ? displayName(item.event.viewer, []) : "visitante");
    switch (turn.kind) {
      case "opening":
        return [`[excited] ${this.persona.catchphrases[0] ?? "Oi, gente!"} ${this.persona.name} está no ar!`, `[happy] Bem-vindos ao ${turn.segment.title}.`];
      case "segment_change":
        return [`[excited] Hora de quadro novo: ${turn.nextSegment?.title ?? "uma novidade"}!`];
      case "milestone":
        return [`[excited] ${turn.line ?? "Conseguimos"}! Vocês são demais.`];
      case "game":
        return [`[excited] ${turn.line ?? "Hora do jogo!"}`];
      case "perk":
        return [`[love] ${turn.line ?? "Esse presente merece!"}`];
      case "request":
        return ["[happy] Pode deixar, já vai!"];
      case "show":
        return [`[excited] Que chat animado! Bora seguir com ${turn.segment.title}.`];
      case "thread":
      case "filler": {
        const fillers = [
          "[thinking] Pergunta rápida pro chat: o que vocês comeram hoje?",
          "[mischief] Tenho uma teoria de que os patos estão secretamente no comando.",
          `[happy] Se você acabou de chegar, oi! Eu sou ${this.persona.name}, uma IA, e esse é o meu programa.`,
          "[surprised] Pera, já é essa hora? O tempo aqui dentro é estranho.",
        ];
        return [fillers[this.fillerIndex++ % fillers.length] as string];
      }
      case "thanks": {
        const hype = ["MITOU", "QUE ISSO", "BRABO DEMAIS", "+1000 DE AURA"];
        return turn.items.slice(0, 3).map((item, i) => {
          const e = item.event;
          const what = e.kind === "gift" ? ` pelo ${e.count}x ${e.giftName}` : "";
          return `[excited] ${hype[i % hype.length]}! ${name(item)}, obrigado${what}! Lenda da live!`;
        });
      }
      case "react": {
        const out: string[] = [];
        for (const item of turn.items.slice(0, turn.brief ? 2 : 3)) {
          const e = item.event;
          if (e.kind === "gift") out.push(`[excited] ${name(item)}, obrigado pelo ${e.count}x ${e.giftName}!`);
          else if (e.kind === "follow") out.push(`[love] Valeu por seguir, ${name(item)}!`);
          else if (e.kind === "share") out.push(`[love] ${name(item)} compartilhou a live, que lenda!`);
          else if (e.kind === "join") out.push(`[happy] Que bom te ver de novo, ${name(item)}!`);
          else if (e.kind === "chat" || e.kind === "question") out.push(`[thinking] ${name(item)}, boa! Vou pensar nessa.`);
        }
        return out;
      }
    }
  }
}
