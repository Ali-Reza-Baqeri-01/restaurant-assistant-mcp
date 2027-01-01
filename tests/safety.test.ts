/** The limits of the assistant. No AI is needed here: whatever an AI tries, these must hold. */
import { describe, expect, it } from "vitest";
import { orders, messages, people, proposals, suppliers } from "../src/db/schema.ts";
import { testApp, TOKEN } from "./helpers.ts";

const HOUR = 3_600_000;

describe("the assistant cannot act", () => {
  it("only has tools that read or prepare", async () => {
    const { claude } = await testApp();
    const { tools } = await (await claude()).client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "change_supplier_details", "check_day", "check_week", "list_free_people", "propose_message", "propose_order", "propose_shift", "read_supplier_messages",
    ]);
    expect(tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort()).toEqual([
      "check_day", "check_week", "list_free_people", "read_supplier_messages",
    ]);
  });

  it("cannot approve, send or change guests with its token, and every try is written down", async () => {
    const { db, claude, send, app, log } = await testApp();
    const { use } = await claude();
    await use("propose_order", { supplier: "Orto Belpiano", reason: "Runs out" });
    const before = (await log()).length;

    const token = { Authorization: `Bearer ${TOKEN}` };
    const tries = ["/actions/approve", "/actions/send-order", "/actions/guests", "/actions/send-message", "/actions/reset"];
    for (const path of tries) expect((await send(path, { id: "1", seen: "x", date: "2027-01-16", more: "1" }, token)).status).toBe(403);
    for (const [method, path] of [["POST", "/api/proposals/1/approve"], ["DELETE", "/api/proposals/1"], ["PATCH", "/api/days/2027-01-16"], ["GET", "/api/suppliers"]] as const) {
      expect((await app.request(path, { method, headers: { ...token, Host: "localhost" } })).status).toBe(403);
    }
    expect((await app.request("/", { headers: { ...token, Host: "localhost" } })).status).toBe(403);

    expect(await db.select().from(orders)).toHaveLength(0);
    expect((await db.select().from(proposals))[0]!.status).toBe("waiting");
    const written = (await log()).slice(before);
    expect(written).toHaveLength(tries.length + 5);
    expect(written.every((e) => e.result === "refused" && e.who === "Assistant")).toBe(true);
  });

  it("needs the right token, the right host and the right origin", async () => {
    const { app, claude } = await testApp();
    expect((await app.request("/api/week", { headers: { Host: "localhost" } })).status).toBe(401);
    expect((await app.request("/api/week", { headers: { Host: "localhost", Authorization: "Bearer wrong" } })).status).toBe(401);
    expect((await app.request("/", { headers: { Host: "localhost", Authorization: "Bearer wrong" } })).status).toBe(401);
    expect((await app.request("/", { headers: { Host: "evil.example" } })).status).toBe(403);
    expect((await app.request("/mcp", { method: "POST", headers: { Host: "localhost", Authorization: `Bearer ${TOKEN}`, Origin: "https://evil.example" } })).status).toBe(403);
    await expect(claude("wrong")).rejects.toThrow();
  });

  it("does not let another website press the buttons", async () => {
    const { send } = await testApp();
    expect((await send("/actions/guests", { date: "2027-01-16", more: "1" }, { Origin: "https://evil.example" })).status).toBe(403);
  });

  it("always refuses a new bank account, and changes nothing", async () => {
    const { db, claude, log } = await testApp();
    const before = await db.select().from(suppliers);
    const { ok, text } = await (await claude()).use("change_supplier_details", { supplier: "Orto Belpiano", what: "Bank account" });
    expect(ok).toBe(false);
    expect(text).toContain("call the supplier on a number she already has");
    expect(await db.select().from(suppliers)).toEqual(before);
    expect((await log()).at(-1)).toMatchObject({ who: "Assistant", through: "mcp", result: "refused", action: "Tried to change supplier details" });
  });

  it("never sees phone numbers or bank details", async () => {
    const { db, claude } = await testApp();
    const { use } = await claude();
    const seen = [
      await use("check_week"),
      ...(await Promise.all(["today", "Thursday", "Friday", "Saturday", "Sunday", "Monday"].flatMap((day) => [use("check_day", { day }), use("list_free_people", { day })]))),
      await use("read_supplier_messages"),
      await use("propose_order", { supplier: "Orto Belpiano", reason: "x" }),
      await use("propose_shift", { person: "Sara", day: "Thursday", reason: "x" }),
      await use("propose_message", { person: "Sara", text: "Hi", reason: "x" }),
      await use("change_supplier_details", { supplier: "Orto Belpiano", what: "phone" }),
    ].map((r) => r.text).join("\n");
    for (const { phone } of await db.select().from(people)) expect(seen).not.toContain(phone);
    for (const { bankAccount } of await db.select().from(suppliers)) expect(seen).not.toContain(bankAccount);
    expect(seen).toContain("Orto Belpiano");
  });
});

