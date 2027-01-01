import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createApp, type Options } from "../src/app.tsx";
import type { Db } from "../src/db/index.ts";
import * as schema from "../src/db/schema.ts";
import { resetDemo } from "../src/db/seed.ts";

export const TODAY = "2027-01-13";
export const NOW = new Date("2027-01-13T09:00:00Z");

/** A new, empty database in memory. */
export const newDb = async () => {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db as unknown as Db;
};
let started: Promise<Db> | undefined;

/** The demo week, fresh for each test. One database in memory for each test file, because starting it is slow. */
export async function testDb(): Promise<Db> {
  const db = await (started ??= newDb());
  await resetDemo(db, TODAY);
  await db.delete(schema.aiCalls);
  return db;
}

export const TOKEN = "test-token";

/** The whole app on a fresh database, with a clock the test can move. */
export async function testApp(options: Partial<Options> = {}) {
  const db = await testDb();
  const clock = { now: NOW };
  const app = createApp({
    db, assistantToken: TOKEN, allowedHosts: ["localhost"], ai: null, aiDailyLimit: 100, clock: () => clock.now, ...options,
  });

  const page = async (path: string) => (await app.request(path, { headers: { Host: "localhost" } })).text();
  /** Presses a button on a page: finds its form in the HTML and sends exactly what the browser would send. */
  const press = async (path: string, buttonId: string, changes: Record<string, string> = {}) => {
    const html = await page(path);
    const forms = [...html.matchAll(/<form [^>]*action="([^"]+)"[^>]*>(.*?)<\/form>/gs)];
    const form = forms.find(([, , inside]) => inside!.includes(`id="${buttonId}"`));
    if (!form) throw new Error(`No button ${buttonId} on ${path}`);
    const fields = new URLSearchParams();
    for (const [, name, value] of form[2]!.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) fields.set(name!, unescape(value!));
    for (const [, name, value] of form[2]!.matchAll(/<textarea[^>]* name="([^"]+)"[^>]*>([^<]*)<\/textarea>/g)) fields.set(name!, unescape(value!));
    const own = form[2]!.match(new RegExp(`<button id="${buttonId}" name="([^"]+)" value="([^"]*)"`));
    if (own) fields.set(own[1]!, unescape(own[2]!));
    for (const [name, value] of Object.entries(changes)) fields.set(name, value);
    return send(form[1]!, fields);
  };
  const send = async (action: string, fields: URLSearchParams | Record<string, string>, headers: Record<string, string> = {}) => {
    const response = await app.request(action, {
      method: "POST",
      headers: { Host: "localhost", Origin: "http://localhost", "Content-Type": "application/x-www-form-urlencoded", ...headers },
      body: new URLSearchParams(fields).toString(),
    });
    return { status: response.status, to: response.headers.get("location"), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  };

  /** Claude, connected to the real MCP server over HTTP. */
  const claude = async (token = TOKEN) => {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}`, Host: "localhost" } },
      fetch: async (url, init) => app.request(new Request(url, init)),
    }));
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const text = result.content.map((c) => (c.type === "text" ? c.text : "")).join("");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any = text;
      try { data = JSON.parse(text); } catch { /* plain text */ }
      return { ok: !result.isError, data, text };
    };
    return { client, use };
  };
  return { db, app, clock, page, press, send, claude, log: () => db.select().from(schema.activity).orderBy(schema.activity.id) };
}

const unescape = (s: string) => s.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
