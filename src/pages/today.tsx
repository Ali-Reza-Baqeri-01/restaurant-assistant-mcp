import type { Child } from "hono/jsx";
import type { ProposalContent } from "../db/schema.ts";
import { MAX_MESSAGE } from "../manager.ts";
import { describe, fingerprint, HOURS_TO_DECIDE, type Description, type Proposal } from "../proposals.ts";
import { JOBS, peopleNeeded, runsOut, teamGaps, working, type Need, type Plan } from "../rules.ts";
import { dayNumber, euro, goods, list, longDate, missingPeople, names, nearDay, plural, SERVICE, weekday } from "../words.ts";
import { Act, ICONS, Icon, Stepper } from "./ui.tsx";

type Props = { plan: Plan; waiting: Proposal[]; needs: Need[]; day: number; now: Date };

export async function TodayPage({ plan, waiting, needs, day, now }: Props) {
  const cards = await Promise.all(
    waiting.map(async (proposal) => {
      const shown = describe(plan, proposal.content);
      return <WaitingCard proposal={proposal} shown={shown} seen={await fingerprint([proposal.content, shown])} now={now} />;
    }),
  );
  return (
    <div class="today">
      {cards.length > 0 && (
        <section id="waiting" class="first" aria-labelledby="waiting-title">
          <h2 id="waiting-title">{plural(cards.length, "thing waits", "things wait")} for you</h2>
          <p class="small">The assistant prepared this. Nothing happens until you approve it.</p>
          <ul class="cards">{cards}</ul>
        </section>
      )}
      <section class="first" aria-labelledby="needs-title">
        {needs.length > 0
          ? <><h2 id="needs-title">{plural(needs.length, "thing needs you", "things need you")}</h2><ul class="cards">{needs.map((need, i) => <NeedCard plan={plan} need={need} main={i === 0 && cards.length === 0} />)}</ul></>
          : cards.length > 0
            ? <p class="calm" id="needs-title">Everything else is ready for the week.</p>
            : <div class="calm big"><Icon path={ICONS.yes} size={28} /><div><h2 id="needs-title">You are ready for the week</h2><p>Every day has enough people and enough food.</p></div></div>}
      </section>
      <div class="top">
        <Board plan={plan} chosen={day} />
        <ChosenDay plan={plan} day={day} />
      </div>
    </div>
  );
}

// ---- Waiting for you ----

const KIND: Record<ProposalContent["kind"], [icon: string, look: string]> = {
  order: [ICONS.food, "yellow"], shift: [ICONS.team, "green"], message: [ICONS.message, "blue"],
};

function WaitingCard({ proposal, shown, seen, now }: { proposal: Proposal; shown: Description; seen: string; now: Date }) {
  const { id, content } = proposal;
  const hours = Math.max(1, Math.ceil(HOURS_TO_DECIDE - (now.getTime() - proposal.createdAt.getTime()) / 3_600_000));
  const [icon, look] = KIND[content.kind];
  const approve = `approve-form-${id}`;
  return (
    <li class="card waiting">
      <div class="row"><span class={`round ${look}`}><Icon path={icon} /></span><span class="chip">{plural(hours, "hour", "hours")} left</span></div>
      <div class="grow">
        <h3>{shown.title}</h3>
        {shown.lines.map((l) => <p class="line"><span>{l.text}</span><span>{l.value}</span></p>)}
        {shown.facts.map((fact) => <p class="small">{fact}</p>)}
        {shown.warnings.map((warning) => <p class="warning">{warning}</p>)}
        {shown.problem && <p class="warning">{shown.problem} You can remove this.</p>}
        <p class="small">Reason from the assistant: “{proposal.reason}”</p>
      </div>
      {content.kind === "message" && (
        <>
          <label for={`text-${id}`} class="hidden">Message</label>
          <textarea id={`text-${id}`} name="text" form={approve} rows={5} maxlength={MAX_MESSAGE}>{content.text}</textarea>
        </>
      )}
      <div class="buttons">
        {!shown.problem && (
          <form id={approve} method="post" action="/actions/approve">
            <input type="hidden" name="back" value="/" /><input type="hidden" name="id" value={String(id)} /><input type="hidden" name="seen" value={seen} />
            <button id={`approve-${id}`} class="main" aria-label={`Approve: ${shown.title}`}>{content.kind === "message" ? "Approve and send" : "Approve"}</button>
          </form>
        )}
        {content.kind === "order" && <Act to="/actions/change-order" fields={{ id }}><button id={`change-${id}`} aria-label={`Change: ${shown.title}`}>Change</button></Act>}
        <Act to="/actions/refuse" fields={{ id }}><button id={`refuse-${id}`} aria-label={`Refuse: ${shown.title}`}>{shown.problem ? "Remove" : "Refuse"}</button></Act>
      </div>
    </li>
  );
}

// ---- What needs Nina ----

