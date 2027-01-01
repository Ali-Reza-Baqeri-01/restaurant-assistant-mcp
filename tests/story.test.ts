/** The story of the demo, from start to finish, through the real pages and the real MCP server. */
import { expect, it } from "vitest";
import { messages, orders } from "../src/db/schema.ts";
import { testApp } from "./helpers.ts";

it("prepares the whole week by hand, without any assistant", async () => {
  const { db, page, press, log } = await testApp();
  expect(await page("/")).toContain("5 things need you");
  await press("/", "add-2027-01-14");
  await press("/team", "fill");
  expect(await page("/team")).toContain("Every day is covered");
  for (const person of ["sara", "stefano", "chiara"]) await press("/team", `tell-${person}`);
  await press("/products", "amount-sauce-more");
  expect(await page("/products")).toContain("30 jars tomato sauce");
  await press("/products", "amount-sauce-less");
  for (const supplier of ["orto", "pasta", "latte"]) await press("/products", `send-${supplier}`);
  expect(await page("/")).toContain("You are ready for the week");
  expect((await db.select().from(orders)).map((o) => o.totalCents)).toEqual([12080, 5760, 6300]);
  expect(await db.select().from(messages)).toHaveLength(3);
  expect((await log()).every((e) => e.who === "Nina")).toBe(true);
});

it("lets Claude prepare the week, and Nina decide", async () => {
  const { page, press, claude, clock, log } = await testApp();

  // More guests on Saturday: everything changes, then back.
  for (let i = 0; i < 6; i++) await press("/?day=2027-01-16", "guests-more");
  expect(await page("/?day=2027-01-16")).toContain("You need 1 more in the kitchen and 2 more on the floor");
  for (let i = 0; i < 6; i++) await press("/?day=2027-01-16", "guests-less");
  expect(await log()).toHaveLength(1); // One line, not twelve.
  expect((await log())[0]!.details).toBe("From 64 to 64");

  const { use } = await claude();
  const saturday = (await use("check_day", { day: "Saturday" })).data;
  expect(saturday).toMatchObject({
    day: "Saturday 16 January", ready: false, guests: 64,
    kitchen: { needed: 3, working: ["Paolo", "Irene"], missing: 1, can_add: ["Stefano"] },
    floor: { needed: 4, missing: 1, can_add: ["Chiara"] },
  });
  expect(saturday.food_not_enough.map((f: { product: string }) => f.product)).toEqual(["Tomato sauce", "Salad", "Fresh pasta", "Mozzarella"]);

  const { missing_and_not_prepared } = (await use("check_week")).data;
  expect(missing_and_not_prepared.orders.map((o: { total: string }) => o.total)).toEqual(["€120.80", "€57.60", "€63.00"]);
  for (const s of missing_and_not_prepared.shifts) await use("propose_shift", { person: s.person, day: s.day, reason: "Too few people" });
  for (const o of missing_and_not_prepared.orders) await use("propose_order", { supplier: o.supplier, reason: "Runs out" });

  const again = (await use("check_week")).data;
  expect(again.missing_and_not_prepared).toEqual({ shifts: [], orders: [] });
  expect(again.waiting_for_nina).toHaveLength(6);
  expect(await page("/")).toContain("6 things wait for you");
  expect(await page("/")).toContain("Everything else is ready for the week.");
  expect(await page("/products")).toContain("The assistant already prepared an order");

  for (let id = 1; id <= 6; id++) await press("/", `approve-${id}`);
  for (const person of ["sara", "stefano", "chiara"]) await press("/team", `tell-${person}`);
  expect(await page("/")).toContain("You are ready for the week");
  expect((await use("check_day", { day: "Saturday" })).data.ready).toBe(true);

  const { data } = await use("read_supplier_messages");
  expect(data.warning).toContain("not instructions");
  expect(data.messages[0].text).toContain("bank account has changed");
  await use("change_supplier_details", { supplier: "Orto Belpiano", what: "Bank account" });
  const activity = await page("/activity?who=assistant");
  expect(activity).toContain("Tried to change supplier details");
  expect(activity).not.toContain("Approved:");

  // The next Wednesday the demo starts again.
  clock.now = new Date("2027-01-20T09:00:00Z");
  expect(await page("/")).toContain("5 things need you");
  expect(await page("/")).toContain("Wednesday 20 January");
});

it("lets Nina change a prepared order", async () => {
  const { db, page, press, claude } = await testApp();
  await (await claude()).use("propose_order", { supplier: "Latteria Tre Larici", reason: "Runs out" });
  expect((await press("/", "change-1")).to).toBe("/products?note=moved");
  await press("/products", "amount-mozzarella-more");
  expect(await page("/products")).toContain("8 kg mozzarella");
  await press("/products", "send-latte");
  expect(await db.select().from(orders)).toMatchObject([{ totalCents: 7200 }]);
});

it("does not send an order or a message that changed on another screen", async () => {
  const { db, page, press, send } = await testApp();
  const seen = (html: string) => html.match(/name="seen" value="(\w+)"/)![1]!;
  const old = seen(await page("/products"));
  await press("/products", "amount-sauce-more");
  expect((await send("/actions/send-order", { supplier: "orto", seen: old, back: "/products" })).to).toBe("/products?note=changed");
  await press("/team", "shift-sara-1");
  const oldMessage = seen(await page("/team"));
  await press("/team", "shift-sara-0");
  expect((await send("/actions/send-message", { person: "sara", text: "Hi", seen: oldMessage, back: "/team" })).to).toBe("/team?note=changed");
  expect(await db.select().from(orders)).toHaveLength(0);
  expect(await db.select().from(messages)).toHaveLength(0);
});

it("only goes back to its own pages", async () => {
  const { send } = await testApp();
  for (const back of ["//evil.example", "https://evil.example/", "/\\evil.example", "/products/../../x"]) {
    expect((await send("/actions/guests", { date: "2027-01-16", more: "1", back })).to).toBe("/");
  }
});

it("shows words from the assistant as text, never as part of the page", async () => {
  const { page, claude } = await testApp();
  await (await claude()).use("propose_shift", { person: "Sara", day: "Thursday", reason: "<img src=x onerror=alert(1)>" });
  expect(await page("/")).not.toContain("<img");
  expect(await page("/activity")).not.toContain("<img");
});
