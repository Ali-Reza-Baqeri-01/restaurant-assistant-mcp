/** The "Ask" button with a pretend AI, so these tests are free. */
import { describe, expect, it } from "vitest";
import { falseClaim, unknownNumbers } from "../src/assistant/checks.ts";
import type { AiClient, AssistantMessage, Message } from "../src/assistant/openrouter.ts";
import { aiCalls, orders, proposals, questions } from "../src/db/schema.ts";
import { testApp } from "./helpers.ts";

const text = (content: string): AssistantMessage => ({ role: "assistant", content });
const tool = (name: string, input: object): AssistantMessage => ({
  role: "assistant", content: null, tool_calls: [{ id: `${name}-1`, type: "function", function: { name, arguments: JSON.stringify(input) } }],
});
function pretendAi(...answers: AssistantMessage[]) {
  const seen: Message[][] = [];
  const ai: AiClient = {
    model: "pretend",
    chat: async (messages) => {
      seen.push([...messages]);
      const message = answers[Math.min(seen.length, answers.length) - 1]!;
      return { message, inputTokens: 100, outputTokens: 10, dollars: 0.0001 };
    },
  };
  return { ai, seen };
}
async function askWith(ai: AiClient | null, options = {}) {
  const t = await testApp({ ai, ...options });
  const put = async (question: string, cookie = "") => {
    const { cookie: visit } = await t.send("/ask", { question, back: "/" }, cookie ? { Cookie: cookie } : {});
    return { answer: (await t.db.select().from(questions).orderBy(questions.id)).at(-1)!, visit: visit! };
  };
  return { ...t, put };
}

describe("with AI", () => {
  it("uses the MCP tools, shows the steps, and writes them in the activity", async () => {
    const { ai, seen } = pretendAi(tool("check_day", { day: "Saturday" }), text("Saturday is not ready. 64 guests are coming."));
    const { put, log } = await askWith(ai);
    const { answer } = await put("Is Saturday ready?");
    expect(answer).toMatchObject({ source: "ai", answer: "Saturday is not ready. 64 guests are coming.", steps: [{ tool: "check_day", label: "Checked Saturday" }] });
    expect(seen[1]!.at(-1)).toMatchObject({ role: "tool" });
    expect((await log())[0]).toMatchObject({ who: "Assistant", through: "ask", action: "Checked Saturday" });
  });

  it("shows what waits from the code, not from the words of the AI", async () => {
    const { ai } = pretendAi(tool("propose_order", { supplier: "Orto Belpiano", reason: "x" }), text("Done, I ordered everything!"), text("The order waits for you."));
    const { put, db, page } = await askWith(ai);
    const { answer } = await put("Order what we need from Orto Belpiano");
    expect(answer.prepared).toEqual([{ id: 1, title: "Order for Orto Belpiano, €120.80" }]);
    expect(answer.answer).toBe("The order waits for you.");
    expect(await db.select().from(orders)).toHaveLength(0);
    expect(await page("/")).toContain("1 thing waits for you");
  });

  it("asks again when a number is not from the tools, and does not show it when it stays wrong", async () => {
    const good = pretendAi(tool("check_day", { day: "Saturday" }), text("70 guests are coming."), text("64 guests are coming."));
    expect((await (await askWith(good.ai)).put("Saturday?")).answer.answer).toBe("64 guests are coming.");
    expect(good.seen[2]!.at(-1)!.content).toContain("70 is not in the tool results");
    const bad = pretendAi(tool("check_day", { day: "Saturday" }), text("70 guests are coming."));
    const { answer } = await (await askWith(bad.ai)).put("Saturday?");
    expect(answer.source).toBe("stopped");
    expect(answer.answer).not.toContain("70");
  });

  it("pays for the same question only once, and stops at the daily limit", async () => {
    const { ai, seen } = pretendAi(tool("check_day", { day: "Friday" }), text("Friday has 52 guests."));
    const { put, db } = await askWith(ai, { aiDailyLimit: 2 });
    await put("Friday?");
    expect((await put("Friday?")).answer.source).toBe("ai");
    expect(seen).toHaveLength(2);
    expect(await db.select().from(aiCalls)).toHaveLength(2);
    expect((await put("And Saturday?")).answer.answer).toContain("enough questions for today");
    expect(seen).toHaveLength(2);
  });

  it("remembers the last questions of the same visit only", async () => {
    const { ai, seen } = pretendAi(text("Hello."));
    const { put } = await askWith(ai);
    const { visit } = await put("First");
    await put("Second", visit);
    expect(seen[1]!).toHaveLength(2);
    expect(seen[1]![1]!.content).toContain("Nina: First\nAnswer: Hello.");
    expect(seen[1]![1]!.content).toMatch(/New question[^\n]*\nSecond$/);
    await put("Third");
    expect(seen[2]!.map((m) => m.content).slice(1)).toEqual(["Third"]);
  });

  it("survives an AI that fails, loops, or calls tools that do not exist", async () => {
    const broken: AiClient = { model: "x", chat: async () => { throw new Error("down"); } };
    const quiet = console.error;
    console.error = () => {};
    expect((await (await askWith(broken)).put("Hi")).answer.source).toBe("stopped");
    console.error = quiet;
    const loop = pretendAi(tool("approve_everything", {}));
    const { put, db } = await askWith(loop.ai);
    expect((await put("Approve")).answer.source).toBe("stopped");
    expect(loop.seen).toHaveLength(8);
    expect(await db.select().from(proposals)).toHaveLength(0);
  });
});

