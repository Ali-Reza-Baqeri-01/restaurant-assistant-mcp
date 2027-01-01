import { sql } from "drizzle-orm";
import {
  boolean, date, index, integer, jsonb, pgTable, primaryKey, real, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";
import type { Job } from "../rules.ts";

const at = (name: string) => timestamp(name, { withTimezone: true });

export const days = pgTable("days", {
  date: date().primaryKey(),
  guests: integer().notNull(),
  open: boolean().notNull(),
});

export const people = pgTable("people", {
  id: text().primaryKey(),
  position: integer().notNull(),
  name: text().notNull(),
  job: text().$type<Job>().notNull(),
  maxDays: integer("max_days").notNull(),
  /** Private: the assistant never gets it. */
  phone: text().notNull(),
});

/** One row for each day a person can work, or works. */
export const roster = pgTable(
  "roster",
  {
    personId: text("person_id").notNull().references(() => people.id),
    date: date().notNull().references(() => days.date),
    available: boolean().notNull().default(false),
    works: boolean().notNull().default(false),
    told: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.personId, t.date] })],
);

export const suppliers = pgTable("suppliers", {
  id: text().primaryKey(),
  position: integer().notNull(),
  name: text().notNull(),
  deliveryDays: integer("delivery_days").notNull(),
  /** Private: the assistant never gets it. */
  bankAccount: text("bank_account").notNull(),
});

export const products = pgTable("products", {
  id: text().primaryKey(),
  position: integer().notNull(),
  name: text().notNull(),
  unit: text().notNull(),
  /** Whole thousandths: 11 jars = 11000. */
  stock: integer().notNull(),
  usePerGuest: integer("use_per_guest").notNull(),
  packSize: integer("pack_size").notNull(),
  priceCents: integer("price_cents").notNull(),
  supplierId: text("supplier_id").notNull().references(() => suppliers.id),
  orderAmount: integer("order_amount"),
});

export const orders = pgTable("orders", {
  id: serial().primaryKey(),
  supplierId: text("supplier_id").notNull().references(() => suppliers.id),
  arrives: date().notNull(),
  totalCents: integer("total_cents").notNull(),
  sentAt: at("sent_at").notNull(),
});

export const orderLines = pgTable("order_lines", {
  id: serial().primaryKey(),
  orderId: integer("order_id").notNull().references(() => orders.id),
  productId: text("product_id").notNull().references(() => products.id),
  amount: integer().notNull(),
  priceCents: integer("price_cents").notNull(),
});

/** Messages that were sent to the team. */
export const messages = pgTable("messages", {
  id: serial().primaryKey(),
  personId: text("person_id").notNull().references(() => people.id),
  text: text().notNull(),
  sentAt: at("sent_at").notNull(),
});

export const supplierMessages = pgTable("supplier_messages", {
  id: serial().primaryKey(),
  supplierId: text("supplier_id").notNull().references(() => suppliers.id),
  date: date().notNull(),
  text: text().notNull(),
});

export type ProposalContent =
  | { kind: "order"; supplierId: string; lines: { productId: string; amount: number }[] }
  | { kind: "shift"; personId: string; date: string }
  | { kind: "message"; personId: string; text: string };

export type ProposalStatus = "waiting" | "done" | "changed" | "refused" | "expired";

export const proposals = pgTable(
  "proposals",
  {
    id: serial().primaryKey(),
    content: jsonb().$type<ProposalContent>().notNull(),
    reason: text().notNull(),
    status: text().$type<ProposalStatus>().notNull().default("waiting"),
    /** What the proposal is about. Only one can wait for the same thing. */
    key: text().notNull(),
    createdAt: at("created_at").notNull(),
    decidedAt: at("decided_at"),
  },
  (t) => [uniqueIndex("one_waiting_proposal").on(t.key).where(sql`${t.status} = 'waiting'`)],
);

export type Through = "dashboard" | "ask" | "mcp";
export type Result = "done" | "waiting" | "refused";

export const activity = pgTable("activity", {
  id: serial().primaryKey(),
  at: at("at").notNull(),
  who: text().$type<"Nina" | "Assistant" | "App">().notNull(),
  through: text().$type<Through>().notNull(),
  action: text().notNull(),
  details: text().notNull().default(""),
  result: text().$type<Result>().notNull(),
  /** Lets small steps of the same change stay on one line. */
  key: text(),
});

export type Step = { tool: string; label: string; refused?: boolean };
export type Prepared = { id: number; title: string };

export const questions = pgTable(
  "questions",
  {
    id: serial().primaryKey(),
    session: text().notNull(),
    question: text().notNull(),
    answer: text().notNull(),
    steps: jsonb().$type<Step[]>().notNull(),
    prepared: jsonb().$type<Prepared[]>().notNull(),
    source: text().$type<"ai" | "sample" | "stopped">().notNull(),
    at: at("at").notNull(),
  },
  (t) => [index("questions_session").on(t.session)],
);

/** Every paid AI call: for the daily limit, and to reuse the same answer for free. */
export const aiCalls = pgTable(
  "ai_calls",
  {
    id: serial().primaryKey(),
    at: at("at").notNull(),
    model: text().notNull(),
    requestHash: text("request_hash").notNull(),
    answer: jsonb().notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    dollars: real().notNull(),
  },
  (t) => [index("ai_calls_hash").on(t.requestHash)],
);
