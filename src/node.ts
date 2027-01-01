import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./app.tsx";
import { openRouter } from "./assistant/openrouter.ts";
import { connect } from "./db/index.ts";

const { DATABASE_URL, ASSISTANT_TOKEN, OPENROUTER_API_KEY, AI_MODEL, AI_DAILY_LIMIT, PORT, HOST, ALLOWED_HOSTS } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is missing. Copy .env.example to .env first.");

const { db } = connect(DATABASE_URL);
const app = createApp({
  db,
  // Without a token in .env nobody outside can know this one, so only the "Ask" button works.
  assistantToken: ASSISTANT_TOKEN || crypto.randomUUID(),
  allowedHosts: ALLOWED_HOSTS?.split(",") ?? ["localhost", "127.0.0.1"],
  ai: OPENROUTER_API_KEY ? openRouter(OPENROUTER_API_KEY, AI_MODEL || "anthropic/claude-haiku-5.5") : null,
  aiDailyLimit: Number(AI_DAILY_LIMIT) || 200,
});

const site = new Hono();
site.use("/static/*", serveStatic({ root: "./public", rewriteRequestPath: (path) => path.replace("/static", "") }));
site.route("/", app);

// Only this computer can open it, unless HOST says something else.
serve({ fetch: site.fetch, port: Number(PORT) || 3002, hostname: HOST || "127.0.0.1" }, ({ port }) => {
  console.log(`Osteria Nina is open: http://localhost:${port}`);
});
