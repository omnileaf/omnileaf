import { TriangleAlert } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { barOnScreen } from "../../../tests/components/bar-on-screen";
import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import { type Notice, Notices } from "./notices";
import { keepsToastsBelowTopBar } from "./toast-room";
import Toasts from "./Toasts.svelte";

const LOW = { width: 800, height: 240 };
const TOP_BAR = 80;
const ROOMY = { width: 800, height: 900 };
const TOUCH = { pointerId: 3, pointerType: "touch", bubbles: true } as const;
const DRAG_PX = 12;

const SENTENCE = "Its folder or drive may be disconnected. ";
const LONG: Notice = {
  tone: "warning",
  icon: TriangleAlert,
  title: "Sample Library isn’t available",
  body: SENTENCE.repeat(10),
  action: { label: "Find the folder", run: () => undefined },
};
const LONG_TITLE: Notice = {
  tone: "plain",
  icon: TriangleAlert,
  title: SENTENCE.repeat(30).trim(),
};

beforeEach(async () => {
  await page.viewport(LOW.width, LOW.height);
});

afterEach(async () => {
  await clearToasts();
  delete document.documentElement.dataset.platform;
});

async function show(platform: Platform, notice: Notice): Promise<HTMLElement> {
  followCorePlatform(platform);
  const notices = new Notices();
  await render(Toasts, { notices, platform, theme: "light" });
  notices.show(notice);
  const words = page.getByText(notice.title, { exact: true });
  await expect.element(words).toBeInTheDocument();
  const box = words
    .element()
    .closest<HTMLElement>("[data-sonner-toast] > div, section");
  if (box === null) {
    throw new Error("the notice drew no card");
  }
  return box;
}

test.each(["android", "ios", "linux", "macos", "windows"] as const)(
  "keeps a tall notice on %s inside a low window and scrolls the rest of it",
  async (platform) => {
    const box = await show(platform, LONG);

    await expect.element(box).toHaveAttribute("data-scrolls");
    expect(box.getBoundingClientRect().height).toBeLessThan(LOW.height);
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
    expect(getComputedStyle(box).overflowY).toBe("auto");
    expect(getComputedStyle(box).overscrollBehaviorY).toBe("contain");
  },
);

test.each(["android", "ios", "linux", "macos", "windows"] as const)(
  "starts a tall notice on %s at its first words",
  async (platform) => {
    const box = await show(platform, LONG_TITLE);
    await expect.element(box).toHaveAttribute("data-scrolls");
    const title = page.getByText(LONG_TITLE.title, { exact: true }).element();

    expect(box.scrollTop).toBe(0);
    expect(title.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      box.getBoundingClientRect().top,
    );
  },
);

test("lets a notice as tall as the window reach over a top bar", async () => {
  const takeAway = barOnScreen("top", TOP_BAR, keepsToastsBelowTopBar);
  const box = await show("linux", LONG);
  await expect.element(box).toHaveAttribute("data-scrolls");

  const { height } = box.getBoundingClientRect();
  takeAway();

  expect(height).toBeGreaterThan(LOW.height - TOP_BAR);
});

test.each(["android", "linux", "windows"] as const)(
  "stops scrolling a notice on %s once the window has room for all of it",
  async (platform) => {
    const box = await show(platform, LONG);
    await expect.element(box).toHaveAttribute("data-scrolls");

    await page.viewport(ROOMY.width, ROOMY.height);

    await expect.element(box).not.toHaveAttribute("data-scrolls");
    expect(getComputedStyle(box).overflowY).toBe("visible");
  },
);

test("lets go of a notice once the browser takes the touch on it over to scroll", async () => {
  const box = await show("android", LONG);
  const toast = box.parentElement;
  const { left, top } = box.getBoundingClientRect();
  const at = { clientX: left + DRAG_PX, clientY: top + DRAG_PX };
  await expect.element(toast).toHaveAttribute("data-mounted", "true");
  const words = page.getByText(LONG.title, { exact: true }).element();
  words.setPointerCapture = () => undefined;
  words.dispatchEvent(new PointerEvent("pointerdown", { ...TOUCH, ...at }));
  words.dispatchEvent(
    new PointerEvent("pointermove", {
      ...TOUCH,
      ...at,
      clientX: at.clientX + DRAG_PX,
    }),
  );
  await expect.element(toast).toHaveAttribute("data-swiping", "true");

  words.dispatchEvent(new PointerEvent("pointercancel", { ...TOUCH, ...at }));

  await expect.element(toast).toHaveAttribute("data-swiping", "false");
  expect(toast?.style.getPropertyValue("--swipe-amount-x")).toBe("0px");
  await expect.element(toast).toHaveAttribute("data-removed", "false");
});
