import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { demoToday } from "../dates.ts";
import type { Db } from "./index.ts";
import * as schema from "./schema.ts";
import { resetDemo } from "./seed.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is missing. Copy .env.example to .env first.");

const client = postgres(url, { max: 1, onnotice: () => {} });
const db = drizzle(client, { schema });
await migrate(db, { migrationsFolder: "drizzle" });

const empty = (await db.select().from(schema.days).limit(1)).length === 0;
if (empty || process.argv.includes("--reset")) {
  await resetDemo(db as Db, demoToday(new Date()));
  console.log("The demo week is loaded.");
} else {
  console.log("The database is ready.");
}
await client.end();