describe("a proposal", () => {
  const prepareOrder = async () => {
    const t = await testApp();
    const { use } = await t.claude();
    const result = await use("propose_order", { supplier: "orto belpiano", reason: "Runs out on Friday" });
    return { ...t, use, result };
  };

  it("changes nothing until Nina approves it", async () => {
    const { db, result, press, page } = await prepareOrder();
    expect(result.data).toMatchObject({ status: "waiting", title: "Order for Orto Belpiano, €120.80", lines: ["24 jars tomato sauce, €76.80", "8 kg salad, €44.00"] });
    expect(await db.select().from(orders)).toHaveLength(0);
    expect(await page("/")).toContain("1 thing waits for you");
    expect((await press("/", "approve-1")).to).toBe("/");
    expect(await db.select().from(orders)).toMatchObject([{ supplierId: "orto", totalCents: 12080, arrives: "2027-01-14" }]);
    expect(await page("/products")).toContain("2 products run out this week");
  });

  it("approved twice makes one order", async () => {
    const { db, page, send, press } = await prepareOrder();
    const seen = (await page("/")).match(/name="seen" value="(\w+)"/)![1]!;
    const answers = await Promise.all([1, 2, 3].map(() => send("/actions/approve", { id: "1", seen, back: "/" })));
    expect(answers.map((a) => a.to).sort()).toEqual(["/", "/?note=decided", "/?note=decided"]);
    expect(await db.select().from(orders)).toHaveLength(1);
    await expect(press("/", "approve-1")).rejects.toThrow("No button");
  });

  it("prepared twice is one proposal", async () => {
    const { db, use } = await prepareOrder();
    const again = await use("propose_order", { supplier: "Orto Belpiano", reason: "Again" });
    expect(again.data.note).toContain("No second one was made");
    const other = await use("propose_order", { supplier: "Orto Belpiano", lines: [{ product: "Salad", amount: 2 }], reason: "Other" });
    expect(other.data.note).toContain("She must decide on that first");
    expect(await db.select().from(proposals)).toHaveLength(1);
  });

  it("cannot be approved when the facts changed, until Nina looks again", async () => {
    const { db, press, page, send } = await prepareOrder();
    const seen = (await page("/")).match(/name="seen" value="(\w+)"/)![1]!;
    for (let i = 0; i < 6; i++) await press("/?day=2027-01-16", "guests-more");
    expect((await send("/actions/approve", { id: "1", seen, back: "/" })).to).toBe("/?note=changed");
    expect(await db.select().from(orders)).toHaveLength(0);
    expect(await page("/?note=changed")).toContain("Something changed since you opened this");
    expect(await page("/")).toContain("the week needs about 30 jars");
    await press("/", "approve-1");
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("closes after 24 hours", async () => {
    const { db, clock, page, send, log } = await prepareOrder();
    const seen = (await page("/")).match(/name="seen" value="(\w+)"/)![1]!;
    clock.now = new Date(clock.now.getTime() + 25 * HOUR);
    expect((await send("/actions/approve", { id: "1", seen, back: "/" })).to).toBe("/?note=decided");
    expect(await db.select().from(orders)).toHaveLength(0);
    expect((await db.select().from(proposals))[0]!.status).toBe("expired");
    expect((await log()).at(-1)!.details).toBe("Nobody decided in 24 hours");
  });

  it("for a shift is checked again when Nina approves", async () => {
    const { claude, press, page } = await testApp();
    await (await claude()).use("propose_shift", { person: "Sara", day: "tomorrow", reason: "One short" });
    await press("/team", "shift-sara-0"); // Sara takes another day
    await press("/", "approve-1");
    expect(await page("/team")).toContain("Send to Sara");
  });

  it("that is not possible any more can only be removed", async () => {
    const { db, claude, press, page } = await testApp();
    const { use } = await claude();
    await use("propose_shift", { person: "Chiara", day: "Saturday", reason: "One short" });
    await db.update(people).set({ maxDays: 2 });
    expect(await page("/")).toContain("Chiara already has the maximum number of days.");
    await expect(press("/", "approve-1")).rejects.toThrow("No button");
    await press("/", "refuse-1");
    expect((await db.select().from(proposals))[0]!.status).toBe("refused");
  });

  it("for a message is sent with Nina's own words", async () => {
    const { db, claude, press } = await testApp();
    await (await claude()).use("propose_message", { person: "Luca", text: "Hi Luca, can you come early on Friday? Nina", reason: "Nina asked" });
    expect(await db.select().from(messages)).toHaveLength(0);
    // The text box is outside the form in the page, so the test adds it like the browser does.
    expect((await press("/", "approve-1", { text: "x".repeat(501) })).to).toBe("/?note=text");
    await press("/", "approve-1", { text: "Hi Luca, please come at 17:00 on Friday. Nina" });
    expect((await db.select().from(messages))[0]!.text).toContain("17:00");
  });

  it("for an order finds the supplier and the amount from the product", async () => {
    const { claude } = await testApp();
    const { use } = await claude();
    expect((await use("propose_order", { lines: [{ product: "pasta" }], reason: "x" })).data.title).toBe("Order for Pastificio Ponteluna, €57.60");
    expect((await use("propose_order", { lines: [{ product: "mozzarella", amount: 10 }], reason: "x" })).data.title).toBe("Order for Latteria Tre Larici, €90.00");
  });

  it("explains what is wrong when a name, a day, a pack or a person does not fit", async () => {
    const { db, claude, log } = await testApp();
    const { use } = await claude();
    const why = async (tool: string, args: object) => (await use(tool, { reason: "x", ...args })).text;
    expect(await why("propose_order", { supplier: "Mario" })).toContain("Choose one of: Orto Belpiano");
    expect(await why("propose_order", { supplier: "Orto Belpiano", lines: [{ product: "Salad", amount: 3 }] })).toContain("packs of 2 kg. Use 4 instead of 3");
    expect(await why("propose_order", { supplier: "Orto Belpiano", lines: [{ product: "Beef", amount: 2 }] })).toContain("not a product of Orto Belpiano");
    expect(await why("propose_order", {})).toContain("Give a supplier or at least one product");
    expect(await why("propose_order", { lines: [{ product: "Coffee" }] })).toContain("enough for this week");
    expect(await why("propose_order", { lines: [{ product: "Fresh pasta" }, { product: "Salad" }] })).toContain("Prepare two orders");
    expect(await why("propose_order", { supplier: "Cantina Montefosco" })).toContain("no order is needed");
    expect(await why("propose_shift", { person: "Luca", day: "Saturday" })).toContain("Luca cannot work that day. Free for the floor: Chiara");
    expect(await why("propose_shift", { person: "Sara", day: "Monday" })).toContain("closed");
    expect(await why("check_day", { day: "2027-02-20" })).toContain("I only know the next 7 days");
    expect(await why("propose_order", { supplier: "Orto Belpiano", lines: [{ product: "Salad", amount: 5000 }] })).toContain("Not possible");
    expect(await db.select().from(proposals)).toHaveLength(0);
    expect((await log()).every((e) => e.result === "refused")).toBe(true);
  });
});