function NeedCard({ plan, need, main }: { plan: Plan; need: Need; main: boolean }) {
  const look = main ? "main" : "soft";
  let icon: [string, string], what: string, why: string, act: Child;
  switch (need.kind) {
    case "team": {
      const people = need.gaps.flatMap((g) => g.canAdd);
      const { date, guests } = plan.days[need.day]!;
      icon = [ICONS.team, "green"];
      what = `You need ${missingPeople(need.gaps)}`;
      why = `${guests} guests. ${people.length ? `${names(people)} ${people.length === 1 ? "is" : "are"} free.` : "Nobody else is free."}`;
      act = people.length
        ? <Act to="/actions/add-people" fields={{ date }}><button id={`add-${date}`} class={look}>Add {names(people)}</button></Act>
        : <a class={`button ${look}`} href="/team">See the team</a>;
      break;
    }
    case "order": {
      const { order, products } = need;
      icon = [ICONS.food, "yellow"];
      what = runOut(products);
      why = `${order.supplier.name} can deliver on ${weekday(plan.days[order.arrives]!.date)}${order.arrives > need.day ? ", which is too late" : ""}. ${euro(order.totalCents)}.`;
      act = <a class={`button ${look}`} href="/products">Check the order</a>;
      break;
    }
    case "late":
      icon = [ICONS.food, "yellow"];
      what = runOut([need.product]);
      why = need.product.coming.length ? "More is on the way, but it arrives too late. Call the supplier or change the menu." : "The order for it is set to zero.";
      act = <a class={`button ${look}`} href="/products">See products</a>;
      break;
    case "tell":
      icon = [ICONS.message, "blue"];
      what = `Tell ${names(need.changes.map((c) => c.person))} about the new shifts`;
      why = "The messages are written. Read them before you send.";
      act = <a class={`button ${look}`} href="/team">Read messages</a>;
  }
  return (
    <li class="card">
      <div class="row"><span class={`round ${icon[1]}`}><Icon path={icon[0]} /></span><span class={need.day < 2 ? "chip hot" : "chip"}>{need.day < 0 ? "Now" : nearDay(plan, need.day)}</span></div>
      <div class="grow"><h3>{what}</h3><p class="small">{why}</p></div>
      {act}
    </li>
  );
}

const runOut = (products: Plan["products"]) =>
  `${goods(products)} ${products.length > 1 || products[0]!.name.endsWith("s") ? "run out" : "runs out"}`;

// ---- The board ----

function Board({ plan, chosen }: { plan: Plan; chosen: number }) {
  const top = Math.max(80, ...plan.days.map((d) => d.guests));
  return (
    <section class="card" aria-labelledby="board-title">
      <div class="row head"><h2 id="board-title">Next 7 days</h2><span class="small">Pick a day and change its guests</span></div>
      <div class="board">
        <div class="labels" aria-hidden="true"><span>Guests</span><span>Team</span><span>Food</span></div>
        {plan.days.map(({ date, guests, open }, day) => {
          const needed = JOBS.reduce((sum, job) => sum + peopleNeeded(plan, job, day), 0);
          const short = teamGaps(plan, day).reduce((sum, gap) => sum + gap.missing, 0);
          const out = plan.products.filter((p) => runsOut(plan, p) === day);
          const before = plan.products.filter((p) => (runsOut(plan, p) ?? 99) < day);
          const food = out.length ? runOut(out) : before.length ? "Still missing" : "Enough";
          const says = open
            ? `${longDate(date)}: ${guests} guests, ${short ? `${short} people short` : "team complete"}, food: ${food}`
            : `${longDate(date)}: closed`;
          return (
            <a id={`day-${day}`} href={`/?day=${date}`} class="day" aria-label={says} aria-current={day === chosen ? "date" : undefined}>
              <span class="date">{weekday(date).slice(0, 3)}<b>{dayNumber(date)}</b></span>
              <span class="guests">{open ? <><b>{guests}</b><i style={`height:${Math.round((guests / top) * 98)}px`}></i></> : "Closed"}</span>
              <span class={short ? "team hot" : "team"}>
                {open && <><span class="dots">{Array.from({ length: needed }, (_, i) => <i class={i < needed - short ? "" : "empty"}></i>)}</span>{short ? `${short} short` : "Full"}</>}
              </span>
              <span class={out.length || before.length ? "food hot" : "food"}>
                {open && <><span class="many">{food}</span><span class="few">{out.length || before.length ? `${out.length || before.length} out` : "OK"}</span></>}
              </span>
            </a>
          );
        })}
      </div>
    </section>
  );
}

function ChosenDay({ plan, day }: { plan: Plan; day: number }) {
  const { date, guests, open } = plan.days[day]!;
  const gone = plan.products.filter((p) => (runsOut(plan, p) ?? 99) <= day);
  const parts = open
    ? [
        ...JOBS.map((job) => {
          const [people, needed] = [working(plan, job, day), peopleNeeded(plan, job, day)];
          return { name: job === "kitchen" ? "Kitchen" : "Floor", state: `${people.length} of ${needed}`, bad: people.length < needed, text: list(people.map((p) => p.name)) || "Nobody yet" };
        }),
        { name: "Food", state: gone.length ? `${gone.length} missing` : "Enough", bad: gone.length > 0, text: gone.length ? goods(gone) : "Everything is in stock" },
      ]
    : [];
  return (
    <section class="card chosen" aria-labelledby="chosen-title">
      <div><h2 id="chosen-title">{longDate(date)}</h2><p class="small">{open ? `Dinner, ${SERVICE.start} to ${SERVICE.end}` : "Closed"}</p></div>
      {open && (
        <div class="row"><b>Guests</b><Stepper id="guests" to="/actions/guests" fields={{ date }} value={guests} less="Fewer guests" more="More guests" /></div>
      )}
      {parts.map((p) => (
        <div class={p.bad ? "part bad" : "part"}><div class="row"><h3>{p.name}</h3><b>{p.state}</b></div><p>{p.text}</p></div>
      ))}
    </section>
  );
}
