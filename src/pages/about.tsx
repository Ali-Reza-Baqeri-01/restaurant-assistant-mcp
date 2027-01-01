import { HOURS_TO_DECIDE } from "../proposals.ts";

export const AboutPage = ({ model }: { model: string | null }) => (
  <div class="about">
    <section class="card">
      <h2>What it does</h2>
      <p>A restaurant manager has to connect three things: how many guests are coming, who is working, and what is in stock. This app checks them together for the next 7 days, and prepares what is missing.</p>
      <p>Claude can do the same through <b>MCP</b>, a standard way to give an AI assistant a small set of tools. Claude reads the week and prepares orders, shifts and messages. <b>A person approves every action.</b></p>
      <h2>How the AI works here</h2>
      <ul>
        <li>The AI understands the request and chooses the tools. It does not calculate: the numbers come from plain code, with the same rules as the dashboard.</li>
        <li>The Ask button {model ? <>uses the AI model <b>{model}</b></> : "uses sample answers now, because no AI key is set"}. It gets the same tools as Claude.</li>
        <li>Code checks that the numbers in an answer come from the tools. If they do not, the answer is written again or not shown.</li>
        <li>What the AI prepares waits up to {HOURS_TO_DECIDE} hours. If the facts change before you approve, you must look at it again.</li>
      </ul>
    </section>
    <section class="card">
      <h2>What the assistant can and cannot do</h2>
      <table>
        <thead><tr><th scope="col">Can read</th><th scope="col">Can prepare</th><th scope="col">Can never do</th></tr></thead>
        <tbody><tr>
          <td>Guests, team and food<br />Who is free<br />Supplier messages</td>
          <td>Orders<br />Shifts<br />Messages to the team</td>
          <td>Approve, send or buy<br />Change guests or stock<br />Change bank details<br />See phone numbers or bank details</td>
        </tr></tbody>
      </table>
      <p>These limits are in the code, not only in the instructions to the AI. Every request is in <a href="/activity?who=assistant">Activity</a>, also the refused ones.</p>
    </section>
    <section class="card">
      <h2>What it does not do</h2>
      <ul>
        <li>The restaurant, the people and the suppliers are made up. Orders and messages are only saved here, nothing is really sent.</li>
        <li>There is no login. Whoever opens the dashboard is Nina, so it is a demo and not ready for a real restaurant.</li>
        <li>The rules are simple: one person in the kitchen for 30 guests, one on the floor for 20, the same use of food for each guest. A real restaurant needs its own numbers.</li>
        <li>The code checks the numbers in an AI answer, not every word. The pages are always the exact source.</li>
        <li>In the demo, “today” is always the last Wednesday, and the data starts again each week.</li>
      </ul>
    </section>
  </div>
);
