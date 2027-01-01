/** Keeps the cost low: the same request is paid only once, and there is a limit for each day. */
import { and, count, desc, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { aiCalls } from "../db/schema.ts";
import { fingerprint } from "../proposals.ts";
import type { AiClient, AssistantMessage, Message, ToolForAi } from "./openrouter.ts";

const DAY = 86_400_000;
const KEEP_DAYS = 7;

export class LimitReached extends Error {}

/** The request holds the question and the facts, so a saved answer can never be about old facts. */
export async function chatOnce(db: Db, now: Date, ai: AiClient, limit: number, messages: Message[], tools: ToolForAi[]) {
  const requestHash = await fingerprint([ai.model, messages, tools]);
  const [saved] = await db
    .select()
    .from(aiCalls)
    .where(and(eq(aiCalls.requestHash, requestHash), gt(aiCalls.at, new Date(now.getTime() - KEEP_DAYS * DAY))))
    .orderBy(desc(aiCalls.id))
    .limit(1);
  if (saved) return saved.answer as AssistantMessage;

  if ((await callsToday(db, now)) >= limit) throw new LimitReached();
  const { message, ...cost } = await ai.chat(messages, tools);
  await db.delete(aiCalls).where(lt(aiCalls.at, new Date(now.getTime() - KEEP_DAYS * DAY)));
  await db.insert(aiCalls).values({ at: now, model: ai.model, requestHash, answer: message, ...cost });
  return message;
}

export async function callsToday(db: Db, now: Date) {
  const [row] = await db.select({ n: count() }).from(aiCalls).where(gt(aiCalls.at, new Date(now.getTime() - DAY)));
  return row!.n;
}
