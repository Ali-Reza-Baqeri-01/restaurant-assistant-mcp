import type { messages } from "../db/schema.ts";
import { MAX_MESSAGE, messageFingerprint } from "../manager.ts";
import { personOf, type Proposal } from "../proposals.ts";
import { JOBS, peopleNeeded, shiftChanges, shiftsToAdd, teamGaps, whyNotFree, working, type Person, type Plan } from "../rules.ts";
import { plural, shiftMessage, weekday } from "../words.ts";
import { Act, ICONS, Icon } from "./ui.tsx";

type Props = { plan: Plan; waiting: Proposal[]; sent: (typeof messages.$inferSelect)[] };

export async function TeamPage({ plan, waiting, sent }: Props) {
  const gaps = plan.days.filter((_, day) => teamGaps(plan, day).length > 0).length;
  const changes = await Promise.all(shiftChanges(plan).map(async (c) => ({ ...c, seen: await messageFingerprint(plan, c) })));
  const prepared = (person: Person, date: string) =>
    waiting.some(({ content }) => content.kind === "shift" && content.personId === person.id && content.date === date);

  return (
    <div class="split">
      <section class="card" aria-labelledby="team-title">
        <div class="row head">
          <div><h2 id="team-title">{gaps ? `${plural(gaps, "day needs", "days need")} more people` : "Every day is covered"}</h2><p class="small">Tap a free day to add someone</p></div>
          {shiftsToAdd(plan).length > 0 && <Act to="/actions/fill-gaps"><button id="fill" class="main">Fill the gaps</button></Act>}
        </div>
        {JOBS.map((job) => (
          <div class="team-grid" role="group" aria-label={job === "kitchen" ? "Kitchen" : "Floor"}>
            <h3>{job === "kitchen" ? "Kitchen" : "Floor"}</h3>
            {plan.days.map(({ date, open }, day) => {
              const [has, needed] = [working(plan, job, day).length, peopleNeeded(plan, job, day)];
              return <span class={has < needed ? "col hot" : "col"}>{weekday(date).slice(0, 3)}<b>{open ? `${has}/${needed}` : "–"}</b></span>;
            })}
            {plan.people.filter((p) => p.job === job).map((person) => (
              <>
                <div class="who"><span class={`face f${plan.people.indexOf(person) % 5}`} aria-hidden="true">{person.name[0]}</span><span><b>{person.name}</b><span class="small">{person.works.length}/{person.maxDays} days</span></span></div>
                {plan.days.map(({ date }, day) => <Cell plan={plan} person={person} day={day} prepared={prepared(person, date)} />)}
              </>
            ))}
          </div>
        ))}
        <div class="legend small"><span><i class="on"></i>Working</span><span><i class="new"></i>Not told yet</span><span><i class="free"></i>Free</span><span><i></i>Not free</span></div>
      </section>
      <section class="stack" aria-label="Messages">
        <div class="card">
          <h2>{changes.length ? `${plural(changes.length, "message", "messages")} to send` : "Messages"}</h2>
          {changes.length === 0 && <p class="small">When you change a shift, a message for that person appears here.</p>}
          {sent.length > 0 && <><h3>Sent</h3>{sent.map((m) => <p class="good">{personOf(plan, m.personId).name} has the message</p>)}</>}
        </div>
        {changes.map((change) => (
          <article class="card">
            <Act to="/actions/send-message" fields={{ person: change.person.id, seen: change.seen }}>
              <h3><label for={`message-${change.person.id}`}>{change.person.name}</label></h3>
              <textarea id={`message-${change.person.id}`} name="text" rows={6} maxlength={MAX_MESSAGE}>{shiftMessage(plan, change)}</textarea>
              <button id={`tell-${change.person.id}`} class="main">Send to {change.person.name}</button>
            </Act>
          </article>
        ))}
      </section>
    </div>
  );
}

function Cell({ plan, person, day, prepared }: { plan: Plan; person: Person; day: number; prepared: boolean }) {
  const { date } = plan.days[day]!;
  const works = person.works.includes(day);
  const why = whyNotFree(plan, person, day);
  const isNew = works && !person.told.includes(day);
  const label = (says: string) => `${person.name}, ${weekday(date)}: ${says}`;
  if (!works && prepared) {
    return <a class="cell prepared" href="/#waiting" aria-label={label("prepared by the assistant, waits for you")}><Icon path={ICONS.wait} size={20} /></a>;
  }
  if (!works && why) {
    const says = { closed: "closed", max_days: "has enough days", not_available: "not free", working: "" }[why];
    return <span class="cell off" role="img" aria-label={label(says)}><Icon path={ICONS.no} size={20} /></span>;
  }
  return (
    <Act to="/actions/shift" fields={{ person: person.id, date, works: works ? "0" : "1" }}>
      <button id={`shift-${person.id}-${day}`} class={`cell ${isNew ? "new" : works ? "on" : "free"}`} aria-label={label(works ? `working${isNew ? ", not told yet" : ""}, remove` : "free, add")}>
        <Icon path={works ? ICONS.yes : ICONS.plus} size={20} />
      </button>
    </Act>
  );
}
