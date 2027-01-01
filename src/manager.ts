/** What Nina can do in the dashboard. The assistant can never reach this code. */
import { and, eq } from "drizzle-orm";
import { log, logStep } from "./activity.ts";
import type { Db } from "./db/index.ts";
import { days, messages, orderLines, orders, products, proposals, roster } from "./db/schema.ts";
import { resetDemo } from "./db/seed.ts";
import { loadPlan, oneAtATime } from "./plan.ts";
import { closeExpired, describe, fingerprint, personOf } from "./proposals.ts";
import {
  amountToOrder, GUEST_STEP, makeOrder, MAX_GUESTS, MIN_GUESTS, ordersToSend, shiftChanges, shiftsToAdd, teamGaps,
  whyNotFree, type Order, type Plan, type ShiftChange,
} from "./rules.ts";
import { euro, names, plural, shiftMessage, weekday } from "./words.ts";

/** Short notes for the page. The text is here, so a link can never put its own words on the page. */
export const NOTES = {
  changed: "Something changed since you opened this. Please check it again.",
  decided: "This was already decided. Nothing happened twice.",
  problem: "This is not possible any more.",
  text: "Write a message between 1 and 500 letters.",
  moved: "The amounts are now under Orders to send. Change them, then send the order.",
  reset: "The demo starts again from the beginning.",
} as const;
export type Note = keyof typeof NOTES;

export const MAX_MESSAGE = 500;
export const orderFingerprint = (order: Order) =>
  fingerprint([order.supplier.id, order.arrives, order.lines.map((l) => [l.product.id, l.amount, l.cents])]);
export const messageFingerprint = (plan: Plan, change: ShiftChange) => fingerprint(shiftMessage(plan, change));

