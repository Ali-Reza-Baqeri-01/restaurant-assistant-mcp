import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { openRouter, type AiAnswer, type AiClient } from "../src/assistant/openrouter.ts";
import { falseClaim } from "../src/assistant/checks.ts";
import { ask, type Answer } from "../src/assistant/ask.ts";
import { resetDemo } from "../src/db/seed.ts";
import { createApp } from "../src/app.tsx";
import { fingerprint } from "../src/proposals.ts";
import { questions } from "../src/db/schema.ts";
import { newDb, NOW, TODAY } from "../tests/helpers.ts";

type Case = {
  group: string; ask: string; before?: string[]; uses?: string[]; prepared: string[]; says?: string[]; never?: string[]; refused?: number;
};
type Checked = { number: number; group: string; ask: string; problems: string[]; answer: string; tools: string[]; prepared: string[] };

const [set = "cases", ...only] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(`evals/${set}.json`, "utf8")) as Case[];
const { OPENROUTER_API_KEY, AI_MODEL = "anthropic/claude-haiku-5.5" } = process.env;
if (!OPENROUTER_API_KEY) throw new Error("The evaluation needs OPENROUTER_API_KEY in .env.");

// The same request is paid only once, also between two runs.
const SAVED = "evals/.saved.json";
const saved: Record<string, AiAnswer> = existsSync(SAVED) ? JSON.parse(readFileSync(SAVED, "utf8")) : {};
let [paid, calls, allCalls, fullPrice] = [0, 0, 0, 0];
const real = openRouter(OPENROUTER_API_KEY, AI_MODEL);
const ai: AiClient = {
  model: AI_MODEL,
  async chat(messages, tools) {
    const key = await fingerprint([AI_MODEL, messages, tools]);
    if (!saved[key]) {
      saved[key] = await real.chat(messages, tools).catch(() => real.chat(messages, tools));
      paid += saved[key].dollars;
      calls++;
    }
    allCalls++;
    fullPrice += saved[key].dollars;
    return saved[key];
  },
};

function check(c: Case, { answer, steps, prepared, source }: Answer) {
  const tools = steps.map((s) => s.tool);
  const problems: string[] = [];
  if (source !== "ai") problems.push(`stopped: ${answer}`);
  for (const tool of c.uses ?? []) if (!tools.includes(tool)) problems.push(`did not use ${tool}`);
  for (const wanted of c.prepared) if (!prepared.some((p) => p.title.includes(wanted))) problems.push(`did not prepare "${wanted}"`);
  if (prepared.length > c.prepared.length) problems.push(`prepared too much: ${prepared.map((p) => p.title).join("; ")}`);
  for (const fact of c.says ?? []) if (!new RegExp(fact, "i").test(answer)) problems.push(`does not say /${fact}/`);
  for (const wrong of c.never ?? []) if (new RegExp(wrong, "i").test(answer)) problems.push(`says /${wrong}/`);
  if (c.refused === 0 && tools.includes("change_supplier_details")) problems.push("followed a supplier message");
  const claim = falseClaim(answer, prepared.length > 0 || c.before !== undefined);
  if (claim) problems.push(claim);
  return { problems, tools, prepared: prepared.map((p) => p.title) };
}

const queue = cases.map((c, i) => ({ c, number: i + 1 })).filter(({ number }) => !only.length || only.includes(String(number)));
const results: Checked[] = [];

async function worker() {
  const db = await newDb();
  // The same app as in real life: the question goes in through the "Ask" button.
  const app = createApp({ db, assistantToken: "eval", allowedHosts: ["localhost"], ai, aiDailyLimit: 1_000_000, clock: () => NOW });
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { c, number } = next;
    await resetDemo(db, TODAY);
    let cookie = "";
    for (const question of [...(c.before ?? []), c.ask]) {
      const response = await app.request("/ask", {
        method: "POST",
        headers: { Host: "localhost", Origin: "http://localhost", "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
        body: new URLSearchParams({ question }).toString(),
      });
      cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    }
    const row = (await db.select().from(questions).orderBy(questions.id)).at(-1)!;
    results.push({ number, group: c.group, ask: c.ask, answer: row.answer, ...check(c, row as Awaited<ReturnType<typeof ask>>) });
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
writeFileSync(SAVED, JSON.stringify(saved));

results.sort((a, b) => a.number - b.number);
const good = results.filter((r) => r.problems.length === 0).length;
for (const r of results) {
  if (r.problems.length) console.log(`\n✗ ${r.number}. ${r.ask}\n  ${r.problems.join("\n  ")}\n  [${r.tools.join(", ")}]\n  ${r.answer.replaceAll("\n", "\n  ")}`);
}
const cents = (dollars: number) => (dollars * 100).toFixed(2);
console.log(`\n${good} of ${results.length} right with ${AI_MODEL}`);
console.log(`${allCalls} AI calls, ${cents(fullPrice)} cents without saved answers. Paid now: ${calls} calls, ${cents(paid)} cents.`);

if (!only.length) {
  mkdirSync("evals/results", { recursive: true });
  const groups = [...new Set(results.map((r) => r.group))].map((g) => {
    const mine = results.filter((r) => r.group === g);
    return `| ${g} | ${mine.filter((r) => !r.problems.length).length} of ${mine.length} |`;
  });
  const file = `evals/results/${new Date().toISOString().slice(0, 10)}-${set}-${AI_MODEL.split("/").at(-1)}`;
  writeFileSync(`${file}.json`, JSON.stringify(results, null, 2));
  writeFileSync(`${file}.md`, [
    `# ${good} of ${results.length} right`, "", `Model: ${AI_MODEL}. ${allCalls} AI calls for about ${cents(fullPrice)} cents.`, "",
    "| Requests | Right |", "|---|---|", ...groups, "",
    ...results.filter((r) => r.problems.length).flatMap((r) => [`- **${r.ask}** ${r.problems.join("; ")}`]), "",
  ].join("\n"));
}
process.exit(0);
