import type { Child, PropsWithChildren } from "hono/jsx";

export const ICONS = {
  logo: "M8 4v6a2.5 2.5 0 0 1-5 0V4M5.5 4v16M16 4c-2 1.5-3 4-3 6.5 0 1.5 1 2.5 3 2.5zM16 4v16",
  ask: "M4 9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v3a4 4 0 0 1-4 4h-4l-5 4v-4.2A4 4 0 0 1 4 12zM9 10.5h6",
  team: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 19c.5-3 2.6-5 5.5-5s5 2 5.5 5M18 8v6M15 11h6",
  food: "M5 9h14l-1.2 9.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8zM9 9V7a3 3 0 0 1 6 0v2",
  message: "M4 9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v3a4 4 0 0 1-4 4h-4l-5 4v-4.2A4 4 0 0 1 4 12z",
  yes: "M6 12.5l4 4L18 8",
  plus: "M12 7v10M7 12h10",
  no: "M8 12h8",
  wait: "M12 7v5l3 2M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z",
  stop: "M7 7l10 10M17 7L7 17",
};

export const Icon = ({ path, size = 22 }: { path: string; size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" class="icon"><path d={path} /></svg>
);

/** The page a button returns to. Set once for each request in Layout, and copied by app.js-free forms. */
export const BACK = "%%BACK%%";

/** A button that changes something: a small form, so it also works without JavaScript. */
export function Act(props: PropsWithChildren<{ to: string; fields?: Record<string, string | number>; class?: string; back?: string }>) {
  return (
    <form method="post" action={props.to} class={props.class}>
      <input type="hidden" name="back" value={props.back ?? BACK} />
      {Object.entries(props.fields ?? {}).map(([name, value]) => <input type="hidden" name={name} value={String(value)} />)}
      {props.children}
    </form>
  );
}

type StepperProps = { id: string; to: string; fields: Record<string, string>; value: Child; less: string; more: string };
export const Stepper = ({ id, to, fields, value, less, more }: StepperProps) => (
  <Act to={to} fields={fields} class="stepper">
    <button id={`${id}-less`} name="more" value="0" aria-label={less}>−</button>
    <span aria-live="polite">{value}</span>
    <button id={`${id}-more`} name="more" value="1" aria-label={more}>+</button>
  </Act>
);
