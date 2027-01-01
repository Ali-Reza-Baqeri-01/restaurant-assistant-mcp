import type { orders } from "../db/schema.ts";
import { orderFingerprint } from "../manager.ts";
import { orderLines, type Proposal } from "../proposals.ts";
import { amountToOrder, arrivesTooLate, ordersToSend, runsOut, supplierOf, type Plan, type Product } from "../rules.ts";
import { amount, euro, plural, weekday } from "../words.ts";
import { Act, Stepper } from "./ui.tsx";

type Props = { plan: Plan; waiting: Proposal[]; sent: (typeof orders.$inferSelect)[]; onlyToOrder: boolean };

export async function ProductsPage({ plan, waiting, sent, onlyToOrder }: Props) {
  const low = plan.products.filter((p) => runsOut(plan, p) !== null);
  const shown = plan.products
    .filter((p) => !onlyToOrder || runsOut(plan, p) !== null || amountToOrder(plan, p) > 0)
    .sort((a, b) => (runsOut(plan, a) ?? 9) - (runsOut(plan, b) ?? 9));
  const orders = await Promise.all(ordersToSend(plan).map(async (order) => ({ order, seen: await orderFingerprint(order) })));
  const isWaiting = (supplierId: string) => waiting.some(({ content }) => content.kind === "order" && content.supplierId === supplierId);

  return (
    <div class="split">
      <section class="card" aria-labelledby="stock-title">
        <div class="row head">
          <h2 id="stock-title">{low.length ? `${plural(low.length, "product runs", "products run")} out this week` : "Enough for the week"}</h2>
          <div class="switch" role="group" aria-label="Show">
            <a id="show-all" href="/products" aria-current={onlyToOrder ? undefined : "true"}>All</a>
            <a id="show-order" href="/products?show=order" aria-current={onlyToOrder ? "true" : undefined}>To order</a>
          </div>
        </div>
        <ul class="products">{shown.map((p) => <ProductRow plan={plan} product={p} />)}</ul>
        {shown.length === 0 && <p class="small">Nothing to order.</p>}
      </section>
      <section class="stack" aria-label="Orders">
        <div class="card">
          <h2>Orders to send</h2>
          {orders.length === 0 && <p class="small">Nothing to order. Use + beside a product to add it.</p>}
          {sent.length > 0 && <><h3>Sent</h3>{sent.map((o) => <p class="good">{supplierOf(plan, o.supplierId).name}, {euro(o.totalCents)}, arrives {weekday(o.arrives)}</p>)}</>}
        </div>
        {orders.map(({ order, seen }) => (
          <article class="card">
            <div class="row"><h3>{order.supplier.name}</h3><span class="chip blue">{weekday(plan.days[order.arrives]!.date)}</span></div>
            {isWaiting(order.supplier.id)
              ? <><p class="small">The assistant already prepared an order for this supplier. Decide on that one first.</p><a class="button soft" href="/#waiting">See it on Today</a></>
              : (
                <>
                  {orderLines(order).map((l) => <p class="line"><span>{l.text}</span><span>{l.value}</span></p>)}
                  <p class="line total"><span>Total</span><span>{euro(order.totalCents)}</span></p>
                  <Act to="/actions/send-order" fields={{ supplier: order.supplier.id, seen }}>
                    <button id={`send-${order.supplier.id}`} class="main" aria-label={`Send the order to ${order.supplier.name}`}>Send order</button>
                  </Act>
                </>
              )}
          </article>
        ))}
      </section>
    </div>
  );
}

function ProductRow({ plan, product }: { plan: Plan; product: Product }) {
  const out = runsOut(plan, product);
  const dayName = (day: number) => weekday(plan.days[day]!.date);
  const coming = product.coming.map((c) => `, ${c.amount} more on ${dayName(c.day)}`).join("");
  return (
    <li>
      <div><h3>{product.name}</h3><p class="small">{amount(product.stock)} {product.unit} left{coming}</p></div>
      <div class="strip" role="img" aria-label={out === null ? "Enough for all seven days" : out === 0 ? "Not enough today" : `Enough until ${dayName(out - 1)}`}>
        {plan.days.map(({ date, open }, day) => <span><i class={!open ? "closed" : out === null || day < out ? "" : "empty"}></i>{weekday(date)[0]}</span>)}
      </div>
      <p class="state">
        <span class={out === null ? "chip ok" : "chip hot"}>{out === null ? "Enough for the week" : `Runs out on ${dayName(out)}`}</span>
        {arrivesTooLate(plan, product) && <span class="small">A new order arrives too late</span>}
      </p>
      <Stepper id={`amount-${product.id}`} to="/actions/amount" fields={{ product: product.id }} value={amountToOrder(plan, product)} less={`Order less: ${product.name}`} more={`Order more: ${product.name}`} />
    </li>
  );
}
