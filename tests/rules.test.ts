import { beforeAll, describe, expect, it } from "vitest";
import { demoToday } from "../src/dates.ts";
import { loadPlan } from "../src/plan.ts";
import {
  addShift, amountToOrder, arrivesTooLate, freePeople, ordersToSend, peopleNeeded, runsOut, shiftChanges, shiftsToAdd,
  suggestedAmount, teamGaps, thingsToDo, whyNotFree, type Plan,
} from "../src/rules.ts";
import { shiftMessage } from "../src/words.ts";
import { testDb } from "./helpers.ts";

const [WED, THU, FRI, SAT, , MON] = [0, 1, 2, 3, 4, 5];
let plan: Plan;
beforeAll(async () => { plan = await loadPlan(await testDb()); });

const product = (id: string, p = plan) => p.products.find((x) => x.id === id)!;
const person = (id: string, p = plan) => p.people.find((x) => x.id === id)!;
const withGuests = (day: number, guests: number): Plan => ({ ...plan, days: plan.days.map((d, i) => (i === day ? { ...d, guests } : d)) });
const withProduct = (id: string, change: object): Plan => ({ ...plan, products: plan.products.map((p) => (p.id === id ? { ...p, ...change } : p)) });
const names = (people: { name: string }[]) => people.map((p) => p.name);

describe("team", () => {
  it("needs one person in the kitchen for 30 guests and one on the floor for 20", () => {
    expect([30, 31].map((g) => peopleNeeded(withGuests(WED, g), "kitchen", WED))).toEqual([1, 2]);
    expect([40, 41].map((g) => peopleNeeded(withGuests(WED, g), "floor", WED))).toEqual([2, 3]);
  });

  it("needs nobody on a closed day", () => {
    expect(teamGaps(plan, MON)).toEqual([]);
    expect(freePeople(plan, "floor", MON)).toEqual([]);
    expect(whyNotFree(plan, person("sara"), MON)).toBe("closed");
  });

  it("finds the missing people of the demo week", () => {
    const gaps = plan.days.map((_, d) => teamGaps(plan, d).map((g) => [g.job, g.missing, names(g.canAdd)]));
    expect(gaps).toEqual([[], [["floor", 1, ["Sara"]]], [], [["kitchen", 1, ["Stefano"]], ["floor", 1, ["Chiara"]]], [], [], []]);
  });

  it("does not add someone who has enough days, and copes when nobody is free", () => {
    let full = plan;
    for (const day of [THU, WED]) full = addShift(full, "sara", day);
    full = { ...full, people: full.people.map((p) => (p.id === "sara" ? { ...p, maxDays: 4, available: [0, 1, 2, 3, 4] } : p)) };
    expect(whyNotFree(full, person("sara", full), 4)).toBe("max_days");
    const busy = withGuests(THU, 100);
    expect(teamGaps(busy, THU).map((g) => [g.missing, names(g.canAdd)])).toEqual([[2, []], [4, ["Sara"]]]);
  });

  it("puts people with the fewest days first, then keeps the order of the list", () => {
    expect(names(freePeople(plan, "floor", SAT))).toEqual(["Chiara"]);
    const nobody = { ...plan, people: plan.people.map((p) => ({ ...p, works: p.id === "davide" ? [6] : [] })) };
    expect(names(freePeople(nobody, "floor", FRI))).toEqual(["Sara", "Luca", "Chiara", "Davide"]);
  });

  it("fills the whole week, and writes one message for each person", () => {
    const shifts = shiftsToAdd(plan);
    expect(shifts.map((s) => [s.person.name, s.day])).toEqual([["Sara", THU], ["Stefano", SAT], ["Chiara", SAT]]);
    const filled = shifts.reduce((p, s) => addShift(p, s.person.id, s.day), plan);
    expect(shiftsToAdd(filled)).toEqual([]);
    const changes = shiftChanges(filled);
    expect(names(changes.map((c) => c.person))).toEqual(["Stefano", "Sara", "Chiara"]);
    expect(shiftMessage(filled, changes[1]!)).toBe(
      "Hi Sara,\nyou are on the team on Thursday 14 January, from 18:00 to 23:30.\nPlease tell me if this doesn't work for you.\nNina",
    );
  });
});

describe("food", () => {
  it("finds the day each product runs out", () => {
    const out = Object.fromEntries(plan.products.map((p) => [p.id, runsOut(plan, p)]).filter(([, day]) => day !== null));
    expect(out).toEqual({ sauce: FRI, salad: FRI, pasta: SAT, mozzarella: SAT });
  });

  it("suggests full packs", () => {
    expect(["sauce", "salad", "pasta", "mozzarella"].map((id) => suggestedAmount(plan, product(id)))).toEqual([24, 8, 12, 7]);
  });

  it("makes one order for each supplier", () => {
    expect(ordersToSend(plan).map((o) => [o.supplier.id, o.totalCents])).toEqual([["orto", 12080], ["pasta", 5760], ["latte", 6300]]);
  });

  it("does not create a false 'runs out' with fractions", () => {
    // 251 guests x 0.12 jars = exactly 30.12 jars
    expect(runsOut(plan, { ...product("sauce"), stock: 30_120 })).toBeNull();
    expect(runsOut(plan, { ...product("sauce"), stock: 30_119 })).toBe(6);
  });

  it("counts what is coming, and shows a delivery that comes too late", () => {
    const coming = withProduct("sauce", { coming: [{ amount: 24, day: THU }] });
    expect(runsOut(coming, product("sauce", coming))).toBeNull();
    const late = withProduct("pasta", { stock: 1000, coming: [{ amount: 40, day: FRI }] });
    expect(runsOut(late, product("pasta", late))).toBe(WED);
    expect(arrivesTooLate(late, product("pasta", late))).toBe(true);
    expect(amountToOrder(late, product("pasta", late))).toBe(0);
    expect(thingsToDo(late).some((n) => n.kind === "late" && n.product.id === "pasta")).toBe(true);
  });

  it("uses the amount chosen by hand", () => {
    const chosen = withProduct("sauce", { orderAmount: 30 });
    expect(amountToOrder(chosen, product("sauce", chosen))).toBe(30);
  });
});

describe("the week", () => {
  it("has five things to do at the start, the most urgent first", () => {
    expect(thingsToDo(plan).map((n) => [n.kind, n.day])).toEqual([["team", THU], ["order", FRI], ["team", SAT], ["order", SAT], ["order", SAT]]);
  });

  it("changes everything when more guests come", () => {
    const busy = withGuests(SAT, 88);
    expect(teamGaps(busy, SAT).map((g) => [g.job, g.missing])).toEqual([["kitchen", 1], ["floor", 2]]);
    expect(suggestedAmount(busy, product("pasta", busy))).toBe(16);
  });

  it("starts the demo on the last Wednesday, in the restaurant's time zone", () => {
    expect(demoToday(new Date("2027-01-13T09:00:00Z"))).toBe("2027-01-13");
    expect(demoToday(new Date("2027-01-19T12:00:00Z"))).toBe("2027-01-13");
    expect(demoToday(new Date("2027-01-19T23:30:00Z"))).toBe("2027-01-20");
  });
});
