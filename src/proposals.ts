/**
 * What the assistant prepared. A proposal changes nothing by itself:
 * it waits until Nina approves or refuses it in the dashboard.
 */
import { and, asc, eq, lt } from "drizzle-orm";
import { log } from "./activity.ts";
import type { Db } from "./db/index.ts";
import { proposals, type ProposalContent } from "./db/schema.ts";
import {
  addShift, arrivesTooLate, makeOrder, peopleNeeded, runsOut, suggestedAmount, whyNotFree, working,
  type Order, type Person, type Plan, type WhyNot,
} from "./rules.ts";
import { euro, longDate, plural, weekday } from "./words.ts";

export type Proposal = typeof proposals.$inferSelect;
export const HOURS_TO_DECIDE = 24;

/** Exactly what Nina sees on the card, checked against the restaurant as it is now. */
export type Description = {
  title: string;
  lines: { text: string; value: string }[];
  facts: string[];
  warnings: string[];
  /** Set when it cannot be approved any more. */
  problem: string | null;
};

export const WHY_NOT: Record<WhyNot, string> = {
  closed: "The restaurant is closed that day.",
  working: "already works that day.",
  not_available: "cannot work that day.",
  max_days: "already has the maximum number of days.",
};

export function describe(plan: Plan, content: ProposalContent): Description {
  switch (content.kind) {
    case "order": {
      const order = makeOrder(plan, content.supplierId, content.lines);
      return {
        title: `Order for ${order.supplier.name}, ${euro(order.totalCents)}`,
        lines: orderLines(order),
        facts: [`Arrives on ${weekday(plan.days[order.arrives]!.date)}.`],
        warnings: orderWarnings(plan, order),
        problem: null,
      };
    }
    case "shift": {
      const person = personOf(plan, content.personId);
      const day = plan.days.findIndex((d) => d.date === content.date);
      const why = whyNotFree(plan, person, day);
      const has = working(plan, person.job, day).length;
      const needed = peopleNeeded(plan, person.job, day);
      return {
        title: `${person.name} works on ${longDate(content.date)}`,
        lines: [],
        facts: [
          `${plan.days[day]!.guests} guests. ${has} of ${needed} ${person.job === "kitchen" ? "in the kitchen" : "on the floor"} now.`,
          `${person.name} has ${person.works.length} of ${plural(person.maxDays, "day", "days")}.`,
        ],
        warnings: why === null && has >= needed ? ["There are already enough people that day."] : [],
        problem: why && notFree(person, why),
      };
    }
    case "message": {
      const person = personOf(plan, content.personId);
      return { title: `Message to ${person.name}`, lines: [], facts: [], warnings: [], problem: null };
    }
  }
}

export const notFree = (person: Person, why: WhyNot) => (why === "closed" ? WHY_NOT.closed : `${person.name} ${WHY_NOT[why]}`);

export const orderLines = (order: Order) =>
  order.lines.map(({ product, amount, cents }) => ({
    text: `${amount} ${product.unit} ${product.name.toLowerCase()}`,
    value: euro(cents),
  }));

function orderWarnings(plan: Plan, order: Order) {
  return order.lines.flatMap(({ product, amount }) => {
    const coming = product.coming.reduce((sum, c) => sum + c.amount, 0);
    const enough = suggestedAmount(plan, product);
    return [
      ...(coming > 0 ? [`${product.name}: ${coming} ${product.unit} are already on the way.`] : []),
      ...(arrivesTooLate(plan, product) ? [`${product.name} runs out on ${weekday(plan.days[runsOut(plan, product)!]!.date)}, before this arrives.`] : []),
      ...(amount > enough + product.packSize ? [`${product.name}: this is more than the week needs.`] : []),
      ...(amount < enough && runsOut(plan, product) !== null ? [`${product.name}: the week needs about ${enough} ${product.unit}.`] : []),
    ];
  });
}

export function personOf(plan: Plan, id: string): Person {
  const person = plan.people.find((p) => p.id === id);
  if (!person) throw new Error(`Unknown person ${id}`);
  return person;
}

/** A short code for "exactly this content and these facts". If it changed, Nina must look again. */
export async function fingerprint(shown: unknown) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(shown)));
  return [...new Uint8Array(bytes).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Only one proposal can wait for the same supplier, the same person on a day, or a message to the same person. */
export const keyOf = (content: ProposalContent) =>
  content.kind === "order"
    ? `order:${content.supplierId}`
    : content.kind === "shift"
      ? `shift:${content.personId}:${content.date}`
      : `message:${content.personId}`;

export const sameContent = (a: ProposalContent, b: ProposalContent) => canonical(a) === canonical(b);
const canonical = (c: ProposalContent) =>
  c.kind === "order"
    ? `${c.supplierId}|${c.lines.map((l) => `${l.productId}=${l.amount}`).sort().join()}`
    : c.kind === "shift"
      ? `${c.personId}|${c.date}`
      : `${c.personId}|${c.text}`;

export const waitingProposals = (db: Db) =>
  db.select().from(proposals).where(eq(proposals.status, "waiting")).orderBy(asc(proposals.id));

/** After 24 hours the facts are old, so the proposal closes by itself. */
export async function closeExpired(db: Db, now: Date, plan: Plan) {
  const oldest = new Date(now.getTime() - HOURS_TO_DECIDE * 3_600_000);
  const closed = await db
    .update(proposals)
    .set({ status: "expired", decidedAt: now })
    .where(and(eq(proposals.status, "waiting"), lt(proposals.createdAt, oldest)))
    .returning();
  for (const { content } of closed) {
    await log(db, now, {
      who: "App", through: "dashboard", result: "refused",
      action: `Closed: ${describe(plan, content).title}`,
      details: `Nobody decided in ${HOURS_TO_DECIDE} hours`,
    });
  }
}

/** The week as it would be if Nina approved everything that waits. Used to see what is still missing. */
export function withWaiting(plan: Plan, waiting: Proposal[]): Plan {
  for (const { content } of waiting) {
    if (content.kind === "shift") {
      const day = plan.days.findIndex((d) => d.date === content.date);
      if (whyNotFree(plan, personOf(plan, content.personId), day) !== null) continue;
      plan = addShift(plan, content.personId, day);
      // The message to this person comes after the approval, so it does not need Nina yet.
      plan = { ...plan, people: plan.people.map((p) => (p.id === content.personId ? { ...p, told: [...p.told, day] } : p)) };
    }
    if (content.kind === "order") {
      const day = plan.suppliers.find((s) => s.id === content.supplierId)!.deliveryDays;
      plan = {
        ...plan,
        products: plan.products.map((p) => {
          const line = content.lines.find((l) => l.productId === p.id);
          return line ? { ...p, orderAmount: null, coming: [...p.coming, { amount: line.amount, day }] } : p;
        }),
      };
    }
  }
  return plan;
}
