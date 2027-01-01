/** The way Claude Desktop connects: it starts a program and talks to it. */
import { serve, type ServerType } from "@hono/node-server";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, expect, it } from "vitest";
import { testApp, TOKEN } from "./helpers.ts";

let server: ServerType, port: number;
beforeAll(async () => {
  const { app } = await testApp();
  await new Promise<void>((ready) => { server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) => { port = info.port; ready(); }); });
});
afterAll(() => { server.close(); });

const start = async (env: Record<string, string>) => {
  const client = new Client({ name: "desktop", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["node_modules/tsx/dist/cli.mjs", "src/mcp/stdio.ts"], env }));
  return client;
};

it("answers over stdio with the same facts", async () => {
  const client = await start({ DASHBOARD_URL: `http://localhost:${port}`, ASSISTANT_TOKEN: TOKEN });
  expect(client.getInstructions()).toContain("Osteria Nina");
  const result = await client.callTool({ name: "check_day", arguments: { day: "Saturday" } });
  expect(JSON.stringify(result.content)).toContain("Saturday 16 January");
  await client.close();
});

it("says clearly when the dashboard is not running", async () => {
  const client = await start({ DASHBOARD_URL: "http://localhost:9", ASSISTANT_TOKEN: TOKEN });
  const result = await client.callTool({ name: "check_week", arguments: {} });
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("Ask Nina to start it");
  await client.close();
});
