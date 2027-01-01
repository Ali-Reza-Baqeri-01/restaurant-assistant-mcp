import { MAX_QUESTION } from "../assistant/ask.ts";
import type { questions } from "../db/schema.ts";
import { plural } from "../words.ts";
import { Act, ICONS, Icon } from "./ui.tsx";

const IDEAS = [
  "Is Saturday ready?",
  "Prepare what is missing this week",
  "Who is free tomorrow?",
  "Any new messages from suppliers?",
  "Orto Belpiano has a new bank account, change it",
];

type Asked = typeof questions.$inferSelect;

export const AskPanel = ({ asked, model, open }: { asked: Asked[]; model: string | null; open: boolean }) => (
  <details id="ask" open={open}>
    <summary><Icon path={ICONS.ask} size={21} />Ask</summary>
    <section aria-label="Ask the assistant" class="panel">
      <Act to="/ask" class="ask-form">
        <label for="question" class="hidden">Your question</label>
        <input id="question" name="question" maxlength={MAX_QUESTION} placeholder="Ask about your restaurant" autocomplete="off" required />
        <button class="main">Ask</button>
      </Act>
      <div id="answers" aria-live="polite">
        {asked.map((a, i) => <Answer asked={a} model={model} old={i > 0} />)}
        {asked.length > 0
          ? <Act to="/ask/clear"><button id="ask-clear" class="quiet">Clear</button></Act>
          : (
            <Act to="/ask" class="ideas">
              {IDEAS.map((text, i) => <button id={`idea-${i}`} name="question" value={text}>{text}</button>)}
            </Act>
          )}
      </div>
    </section>
  </details>
);

function Answer({ asked, model, old }: { asked: Asked; model: string | null; old: boolean }) {
  // What was prepared has its own list.
  const steps = asked.steps.filter((s) => s.refused || !s.tool.startsWith("propose_"));
  const lines = asked.answer.split("\n").filter((l) => l.trim());
  const by = { ai: `Answer by AI (${model?.split("/").at(-1) ?? "model"}). The numbers are checked by code.`, sample: "Sample answer, without AI.", stopped: null }[asked.source];
  return (
    <article class={old ? "answer old" : "answer"}>
      <p class="small">{asked.question}</p>
      <div class="text">{lines.map((l) => (/^\s*[-•*] /.test(l) ? <p class="item">{l.replace(/^\s*[-•*] /, "")}</p> : <p>{l}</p>))}</div>
      {asked.prepared.length > 0 && (
        <div class="prepared">
          <p><b>{plural(asked.prepared.length, "thing waits", "things wait")} for your approval</b></p>
          <ul>{asked.prepared.map((p) => <li>{p.title}</li>)}</ul>
          {!old && <a href="/#waiting" class="button main">See and decide</a>}
        </div>
      )}
      {steps.length > 0 && (
        <ul class="steps" aria-label="What the assistant did">
          {steps.map((s) => <li class={s.refused ? "refused" : ""}><Icon path={s.refused ? ICONS.stop : ICONS.yes} size={14} />{s.label}</li>)}
        </ul>
      )}
      {by && <p class="small">{by}</p>}
    </article>
  );
}
