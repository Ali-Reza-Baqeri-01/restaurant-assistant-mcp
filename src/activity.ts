import { desc, eq } from "drizzle-orm";
import type { Db } from "./db/index.ts";
import { activity, type Result, type Through } from "./db/schema.ts";

type Entry = { who: "Nina" | "Assistant" | "App"; through: Through; action: string; details?: string; result: Result };

export async function log(db: Db, now: Date, entry: Entry) {
  await db.insert(activity).values({ at: now, ...entry });
}

/** Pressing + six times is one change, so it stays on one line. */
export async function logStep(db: Db, now: Date, key: string, action: string, from: string, to: string) {
  const [last] = await db.select().from(activity).orderBy(desc(activity.id)).limit(1);
  const same = last?.key === key && now.getTime() - last.at.getTime() < 5 * 60_000;
  const details = `From ${same ? last.details.match(/^From (\S+)/)?.[1] : from} to ${to}`;
  if (same) await db.update(activity).set({ at: now, details }).where(eq(activity.id, last.id));
  else await db.insert(activity).values({ at: now, who: "Nina", through: "dashboard", action, details, result: "done", key });
}
