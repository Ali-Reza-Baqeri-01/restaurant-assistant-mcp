/** Prints how to connect Claude or Codex, and makes a token the first time. */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

let token = process.env.ASSISTANT_TOKEN;
if (!token) {
  token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  const env = readFileSync(".env", "utf8");
  if (/^ASSISTANT_TOKEN=.*$/m.test(env)) writeFileSync(".env", env.replace(/^ASSISTANT_TOKEN=.*$/m, `ASSISTANT_TOKEN=${token}`));
  else appendFileSync(".env", `\nASSISTANT_TOKEN=${token}\n`);
  console.log("A new token is saved in .env. Restart the dashboard if it is running.\n");
}

const url = `http://localhost:${process.env.PORT ?? 3002}`;
const desktop = {
  mcpServers: {
    restaurant: {
      command: "node",
      args: [resolve("node_modules/tsx/dist/cli.mjs"), resolve("src/mcp/stdio.ts")],
      env: { DASHBOARD_URL: url, ASSISTANT_TOKEN: token },
    },
  },
};
console.log(`Claude Desktop: Settings > Developer > Edit Config, add this, then restart Claude Desktop:

${JSON.stringify(desktop, null, 2)}

Claude Code: run this once in a terminal that has the "claude" command:

claude mcp add --transport http restaurant ${url}/mcp --header "Authorization: Bearer ${token}"

Codex: add this to the file .codex/config.toml in your user folder, then restart Codex:

[mcp_servers.restaurant]
url = "${url}/mcp"
http_headers = { Authorization = "Bearer ${token}" }

Keep the token private. It can read the week and prepare work, but it cannot approve or send.`);
