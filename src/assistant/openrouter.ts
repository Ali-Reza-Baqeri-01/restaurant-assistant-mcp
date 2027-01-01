/** One call to the AI model through OpenRouter. */
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type Message =
  | { role: "system" | "user"; content: string }
  // The answer goes back to the model exactly as it came, also the parts we do not use.
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; [other: string]: unknown }
  | { role: "tool"; tool_call_id: string; content: string };
export type AssistantMessage = Extract<Message, { role: "assistant" }>;
export type ToolForAi = { type: "function"; function: { name: string; description?: string; parameters: unknown } };
export type AiAnswer = { message: AssistantMessage; inputTokens: number; outputTokens: number; dollars: number };
export type AiClient = { model: string; chat: (messages: Message[], tools: ToolForAi[]) => Promise<AiAnswer> };

/** The most we accept to pay, in dollars for 1 million tokens. */
const MAX_PRICE = { prompt: 0.2, completion: 1 };

export function openRouter(apiKey: string, model: string): AiClient {
  return {
    model,
    async chat(messages, tools) {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model,
          messages,
          tools,
          max_tokens: 2000,
          reasoning: { effort: "low" },
          // Only providers that support tools and do not keep our data.
          provider: { require_parameters: true, data_collection: "deny", max_price: MAX_PRICE },
        }),
      });
      if (!response.ok) throw new Error(`OpenRouter answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      const data = (await response.json()) as {
        choices?: { message?: AssistantMessage }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
      };
      const message = data.choices?.[0]?.message;
      if (!message) throw new Error("OpenRouter sent no message");
      const inputTokens = data.usage?.prompt_tokens ?? 0;
      const outputTokens = data.usage?.completion_tokens ?? 0;
      return {
        message: { ...message, role: "assistant" },
        inputTokens,
        outputTokens,
        dollars: data.usage?.cost ?? (inputTokens * MAX_PRICE.prompt + outputTokens * MAX_PRICE.completion) / 1_000_000,
      };
    },
  };
}
