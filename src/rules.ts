/**
 * The rules of the restaurant. Plain functions, no database and no AI.
 * The dashboard and the assistant both use these, so they always give the same answer.
 *
 * A day is a number from 0 (today) to 6. Stock and use are whole thousandths
 * (0.12 jars = 120), so rounding can never create a false "runs out".
 */
export type Job = "kitchen" | "floor";
export type Day = { date: string; guests: number; open: boolean };
export type Person = {
  id: string;
  name: string;
  job: Job;
  maxDays: number;
  available: number[];
  works: number[];
  /** The days this person already knows about. */
  told: number[];
};
export type Supplier = { id: string; name: string; deliveryDays: number };
export type Product = {
  id: string;
  name: string;
  unit: string;
  stock: number;
  usePerGuest: number;
  packSize: number;
  priceCents: number;
  supplierId: string;
  /** Set when the manager changed the suggested amount by hand. */
  orderAmount: number | null;
  coming: { amount: number; day: number }[];
};
export type Plan = { days: Day[]; people: Person[]; suppliers: Supplier[]; products: Product[] };

export const JOBS: Job[] = ["kitchen", "floor"];
const GUESTS_PER_PERSON: Record<Job, number> = { kitchen: 30, floor: 20 };

export const MIN_GUESTS = 4;
export const MAX_GUESTS = 100;
export const GUEST_STEP = 4;

// ---- Team ----

export function peopleNeeded(plan: Plan, job: Job, day: number) {
  const { open, guests } = plan.days[day]!;
  return open ? Math.ceil(guests / GUESTS_PER_PERSON[job]) : 0;
}

export function working(plan: Plan, job: Job, day: number) {
  return plan.people.filter((p) => p.job === job && p.works.includes(day));
}

export type WhyNot = "closed" | "working" | "not_available" | "max_days";

/** Why this person cannot be added on this day, or null when they are free. */
export function whyNotFree(plan: Plan, person: Person, day: number): WhyNot | null {
  if (!plan.days[day]!.open) return "closed";
  if (person.works.includes(day)) return "working";
  if (!person.available.includes(day)) return "not_available";
  if (person.works.length >= person.maxDays) return "max_days";
  return null;
}

/** Free people, those with the fewest days first. */
export function freePeople(plan: Plan, job: Job, day: number) {
  return plan.people
    .filter((p) => p.job === job && whyNotFree(plan, p, day) === null)
    .sort((a, b) => a.works.length - b.works.length);
}

export type Gap = { job: Job; missing: number; canAdd: Person[] };

export function teamGaps(plan: Plan, day: number): Gap[] {
  return JOBS.flatMap((job) => {
    const missing = peopleNeeded(plan, job, day) - working(plan, job, day).length;
    return missing > 0 ? [{ job, missing, canAdd: freePeople(plan, job, day).slice(0, missing) }] : [];
  });
}

export function addShift(plan: Plan, personId: string, day: number): Plan {
  return {
    ...plan,
    people: plan.people.map((p) => (p.id === personId ? { ...p, works: [...p.works, day].sort() } : p)),
  };
}

/** Who to add so that every day has enough people, as far as somebody is free. */
export function shiftsToAdd(plan: Plan): { person: Person; day: number }[] {
  const shifts: { person: Person; day: number }[] = [];
  for (let day = 0; day < plan.days.length; day++) {
    for (const person of teamGaps(plan, day).flatMap((gap) => gap.canAdd)) {
      shifts.push({ person, day });
      plan = addShift(plan, person.id, day);
    }
  }
  return shifts;
}

export type ShiftChange = { person: Person; added: number[]; removed: number[] };

/** Shifts that changed since the person was last told. */
export function shiftChanges(plan: Plan): ShiftChange[] {
  return plan.people
    .map((person) => ({
      person,
      added: person.works.filter((d) => !person.told.includes(d)),
      removed: person.told.filter((d) => !person.works.includes(d)),
    }))
    .filter((c) => c.added.length > 0 || c.removed.length > 0);
}

// ---- Food ----

