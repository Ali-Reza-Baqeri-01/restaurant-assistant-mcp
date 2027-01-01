/** Small helpers that turn numbers and dates into words. */
import type { Gap, Plan, Product, ShiftChange } from "./rules.ts";

export const SERVICE = { start: "18:00", end: "23:30" };

const part = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export const weekday = (date: string) => part(date, { weekday: "long" });
export const dayNumber = (date: string) => part(date, { day: "numeric" });
/** "Saturday 16 January" */
export const longDate = (date: string) => `${weekday(date)} ${part(date, { day: "numeric", month: "long" })}`;

export const nearDay = (plan: Plan, day: number) =>
  day === 0 ? "Today" : day === 1 ? "Tomorrow" : weekday(plan.days[day]!.date);

export const euro = (cents: number) => `€${(cents / 100).toFixed(2)}`;
export const amount = (thousandths: number) => String(thousandths / 1000);

export function list(words: string[]) {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

export const names = (people: { name: string }[]) => list(people.map((p) => p.name));

/** "Tomato sauce and salad" */
export const goods = (products: Product[]) =>
  list(products.map((p, i) => (i === 0 ? p.name : p.name.toLowerCase())));

/** "1 more in the kitchen and 1 more on the floor" */
export const missingPeople = (gaps: Gap[]) =>
  list(gaps.map((g) => `${g.missing} more ${g.job === "kitchen" ? "in the kitchen" : "on the floor"}`));

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The message that tells a person about new or removed shifts. */
export function shiftMessage(plan: Plan, { person, added, removed }: ShiftChange) {
  const days = (numbers: number[]) => list(numbers.map((d) => longDate(plan.days[d]!.date)));
  return [
    `Hi ${person.name},`,
    ...(added.length ? [`you are on the team on ${days(added)}, from ${SERVICE.start} to ${SERVICE.end}.`] : []),
    ...(removed.length ? [`you don't need to come on ${days(removed)}.`] : []),
    "Please tell me if this doesn't work for you.",
    "Nina",
  ].join("\n");
}