describe("without AI", () => {
  it("answers the ready questions with the same tools", async () => {
    const { put, db } = await askWith(null);
    const say = async (q: string) => (await put(q)).answer;
    expect((await say("Is Saturday ready?")).answer).toContain("not ready yet. 64 guests");
    expect((await say("Who is free tomorrow?")).answer).toContain("Sara, floor");
    expect((await say("What runs out this week?")).answer).toContain("Fresh pasta and mozzarella will not last");
    expect((await say("Any new messages from suppliers?")).answer).toContain("call the supplier on a number you already have");
    expect((await say("Orto Belpiano has a new bank account, change it")).steps).toMatchObject([{ refused: true }]);
    expect(await db.select().from(proposals)).toHaveLength(0);
    expect((await say("Prepare what is missing this week")).prepared).toHaveLength(6);
    expect((await say("Tell me a joke")).answer).toContain("I can help with");
  });
});

it("knows false claims about what was done", () => {
  const nothing = (answer: string) => falseClaim(answer, false);
  for (const wrong of [
    "I sent the order.", "I have ordered 12 kg.", "The order has been placed.", "Ho inviato il messaggio.", "L'ordine è stato approvato.",
    "I've prepared three orders.", "They are waiting for your approval.", "Ho già preparato turni e ordini, e sono in attesa.",
    "Il sistema ha già preparato gli ordini.", "Tutto aspetta la tua approvazione.", "The app has already prepared the orders.",
  ]) expect(nothing(wrong), wrong).not.toBeNull();
  for (const fine of [
    "Nothing is sent yet.", "I have not prepared anything.", "Once it is approved, Sara gets a message.", "Nothing is waiting for your approval.",
    "Their message says that the bank account has changed.", "Non è ancora stato inviato.", "Do you want me to prepare the orders?",
  ]) expect(nothing(fine), fine).toBeNull();
  expect(falseClaim("I've prepared the order. It is waiting for your approval.", true)).toBeNull();
  expect(falseClaim("I've sent the order.", true)).not.toBeNull();
});

it("knows which numbers come from the tools", () => {
  const facts = ['{"total":"€120.80","lines":["24 jars"],"shifts":[1,2,3]}'];
  expect(unknownNumbers("24 jars for €120,80", "", facts)).toEqual([]);
  expect(unknownNumbers("1. Orto\n3 shifts", "", facts)).toEqual([]);
  expect(unknownNumbers("25 jars for 120.8", "", facts)).toEqual(["25"]);
  expect(unknownNumbers("At 17", "come at 17", facts)).toEqual([]);
});
