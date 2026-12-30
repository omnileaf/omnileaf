import { CircleCheck } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import { type Notice, NOTICE_WINDOW_MS, Notices } from "./notices";
import NoticeRoomHarness from "./NoticeRoomHarness.svelte";

const PHONE = { width: 390, height: 844 };

beforeEach(async () => {
  document.documentElement.dataset.platform = "android";
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await clearToasts();
  delete document.documentElement.dataset.platform;
});

/** Shows a notice, holds every notice where it stands, and lets the notice's time run out. */
async function showUntilItLeaves() {
  const run = vi.fn();
  const notice: Notice = {
    tone: "plain",
    icon: CircleCheck,
    title: "Folder added",
    action: { label: "Open", run },
  };
  const notices = new Notices(undefined, "toasts", true);
  await render(NoticeRoomHarness, { notices });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  notices.show(notice);
  const button = page.getByRole("button", { name: "Open" });
  await expect.element(button).toBeVisible();
  const style = document.createElement("style");
  style.textContent =
    "[data-sonner-toast][data-sonner-toast] { transition: none !important; transform: none !important; opacity: 1 !important; }";
  document.head.append(style);
  vi.advanceTimersByTime(NOTICE_WINDOW_MS);
  await expect
    .poll(() => document.querySelector("[data-removed='true']"))
    .not.toBeNull();
  return { notices, notice, run, button: button.element() };
}

function tapWhereItIs(control: Element): void {
  const { left, top, width, height } = control.getBoundingClientRect();
  const hit = document.elementFromPoint(left + width / 2, top + height / 2);
  if (hit instanceof HTMLElement) {
    hit.click();
  }
}

test("takes one tap on the button of a notice whose time is up while it leaves", async () => {
  const { run, button } = await showUntilItLeaves();

  tapWhereItIs(button);
  await expect.poll(() => run.mock.calls.length).toBe(1);
  tapWhereItIs(button);

  expect(run).toHaveBeenCalledOnce();
});

test("takes a press on a leaving notice's button though it lifts elsewhere", async () => {
  vi.spyOn(Element.prototype, "setPointerCapture").mockReturnValue(undefined);
  const { run, button } = await showUntilItLeaves();

  button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

  expect(run).toHaveBeenCalledOnce();
});

test("takes no tap on a leaving notice that no longer holds true", async () => {
  const { notices, notice, run, button } = await showUntilItLeaves();

  notices.withdraw(notice);
  await Promise.resolve();
  tapWhereItIs(button);

  expect(run).not.toHaveBeenCalled();
});
