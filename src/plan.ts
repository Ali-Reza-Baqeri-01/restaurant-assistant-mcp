import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "./db/index.ts";
import * as t from "./db/schema.ts";
import { resetDemo } from "./db/seed.ts";
import type { Plan } from "./rules.ts";

/**
 * Runs one change after the other. A small restaurant never needs two at the same moment,
 * and this way approving twice can never create two orders.
 */
export function oneAtATime<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(42)`);
    return work(tx);
  });
}

/** The demo always shows the current week. When a new one starts, the data starts again. */
export async function keepDemoCurrent(db: Db, today: string) {
  const firstDay = async (from: Db) => (await from.select().from(t.days).orderBy(asc(t.days.date)).limit(1))[0]?.date;
  if ((await firstDay(db)) === today) return;
  await oneAtATime(db, async (tx) => {
    if ((await firstDay(tx)) !== today) await resetDemo(tx, today);
  });
}

/** Everything the rules need. No phone numbers and no bank details: they never leave the database. */
export async function loadPlan(db: Db): Promise<Plan> {
  const days = await db.select().from(t.days).orderBy(asc(t.days.date));
  const people = await db.select().from(t.people).orderBy(asc(t.people.position));
  const roster = await db.select().from(t.roster).orderBy(asc(t.roster.date));
  const suppliers = await db.select().from(t.suppliers).orderBy(asc(t.suppliers.position));
  const products = await db.select().from(t.products).orderBy(asc(t.products.position));
  const coming = await db
    .select({ productId: t.orderLines.productId, amount: t.orderLines.amount, arrives: t.orders.arrives })
    .from(t.orderLines)
    .innerJoin(t.orders, eq(t.orders.id, t.orderLines.orderId))
    .orderBy(asc(t.orders.arrives), asc(t.orderLines.id));

  const dayOf = (date: string) => days.findIndex((d) => d.date === date);
  return {
    days,
    people: people.map(({ id, name, job, maxDays }) => {
      const mine = roster.filter((r) => r.personId === id);
      const when = (test: (r: (typeof mine)[number]) => boolean) => mine.filter(test).map((r) => dayOf(r.date));
      return {
        id, name, job, maxDays,
        available: when((r) => r.available),
        works: when((r) => r.works),
        told: when((r) => r.told),
      };
    }),
    suppliers: suppliers.map(({ id, name, deliveryDays }) => ({ id, name, deliveryDays })),
    products: products.map(({ id, name, unit, stock, usePerGuest, packSize, priceCents, supplierId, orderAmount }) => ({
      id, name, unit, stock, usePerGuest, packSize, priceCents, supplierId, orderAmount,
      coming: coming
        .filter((c) => c.productId === id)
        .map((c) => ({ amount: c.amount, day: dayOf(c.arrives) })),
    })),
  };
}