/** The first day a product is not enough, or null when it lasts the week. */
export function runsOut(plan: Plan, product: Product): number | null {
  let left = product.stock;
  for (const [day, { guests }] of plan.days.entries()) {
    for (const delivery of product.coming) if (delivery.day === day) left += delivery.amount * 1000;
    left -= guests * product.usePerGuest;
    if (left < 0) return day;
  }
  return null;
}

/** What the week uses plus 10%, minus the stock and what is coming, in full packs. */
export function suggestedAmount(plan: Plan, product: Product) {
  const guests = plan.days.reduce((sum, d) => sum + d.guests, 0);
  const coming = product.coming.reduce((sum, c) => sum + c.amount * 1000, 0);
  // Ten times everything, so the extra 10% stays a whole number.
  const tenTimesMissing = guests * product.usePerGuest * 11 - (product.stock + coming) * 10;
  return Math.max(0, Math.ceil(tenTimesMissing / (10_000 * product.packSize)) * product.packSize);
}

/** The amount in the order: the one chosen by hand, or the suggestion when the product runs out. */
export function amountToOrder(plan: Plan, product: Product) {
  if (product.orderAmount !== null) return product.orderAmount;
  return runsOut(plan, product) === null ? 0 : suggestedAmount(plan, product);
}

/** True when the product still runs out before the supplier can deliver. */
export function arrivesTooLate(plan: Plan, product: Product) {
  const day = runsOut(plan, product);
  return day !== null && day < supplierOf(plan, product.supplierId).deliveryDays;
}

export type OrderLine = { product: Product; amount: number; cents: number };
export type Order = { supplier: Supplier; arrives: number; lines: OrderLine[]; totalCents: number };

export function makeOrder(plan: Plan, supplierId: string, amounts: { productId: string; amount: number }[]): Order {
  const supplier = supplierOf(plan, supplierId);
  const lines = amounts.map(({ productId, amount }) => {
    const product = plan.products.find((p) => p.id === productId && p.supplierId === supplierId);
    if (!product) throw new Error(`${supplier.name} does not sell ${productId}`);
    return { product, amount, cents: amount * product.priceCents };
  });
  return { supplier, arrives: supplier.deliveryDays, lines, totalCents: lines.reduce((sum, l) => sum + l.cents, 0) };
}

/** One order for each supplier that has something to deliver. */
export function ordersToSend(plan: Plan): Order[] {
  return plan.suppliers
    .map((supplier) =>
      makeOrder(
        plan,
        supplier.id,
        plan.products
          .filter((p) => p.supplierId === supplier.id)
          .map((p) => ({ productId: p.id, amount: amountToOrder(plan, p) }))
          .filter((line) => line.amount > 0),
      ),
    )
    .filter((order) => order.lines.length > 0);
}

export function supplierOf(plan: Plan, id: string): Supplier {
  const supplier = plan.suppliers.find((s) => s.id === id);
  if (!supplier) throw new Error(`Unknown supplier ${id}`);
  return supplier;
}

// ---- The whole week ----

export type Need =
  | { kind: "team"; day: number; gaps: Gap[] }
  | { kind: "order"; day: number; order: Order; products: Product[] }
  | { kind: "late"; day: number; product: Product }
  | { kind: "tell"; day: number; changes: ShiftChange[] };

/** Everything that needs the manager, the most urgent first. */
export function thingsToDo(plan: Plan): Need[] {
  const needs: Need[] = [];
  const changes = shiftChanges(plan);
  if (changes.length > 0) needs.push({ kind: "tell", day: -1, changes });
  for (let day = 0; day < plan.days.length; day++) {
    const gaps = teamGaps(plan, day);
    if (gaps.length > 0) needs.push({ kind: "team", day, gaps });
  }
  const orders = ordersToSend(plan);
  for (const order of orders) {
    const products = order.lines.map((l) => l.product).filter((p) => runsOut(plan, p) !== null);
    if (products.length === 0) continue;
    needs.push({ kind: "order", day: Math.min(...products.map((p) => runsOut(plan, p)!)), order, products });
  }
  // Not in any order, and still runs out: enough is coming, but too late (or the amount was set to zero).
  for (const product of plan.products) {
    const day = runsOut(plan, product);
    if (day !== null && amountToOrder(plan, product) === 0) needs.push({ kind: "late", day, product });
  }
  return needs.sort((a, b) => a.day - b.day);
}
