/** The pages for Nina, and the buttons on them. There is no login: whoever opens the dashboard is Nina. */
import type { McpServer } from "@modelcontextprotocol/server";
import { and, desc, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import type { Env } from "./api.ts";
import { ask, MAX_QUESTION } from "./assistant/ask.ts";
import type { AiClient } from "./assistant/openrouter.ts";
import { demoToday } from "./dates.ts";
import type { Db } from "./db/index.ts";
import { activity, messages, orders, questions } from "./db/schema.ts";
import { manager, NOTES, type Note } from "./manager.ts";
import { AboutPage } from "./pages/about.tsx";
import { ActivityPage } from "./pages/activity.tsx";
import { Layout, type Shell } from "./pages/layout.tsx";
import { ProductsPage } from "./pages/products.tsx";
import { TeamPage } from "./pages/team.tsx";
import { TodayPage } from "./pages/today.tsx";
import { loadPlan, oneAtATime } from "./plan.ts";
import { closeExpired, waitingProposals, withWaiting } from "./proposals.ts";
import { runsOut, shiftChanges, teamGaps, thingsToDo } from "./rules.ts";

type Options = { db: Db; clock: () => Date; ai: AiClient | null; aiDailyLimit: number; createAskServer: () => McpServer };

export function dashboard({ db, clock, ai, aiDailyLimit, createAskServer }: Options) {
  const app = new Hono<Env>();
  app.use(secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], frameAncestors: ["'none'"], formAction: ["'self'"], baseUri: ["'none'"] },
  }));

  // ---- Pages ----

  const history = (session: string | undefined) =>
    session ? db.select().from(questions).where(eq(questions.session, session)).orderBy(desc(questions.id)).limit(3) : [];

  async function load(c: Context) {
    const now = clock();
    await oneAtATime(db, async (tx) => closeExpired(tx, now, await loadPlan(tx)));
    const [plan, waiting] = [await loadPlan(db), await waitingProposals(db)];
    // What still needs Nina, if she approves everything that waits.
    const later = withWaiting(plan, waiting);
    const needs = thingsToDo(later);
    const note = c.req.query("note");
    const shell: Shell = {
      now,
      today: plan.days[0]!.date,
      counts: {
        today: needs.length + waiting.length,
        products: later.products.filter((p) => runsOut(later, p) !== null).length,
        team: later.days.filter((_, d) => teamGaps(later, d).length > 0).length + shiftChanges(later).length,
      },
      note: note && note in NOTES ? NOTES[note as Note] : null,
      asking: c.req.query("ask") === "1",
      asked: await history(getCookie(c, "visit")),
      model: ai?.model ?? null,
      back: c.req.path + keep(c.req.query()),
    };
    return { plan, waiting, needs, shell };
  }
  const page = (c: Context, element: unknown) => c.html(`<!doctype html>${String(element)}`);

  app.get("/", async (c) => {
    const { plan, waiting, needs, shell } = await load(c);
    const busiest = plan.days.reduce((best, d, i) => (d.guests > plan.days[best]!.guests ? i : best), 0);
    const chosen = plan.days.findIndex((d) => d.date === c.req.query("day"));
    const page_ = await TodayPage({ plan, waiting, needs, day: chosen < 0 ? busiest : chosen, now: shell.now });
    return page(c, <Layout {...shell} section="today">{page_}</Layout>);
  });

  app.get("/products", async (c) => {
    const { plan, waiting, shell } = await load(c);
    const sent = await db.query.orders.findMany({ orderBy: orders.id });
    const page_ = await ProductsPage({ plan, waiting, sent, onlyToOrder: c.req.query("show") === "order" });
    return page(c, <Layout {...shell} section="products">{page_}</Layout>);
  });

  app.get("/team", async (c) => {
    const { plan, waiting, shell } = await load(c);
    const sent = await db.query.messages.findMany({ orderBy: messages.id });
    const page_ = await TeamPage({ plan, waiting, sent });
    return page(c, <Layout {...shell} section="team">{page_}</Layout>);
  });

  app.get("/activity", async (c) => {
    const { shell } = await load(c);
    const onlyAssistant = c.req.query("who") === "assistant";
    const entries = await db.select().from(activity)
      .where(onlyAssistant ? eq(activity.who, "Assistant") : undefined)
      .orderBy(desc(activity.at), desc(activity.id)).limit(100);
    return page(c, <Layout {...shell} section="activity"><ActivityPage entries={entries} onlyAssistant={onlyAssistant} /></Layout>);
  });

  app.get("/about", async (c) => {
    const { shell } = await load(c);
    return page(c, <Layout {...shell} section="about"><AboutPage model={shell.model} /></Layout>);
  });

  // ---- Buttons ----

  type Fields = Record<string, string>;
  const nina = () => manager(db, clock());
  const actions: Record<string, (f: Fields) => Promise<Note | void>> = {
    guests: (f) => nina().guests(f.date!, f.more === "1"),
    "add-people": (f) => nina().addPeople(f.date!),
    "fill-gaps": () => nina().fillGaps(),
    shift: (f) => nina().shift(f.person!, f.date!, f.works === "1"),
    amount: (f) => nina().orderAmount(f.product!, f.more === "1"),
    "send-order": (f) => nina().sendOrder(f.supplier!, f.seen!),
    "send-message": (f) => nina().sendShiftMessage(f.person!, f.text ?? "", f.seen!),
    approve: (f) => nina().approve(Number(f.id) || 0, f.seen!, f.text),
    refuse: (f) => nina().refuse(Number(f.id) || 0),
    "change-order": (f) => nina().changeOrder(Number(f.id) || 0),
    reset: () => nina().reset(demoToday(clock())),
  };

  app.post("/actions/:name", async (c) => {
    const action = Object.hasOwn(actions, c.req.param("name")) ? actions[c.req.param("name")] : undefined;
    if (!action) return c.notFound();
    const fields = await readForm(c);
    const note = await action(fields);
    return c.redirect(goBack(note === "moved" ? "/products" : fields.back, note ? { note } : {}), 303);
  });

  app.post("/ask", async (c) => {
    const fields = await readForm(c);
    const question = (fields.question ?? "").trim().slice(0, MAX_QUESTION);
    let session = getCookie(c, "visit");
    if (!session || !/^[\w-]{36}$/.test(session)) session = crypto.randomUUID();
    setCookie(c, "visit", session, { httpOnly: true, sameSite: "Lax", path: "/", maxAge: 86_400 });
    if (question) {
      const now = clock();
      const answer = await ask({
        db, now, ai, aiDailyLimit, question, server: createAskServer(), history: (await history(session)).reverse(),
      });
      await db.insert(questions).values({ session, question, at: now, ...answer });
    }
    return c.redirect(goBack(fields.back, { ask: "1" }), 303);
  });

  app.post("/ask/clear", async (c) => {
    const fields = await readForm(c);
    const session = getCookie(c, "visit");
    if (session) await db.delete(questions).where(and(eq(questions.session, session)));
    return c.redirect(goBack(fields.back, { ask: "1" }), 303);
  });

  return app;
}

async function readForm(c: Context): Promise<Record<string, string>> {
  const form = await c.req.parseBody();
  return Object.fromEntries(Object.entries(form).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** Keeps the day or the filter in the address, but not the notes. */
function keep(query: Record<string, string | undefined>, extra: Record<string, string> = {}) {
  const kept = new URLSearchParams();
  for (const key of ["day", "show", "who"]) if (query[key]) kept.set(key, query[key]);
  for (const [key, value] of Object.entries(extra)) kept.set(key, value);
  return kept.size ? `?${kept}` : "";
}

/** Only goes to our own pages. */
function goBack(back: string | undefined, extra: Record<string, string>) {
  const url = new URL(back?.startsWith("/") ? back : "/", "http://dashboard.local");
  const path = /^\/(products|team|activity|about)?$/.test(url.pathname) ? url.pathname : "/";
  return path + keep(Object.fromEntries(url.searchParams), extra);
}
