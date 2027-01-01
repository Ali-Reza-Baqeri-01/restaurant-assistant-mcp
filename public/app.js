// The app works without this file. With it, buttons and links change only the parts of the page
// that are different, so the page does not jump and nothing you are writing gets lost.
const PARTS = ["nav", "main", "answers"];
const $ = (id) => document.getElementById(id);
let latest = 0;

async function go(url, options, { address = true } = {}) {
  const turn = ++latest;
  const response = await fetch(url, options);
  const next = new DOMParser().parseFromString(await response.text(), "text/html");
  if (turn !== latest) return false; // A newer click already changed the page.
  if (!next.getElementById("main")) return location.assign("/");

  const focused = document.activeElement?.id;
  const texts = [...document.querySelectorAll("#main textarea")].map(({ id, value, defaultValue }) => ({ id, value, defaultValue }));
  for (const id of PARTS) $(id).replaceWith(next.getElementById(id));
  for (const { id, value, defaultValue } of texts) {
    if ($(id)?.defaultValue === defaultValue) $(id).value = value;
  }
  document.title = next.title;

  const here = new URL(response.url);
  for (const name of ["note", "ask"]) here.searchParams.delete(name);
  const moved = here.pathname !== location.pathname;
  if (address && here.href !== location.href) history[moved ? "pushState" : "replaceState"](null, "", here);
  if (moved) window.scrollTo(0, 0);
  // Keyboard and screen reader users stay where they were, or go to the start of the new content.
  if (focused && !document.activeElement?.id) ($(focused) ?? $("main")).focus({ preventScroll: true });
  return true;
}

const reload = () => location.reload();

document.addEventListener("submit", (event) => {
  const form = event.target;
  event.preventDefault();
  const body = new URLSearchParams(new FormData(form, event.submitter));
  const path = new URL(form.action).pathname;
  if (path === "/ask") {
    if ($("answers").dataset.busy) return;
    const question = body.get("question");
    const wait = document.createElement("article");
    wait.className = "answer";
    wait.innerHTML = '<p class="small"></p><p class="thinking"><i></i>Looking at your restaurant…</p>';
    wait.firstChild.textContent = question;
    $("answers").replaceChildren(wait);
    $("answers").dataset.busy = "yes";
    $("question").value = "";
  }
  go(form.action, { method: "POST", body }).catch(reload);
});

document.addEventListener("click", async (event) => {
  const link = event.target.closest?.("a[href^='/']");
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0) {
    event.preventDefault();
    if (link.closest("#ask")) $("ask").open = false;
    try {
      await go(link.href);
      const target = new URL(link.href).hash.slice(1);
      if (target) $(target)?.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch {
      reload();
    }
  } else if ($("ask").open && !event.target.closest?.("#ask") && event.target.isConnected) {
    $("ask").open = false;
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $("ask").open) {
    $("ask").open = false;
    $("ask").firstElementChild.focus();
  }
});
$("ask").addEventListener("toggle", () => $("ask").open && $("question").focus());
window.addEventListener("popstate", () => go(location.href, {}, { address: false }).catch(reload));
