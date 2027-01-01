/** Claude Desktop starts this file on the computer. The dashboard must be running. */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createMcpServer, type CallApi } from "./server.ts";

const url = process.env.DASHBOARD_URL ?? "http://localhost:3002";
const token = process.env.ASSISTANT_TOKEN;
if (!token) {
  // Only errors may be written: the normal output is the connection with Claude.
  console.error('ASSISTANT_TOKEN is missing. Run "npm run connect" to see the right settings.');
  process.exit(1);
}

const callApi: CallApi = async (method, path, body) => {
  const response = await fetch(`${url}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return { ok: response.ok, data: await response.json() };
};

serveStdio(() => createMcpServer(callApi));
