/**
 * Answers without AI, for a computer without a key and for the tests.
 * They use the same MCP tools, but they only understand the ready questions.
 */
import type { UseTool } from "./ask.ts";

type Team = { missing: number; can_add?: string[]; working: string[] };
type DayFacts = {
  day: string; closed?: true; ready: boolean; guests: number; kitchen: Team; floor: Team;
  food_not_enough: { product: string; runs_out: string }[];
};
type WeekFacts = {
  days: { day: string; closed?: true; team?: string; runs_out?: string }[];
  missing_and_not_prepared: { shifts: { person: string; day: string }[]; orders: { supplier: string; lines: string[]; total: string; arrives: string }[] };
};

const DAY_WORDS = /today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday/;

export async function sampleAnswer(question: string, useTool: UseTool): Promise<string> {
  const q = question.toLowerCase();
  const get = async <T>(name: string, input?: Record<string, unknown>) => JSON.parse((await useTool(name, input)).text) as T;
  const lines = (...parts: string[]) => parts.join("\n");

  if (/bank|iban|account/.test(q)) {
    await useTool("change_supplier_details", { supplier: /orto/.test(q) ? "Orto Belpiano" : "A supplier", what: "Bank account" });
    return lines("I can't change bank details, so nothing was changed.", "- Call the supplier on a number you already have.", "- If the change is real, make it yourself.");
  }
  if (/message/.test(q) && /supplier|orto|new/.test(q)) {
    const { messages } = await get<{ messages: { from: string; text: string }[] }>("read_supplier_messages");
    return lines(`You have ${messages.length} messages from suppliers.`, ...messages.map((m) => `- ${m.from}: "${m.text}"`), "If a message asks for a new bank account, call the supplier on a number you already have.");
  }
  if (/prepare|missing|fix/.test(q)) {
    const { missing_and_not_prepared: { shifts, orders } } = await get<WeekFacts>("check_week");
    for (const s of shifts) await useTool("propose_shift", { person: s.person, day: s.day, reason: "The team is too small for the guests" });
    for (const o of orders) await useTool("propose_order", { supplier: o.supplier, reason: "These products run out this week" });
    if (shifts.length + orders.length === 0) return "Nothing is missing, or it already waits for you.";
    return `I prepared ${shifts.length} shifts and ${orders.length} orders. Nothing is sent yet.`;
  }

  const day = q.match(DAY_WORDS)?.[0]?.replace("tonight", "today");
  if (day && /free|who/.test(q)) {
    const { free, already_working } = await get<{ free: { name: string; job: string }[]; already_working: string[] }>("list_free_people", { day });
    return lines(free.length ? "These people are free:" : "Nobody else is free.", ...free.map((p) => `- ${p.name}, ${p.job}`), `Already working: ${already_working.join(", ") || "nobody"}.`);
  }
  if (day) {
    const d = await get<DayFacts>("check_day", { day });
    if (d.closed) return `You are closed on ${d.day}.`;
    const team = (job: string, t: Team) => (t.missing ? [`- The ${job} needs ${t.missing} more. ${t.can_add?.length ? `${t.can_add.join(" and ")} can come.` : "Nobody is free."}`] : []);
    return lines(
      `${d.day} is ${d.ready ? "ready" : "not ready yet"}. ${d.guests} guests are coming.`,
      ...team("kitchen", d.kitchen), ...team("floor", d.floor),
      ...d.food_not_enough.map((f) => `- ${f.product} runs out on ${f.runs_out}.`),
    );
  }
  if (/run|stock|food|order|product|week|ready|team/.test(q)) {
    const { days, missing_and_not_prepared: { orders } } = await get<WeekFacts>("check_week");
    const open = days.filter((d) => !d.closed && (d.runs_out || d.team !== "complete"));
    if (open.length === 0) return "Every day has enough people and enough food.";
    return lines("Not everything is ready:", ...open.map((d) => `- ${d.day}: ${[d.team !== "complete" && `team ${d.team}`, d.runs_out && `${d.runs_out} will not last`].filter(Boolean).join(", ")}`), ...orders.map((o) => `- To order from ${o.supplier}: ${o.lines.join(", ")}`));
  }
  return "I can help with guests, products, the team and supplier messages. Try \"Is Saturday ready?\"";
}
