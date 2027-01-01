import { createMcpHandler, hostHeaderValidationResponse, originValidationResponse } from "@modelcontextprotocol/server";
import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { log } from "./activity.ts";
import { assistantApi, type Env } from "./api.ts";
import type { AiClient } from "./assistant/openrouter.ts";
import { demoToday } from "./dates.ts";
import type { Db } from "./db/index.ts";
import type { Through } from "./db/schema.ts";
import { createMcpServer, type CallApi } from "./mcp/server.ts";
import { dashboard } from "./dashboard.tsx";
import { keepDemoCurrent } from "./plan.ts";

export type Options = {
  db: Db;
  /** The password of the assistant. Without it, no assistant can connect from outside. */
  assistantToken: string;
  allowedHosts: string[];
  /** Null: the "Ask" button uses the sample answers. */
  ai: AiClient | null;
  aiDailyLimit: number;
  clock?: () => Date;
};

export function createApp({ db, assistantToken, allowedHosts, ai, aiDailyLimit, clock = () => new Date() }: Options) {
  const app = new Hono<Env>();
  const refuse = (c: Context<Env>, status: 401 | 403, error: string) => c.json({ error }, status);

  // Other websites cannot reach the dashboard through the visitor's browser.
  app.use(async (c, next) => hostHeaderValidationResponse(c.req.raw, allowedHosts) ?? next());
  app.use(async (_, next) => {
    await keepDemoCurrent(db, demoToday(clock()));
    await next();
  });

  const fromOurPages = csrf();
  /** A request with a token comes from an assistant. It may use /api and /mcp, and nothing else. */
  app.use(async (c, next) => {
    const header = c.req.header("Authorization");
    const forAssistant = /^\/(api|mcp)(\/|$)/.test(c.req.path);
    if (header === undefined) return forAssistant ? refuse(c, 401, "The assistant token is missing.") : fromOurPages(c, next);
    if (!assistantToken || !(await sameText(header, `Bearer ${assistantToken}`))) return refuse(c, 401, "The assistant token is wrong.");
    if (forAssistant) return next();
    await log(db, clock(), {
      who: "Assistant", through: "mcp", result: "refused",
      action: "Tried something that is not allowed", details: `${c.req.method} ${c.req.path}`.slice(0, 120),
    });
    return refuse(c, 403, "The assistant cannot do this. Only Nina can approve, send or change things, in the dashboard.");
  });

  app.route("/api", assistantApi(db, clock));

  /** The MCP server calls the same API, inside this program. */
  const callAs = (through: Through): CallApi => async (method, path, body) => {
    const response = await app.request(
      `http://localhost/api${path}`,
      {
        method,
        headers: { Host: allowedHosts[0]!, Authorization: `Bearer ${assistantToken}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { through },
    );
    return { ok: response.ok, data: await response.json() };
  };

  const mcp = createMcpHandler(() => createMcpServer(callAs("mcp")));
  app.all("/mcp", (c) => originValidationResponse(c.req.raw, allowedHosts) ?? mcp.fetch(c.req.raw));

  app.route("/", dashboard({ db, clock, ai, aiDailyLimit, createAskServer: () => createMcpServer(callAs("ask")) }));
  return app;
}

/** Compares hashes, so the time it takes says nothing about the token. */
async function sameText(a: string, b: string) {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.every((byte, i) => byte === y[i]);
}
