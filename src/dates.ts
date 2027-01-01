/** Dates are plain "2027-01-13" text, so time zones cannot move them. */
export const TIMEZONE = "Europe/Rome";

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The date in the restaurant's city. */
export const localDate = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(now);

export const localHour = (now: Date) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "numeric", hourCycle: "h23" }).format(now));

/**
 * "Today" in the demo is the last Wednesday, because the story starts on a Wednesday.
 * So the demo starts again by itself every week.
 */
export function demoToday(now: Date) {
  const date = localDate(now);
  const sinceWednesday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 4) % 7;
  return addDays(date, -sinceWednesday);
}
