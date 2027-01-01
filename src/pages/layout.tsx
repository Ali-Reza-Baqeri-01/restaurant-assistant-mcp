import type { PropsWithChildren } from "hono/jsx";
import { raw } from "hono/html";
import { localHour } from "../dates.ts";
import type { questions } from "../db/schema.ts";
import { longDate } from "../words.ts";
import { AskPanel } from "./ask.tsx";
import { BACK, ICONS, Icon } from "./ui.tsx";

export type Section = "today" | "products" | "team" | "activity" | "about";
export type Shell = {
  now: Date;
  today: string;
  counts: { today: number; products: number; team: number };
  note: string | null;
  asking: boolean;
  asked: (typeof questions.$inferSelect)[];
  /** The AI model, or null for sample answers. */
  model: string | null;
  back: string;
};

const TABS: { section: Section; href: string; name: string }[] = [
  { section: "today", href: "/", name: "Today" },
  { section: "products", href: "/products", name: "Products" },
  { section: "team", href: "/team", name: "Team" },
  { section: "activity", href: "/activity", name: "Activity" },
];

export function Layout({ section, children, ...shell }: PropsWithChildren<Shell & { section: Section }>) {
  const hour = localHour(shell.now);
  const hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const [title, subtitle] = {
    today: [`${hello}, Nina`, longDate(shell.today)],
    products: ["Products", "What you have, and what to order"],
    team: ["Team", "Who works this week"],
    activity: ["Activity", "What you and the assistant did"],
    about: ["About this app", "What it does, and what it does not do"],
  }[section];

  const html = (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width" />
        <title>{`${title} · Osteria Nina`}</title>
        <link rel="icon" href="/static/icon.svg" />
        <link rel="stylesheet" href="/static/style.css" />
        <script src="/static/app.js" type="module"></script>
      </head>
      <body>
        <header class="wide bar">
          <a href="/" class="logo"><span><Icon path={ICONS.logo} size={24} /></span>Osteria Nina</a>
          <nav id="nav" aria-label="Pages">
            {TABS.map((t) => {
              const count = t.section in shell.counts ? shell.counts[t.section as keyof Shell["counts"]] : 0;
              return (
                <a id={`tab-${t.section}`} href={t.href} aria-current={t.section === section ? "page" : undefined}>
                  {t.name}{count > 0 && <b aria-label={`${count} open`}>{count}</b>}
                </a>
              );
            })}
          </nav>
          <AskPanel asked={shell.asked} model={shell.model} open={shell.asking} />
        </header>
        <main id="main" class="wide" tabindex={-1}>
          <h1>{title}</h1>
          <p class="subtitle">{subtitle}</p>
          {shell.note && <p class="note" role="status">{shell.note}</p>}
          {children}
          <p class="foot">Demo with a made-up restaurant. Nothing is really sent. <a href="/about">About this app</a></p>
        </main>
      </body>
    </html>
  );
  // Every form returns to the page it is on.
  return raw(String(html).replaceAll(BACK, shell.back.replaceAll("&", "&amp;").replaceAll('"', "&quot;")));
}
