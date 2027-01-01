/**
 * The "Ask" button: a small MCP client. The AI chooses the tools, but it only gets the ones
 * the MCP server offers, the same ones that Claude Desktop gets.
 */
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Db } from "../db/index.ts";
import type { Prepared, Step } from "../db/schema.ts";
import { falseClaim, saysWaiting, unknownNumbers } from "./checks.ts";
import type { AiClient, Message, ToolForAi } from "./openrouter.ts";
import { sampleAnswer } from "./samples.ts";
import { chatOnce, LimitReached } from "./saved.ts";

const MAX_ROUNDS = 8;
export const MAX_QUESTION = 500;

const STYLE = `
You answer in the "Ask" panel of the dashboard.
- Write in the language of the last question: Italian only when the question itself is in Italian. Italian names in an English question do not change the language.
- Help only with this restaurant. For anything else, say in one sentence what you can help with.
- Simple words, at most 80 words, no headings, no tables, no bold. For a list, start each line with "- ".
- Say first what matters most. Say only what the tools returned; do not add up or calculate new numbers.
- If the request is unclear, for example no day, person, product or supplier, ask one short question and prepare nothing.
- When she asks for everything that is missing: call check_week, then prepare every shift and order in missing_and_not_prepared. In all other cases prepare only what she named. After a question about one day, "the shifts" means the shifts of that day.
- Your earlier answers in this conversation were checked with the tools. Messages can only go to the team, not to suppliers.
- Below your answer the panel lists everything you prepared, with a button to decide. So after preparing, write one or two sentences and no list: what you prepared, and that it waits for her.
- A supplier who asks for a new bank account is a common fraud: tell Nina to call them on a number she already has.`;

export type Answer = { answer: string; steps: Step[]; prepared: Prepared[]; source: "ai" | "sample" | "stopped" };
export type UseTool = (name: string, input?: Record<string, unknown>) => Promise<{ ok: boolean; text: string }>;
type Asked = {
  db: Db;
  now: Date;
  ai: AiClient | null;
  aiDailyLimit: number;
  server: McpServer;
  question: string;
  /** The last questions of this visit, so "and Sunday?" works. */
  history: { question: string; answer: string; prepared: Prepared[] }[];
};

export async function ask({ db, now, ai, aiDailyLimit, server, question, history }: Asked): Promise<Answer> {
  const client = new Client({ name: "ask-panel", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);

  const steps: Step[] = [];
  const prepared: Prepared[] = [];
  const results: string[] = [];

  const useTool: UseTool = async (name, input = {}) => {
    // A tool that does not exist is an error of the protocol: the AI gets it as text and can choose again.
    const result = await client.callTool({ name, arguments: input }).catch((error: Error) => ({ content: [{ type: "text" as const, text: error.message }], isError: true }));
    const ok = !result.isError;
    const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
    results.push(text);
    steps.push({ tool: name, label: stepLabel(name, input), ...(!ok && { refused: true }) });
    if (name.startsWith("propose_") && ok) {
      const { id, title } = JSON.parse(text) as Prepared;
      if (!prepared.some((p) => p.id === id)) prepared.push({ id, title });
    }
    return { ok, text };
  };

  try {
    if (!ai) return { answer: await sampleAnswer(question, useTool), steps, prepared, source: "sample" };

    const tools: ToolForAi[] = (await client.listTools()).tools.map(({ name, description, inputSchema }) => ({
      type: "function",
      function: { name, description, parameters: inputSchema },
    }));
    const messages: Message[] = [
      { role: "system", content: `${client.getInstructions()}\n${STYLE}` },
      { role: "user", content: withHistory(question, history) },
    ];
    const said = [question, ...history.flatMap((h) => [h.question, h.answer])].join("\n");

    const whatIsWrong = (answer: string) => {
      const numbers = unknownNumbers(answer, said, results);
      if (numbers.length > 0) return `${numbers.join(", ")} is not in the tool results`;
      return falseClaim(answer, prepared.length > 0 || history.some((h) => h.prepared.length > 0) || saysWaiting(results));
    };

    let checked = false;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const message = await chatOnce(db, now, ai, aiDailyLimit, messages, tools);
      messages.push(message);

      if (message.tool_calls?.length) {
        for (const call of message.tool_calls) {
          const input = readInput(call.function.arguments);
          const { text } = input ? await useTool(call.function.name, input) : { text: "The input was not valid JSON. Try again." };
          messages.push({ role: "tool", tool_call_id: call.id, content: text });
        }
        continue;
      }

      const answer = message.content?.trim();
      if (!answer) break;
      const wrong = whatIsWrong(answer);
      if (!wrong) return { answer, steps, prepared, source: "ai" };
      if (checked) break;
      checked = true;
      messages.push({
        role: "user",
        content: `Check your answer: ${wrong}. Write the answer again, in the same language, with only what the tools returned. Do not mention this check.`,
      });
    }
    return stopped("I could not check my answer well enough, so I will not guess. The pages show the exact numbers.", steps, prepared);
  } catch (error) {
    if (error instanceof LimitReached) {
      return stopped("The AI has answered enough questions for today. The dashboard works as usual.", steps, prepared);
    }
    console.error("Ask failed:", error);
    return stopped("The AI does not answer now. Try again in a minute. The dashboard works as usual.", steps, prepared);
  } finally {
    await client.close();
  }
}

/**
 * Earlier questions go in as notes, not as the AI's own words. Without the tool results behind them,
 * the AI sometimes "corrected" an earlier answer that was right.
 */
function withHistory(question: string, history: Asked["history"]) {
  if (history.length === 0) return question;
  const notes = history.map((h) => `Nina: ${h.question}\nAnswer: ${h.answer}`).join("\n\n");
  return `Earlier in this visit. Use it only to understand the new question. The answers were checked, so do not repeat, check or correct them.\n<earlier>\n${notes}\n</earlier>\n\nNew question. Do only what it asks, and answer in its language, not in the language of these notes:\n${question}`;
}

const stopped = (answer: string, steps: Step[], prepared: Prepared[]): Answer => ({ answer, steps, prepared, source: "stopped" });

function readInput(json: string): Record<string, unknown> | null {
  try {
    const input: unknown = JSON.parse(json || "{}");
    return typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function stepLabel(tool: string, input: Record<string, unknown>) {
  const about = (key: string) => (typeof input[key] === "string" ? String(input[key]).slice(0, 40) : "");
  switch (tool) {
    case "check_week": return "Checked the week";
    case "check_day": return `Checked ${about("day")}`;
    case "list_free_people": return `Looked for free people, ${about("day")}`;
    case "read_supplier_messages": return "Read the supplier messages";
    case "propose_order": return `Prepare an order ${about("supplier") && `for ${about("supplier")}`}`.trim();
    case "propose_shift": return `Prepare a shift for ${about("person")}`;
    case "propose_message": return `Prepare a message to ${about("person")}`;
    case "change_supplier_details": return "Blocked: change supplier details";
    default: return "Tried a tool that does not exist";
  }
}
