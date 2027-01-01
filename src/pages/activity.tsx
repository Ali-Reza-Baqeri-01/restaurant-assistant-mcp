import { localDate, TIMEZONE } from "../dates.ts";
import type { activity } from "../db/schema.ts";
import { longDate } from "../words.ts";
import { Act, ICONS, Icon } from "./ui.tsx";

type Entry = typeof activity.$inferSelect;

const RESULT = { done: ["Done", "ok", ICONS.yes], waiting: ["Waiting", "wait", ICONS.wait], refused: ["Refused", "hot", ICONS.stop] } as const;
const THROUGH = { dashboard: "", ask: " · Ask button", mcp: " · AI app (MCP)" };
const time = (at: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(at);

export function ActivityPage({ entries, onlyAssistant }: { entries: Entry[]; onlyAssistant: boolean }) {
  const days = Map.groupBy(entries, (e) => localDate(e.at));
  return (
    <section class="card" aria-labelledby="log-title">
      <div class="row head">
        <h2 id="log-title">{onlyAssistant ? "What the assistant did" : "Everything that happened"}</h2>
        <div class="switch" role="group" aria-label="Show">
          <a id="who-all" href="/activity" aria-current={onlyAssistant ? undefined : "true"}>All</a>
          <a id="who-assistant" href="/activity?who=assistant" aria-current={onlyAssistant ? "true" : undefined}>Assistant</a>
        </div>
      </div>
      {entries.length === 0 && <p class="small">Nothing yet. Every change and every request of the assistant appears here.</p>}
      {[...days].map(([date, list]) => (
        <>
          <h3>{longDate(date)}</h3>
          <ul class="log">
            {list.map((e) => {
              const [word, look, icon] = RESULT[e.result];
              return (
                <li>
                  <span class="small">{time(e.at)}</span>
                  <div><b>{e.action}</b><p class="small">{e.who}{THROUGH[e.through]}{e.details && ` · ${e.details}`}</p></div>
                  <span class={`chip ${look}`}><Icon path={icon} size={14} />{word}</span>
                </li>
              );
            })}
          </ul>
        </>
      ))}
      <Act to="/actions/reset" class="reset"><button id="reset">Start the demo again</button><span class="small">Puts back the first data and empties this list.</span></Act>
    </section>
  );
}
