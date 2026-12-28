import type { Session } from "./webdriver.ts";

const KEPT_EVENTS = 40;

/** Does nothing on a page that already keeps its taps. */
export const KEEP_TAPS_SCRIPT = `if (window.__lastTaps) { return; }
window.__lastTaps = [];
const keep = (event) => {
  const control = event.target?.closest?.("a, button, input, select, [role]") ?? event.target;
  const tap = { event, control, isInPage: control?.isConnected !== false, path: location.pathname };
  window.__lastTaps = [...window.__lastTaps, tap].slice(-${String(KEPT_EVENTS)});
};
for (const type of ["pointerdown", "pointerup", "pointercancel", "click"]) {
  window.addEventListener(type, keep, { capture: true, passive: true });
}`;

export const LAST_TAPS_SCRIPT = `if (!window.__lastTaps) { return "No taps kept: this page was loaded during the test."; }
return window.__lastTaps.map(({ event, control, isInPage, path }) => {
  const at = new Date(performance.timeOrigin + event.timeStamp).toISOString();
  const name = (control?.getAttribute?.("aria-label") ?? control?.textContent ?? "").trim().replace(/\\s+/g, " ").slice(0, 60);
  const target = (control?.localName ?? "no element") + ' "' + name + '"' + (isInPage ? "" : " (already gone)");
  const place = Math.round(event.clientX) + "," + Math.round(event.clientY);
  return [at, event.type, place, target, "on " + path, event.defaultPrevented ? "handled" : "not handled"].join("  ");
}).join("\\n") || "No taps reached the page.";`;

export async function keepTaps(session: Session): Promise<void> {
  await session.run(KEEP_TAPS_SCRIPT);
}

export async function lastTaps(session: Session): Promise<string> {
  return `${String(await session.run(LAST_TAPS_SCRIPT))}\n`;
}