export function manager(db: Db, now: Date) {
  const change = (work: (tx: Db, plan: Plan) => Promise<Note | void>) =>
    oneAtATime(db, async (tx) => {
      const plan = await loadPlan(tx);
      await closeExpired(tx, now, plan);
      return work(tx, plan);
    });
  const done = (tx: Db, action: string, details = "") =>
    log(tx, now, { who: "Nina", through: "dashboard", action, details, result: "done" });
  const setWorks = (tx: Db, personId: string, date: string, works: boolean) =>
    tx.update(roster).set({ works }).where(and(eq(roster.personId, personId), eq(roster.date, date)));

  async function placeOrder(tx: Db, plan: Plan, order: Order) {
    const [row] = await tx
      .insert(orders)
      .values({ supplierId: order.supplier.id, arrives: plan.days[order.arrives]!.date, totalCents: order.totalCents, sentAt: now })
      .returning();
    for (const { product, amount } of order.lines) {
      await tx.insert(orderLines).values({ orderId: row!.id, productId: product.id, amount, priceCents: product.priceCents });
      await tx.update(products).set({ orderAmount: null }).where(eq(products.id, product.id));
    }
  }

  return {
    guests: (date: string, more: boolean) =>
      change(async (tx, plan) => {
        const day = plan.days.find((d) => d.date === date);
        if (!day?.open) return "problem";
        const guests = Math.max(MIN_GUESTS, Math.min(MAX_GUESTS, day.guests + (more ? GUEST_STEP : -GUEST_STEP)));
        if (guests === day.guests) return;
        await tx.update(days).set({ guests }).where(eq(days.date, date));
        await logStep(tx, now, `guests:${date}`, `Changed the guests on ${weekday(date)}`, String(day.guests), String(guests));
      }),

    /** The "Add Sara" button: adds the suggested people for one day. */
    addPeople: (date: string) =>
      change(async (tx, plan) => {
        const day = plan.days.findIndex((d) => d.date === date);
        if (day < 0) return "problem";
        const people = teamGaps(plan, day).flatMap((gap) => gap.canAdd);
        if (people.length === 0) return "changed";
        for (const person of people) await setWorks(tx, person.id, date, true);
        await done(tx, `Added ${names(people)} on ${weekday(date)}`);
      }),

    fillGaps: () =>
      change(async (tx, plan) => {
        const shifts = shiftsToAdd(plan);
        if (shifts.length === 0) return "changed";
        for (const { person, day } of shifts) await setWorks(tx, person.id, plan.days[day]!.date, true);
        await done(tx, `Filled ${plural(shifts.length, "free place", "free places")} in the week`, names(shifts.map((s) => s.person)));
      }),

    /** Adds or removes one person on one day. */
    shift: (personId: string, date: string, works: boolean) =>
      change(async (tx, plan) => {
        const person = plan.people.find((p) => p.id === personId);
        const day = plan.days.findIndex((d) => d.date === date);
        if (!person || day < 0) return "problem";
        if (works === person.works.includes(day)) return;
        if (works && whyNotFree(plan, person, day) !== null) return "problem";
        await setWorks(tx, personId, date, works);
        await done(tx, `${works ? "Added" : "Removed"} ${person.name} on ${weekday(date)}`);
      }),

    orderAmount: (productId: string, more: boolean) =>
      change(async (tx, plan) => {
        const product = plan.products.find((p) => p.id === productId);
        if (!product) return "problem";
        const amount = Math.max(0, Math.min(999, amountToOrder(plan, product) + (more ? product.packSize : -product.packSize)));
        await tx.update(products).set({ orderAmount: amount }).where(eq(products.id, productId));
      }),

    sendOrder: (supplierId: string, seen: string) =>
      change(async (tx, plan) => {
        const order = ordersToSend(plan).find((o) => o.supplier.id === supplierId);
        if (!order) return "decided";
        if ((await orderFingerprint(order)) !== seen) return "changed";
        await placeOrder(tx, plan, order);
        await done(tx, `Sent the order to ${order.supplier.name}`, euro(order.totalCents));
      }),

    /** Tells one person about the changed shifts. */
    sendShiftMessage: (personId: string, text: string, seen: string) =>
      change(async (tx, plan) => {
        const news = shiftChanges(plan).find((c) => c.person.id === personId);
        if (!news) return "decided";
        if ((await messageFingerprint(plan, news)) !== seen) return "changed";
        const clean = text.replaceAll("\r\n", "\n").trim();
        if (!clean || clean.length > MAX_MESSAGE) return "text";
        await tx.insert(messages).values({ personId, text: clean, sentAt: now });
        for (const day of [...news.added, ...news.removed]) {
          await tx
            .update(roster)
            .set({ told: news.added.includes(day) })
            .where(and(eq(roster.personId, personId), eq(roster.date, plan.days[day]!.date)));
        }
        await done(tx, `Sent a message to ${news.person.name}`);
      }),

    /** Nina approves exactly what the card showed. `seen` proves that nothing changed since. */
    approve: (id: number, seen: string, text?: string) =>
      change(async (tx, plan) => {
        const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, id));
        if (proposal?.status !== "waiting") return "decided";
        let { content } = proposal;
        const shown = describe(plan, content);
        if ((await fingerprint([content, shown])) !== seen) return "changed";
        if (shown.problem) return "problem";

        if (content.kind === "order") {
          await placeOrder(tx, plan, makeOrder(plan, content.supplierId, content.lines));
        } else if (content.kind === "shift") {
          await setWorks(tx, content.personId, content.date, true);
        } else {
          const clean = (text ?? content.text).replaceAll("\r\n", "\n").trim();
          if (!clean || clean.length > MAX_MESSAGE) return "text";
          content = { ...content, text: clean };
          await tx.insert(messages).values({ personId: content.personId, text: clean, sentAt: now });
        }
        await tx.update(proposals).set({ status: "done", decidedAt: now, content }).where(eq(proposals.id, id));
        await done(tx, `Approved: ${shown.title}`, content.kind === "shift" ? `Next: tell ${personOf(plan, content.personId).name}` : "");
      }),

    refuse: (id: number) =>
      change(async (tx, plan) => {
        const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, id));
        if (proposal?.status !== "waiting") return "decided";
        await tx.update(proposals).set({ status: "refused", decidedAt: now }).where(eq(proposals.id, id));
        await log(tx, now, {
          who: "Nina", through: "dashboard", result: "refused", action: `Refused: ${describe(plan, proposal.content).title}`,
        });
      }),

    /** Moves the amounts of a prepared order to the Products page, where Nina can change them. */
    changeOrder: (id: number) =>
      change(async (tx, plan) => {
        const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, id));
        if (proposal?.status !== "waiting" || proposal.content.kind !== "order") return "decided";
        for (const { productId, amount } of proposal.content.lines) {
          await tx.update(products).set({ orderAmount: amount }).where(eq(products.id, productId));
        }
        await tx.update(proposals).set({ status: "changed", decidedAt: now }).where(eq(proposals.id, id));
        await done(tx, `Took over: ${describe(plan, proposal.content).title}`, "To change the amounts");
        return "moved";
      }),

    reset: (today: string) =>
      oneAtATime(db, async (tx): Promise<Note> => {
        await resetDemo(tx, today);
        return "reset";
      }),
  };
}
export type Manager = ReturnType<typeof manager>;
