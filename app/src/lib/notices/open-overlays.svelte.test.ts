import { tick } from "svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import { Notices, UNDO_WINDOW_MS } from "./notices";
import { countsAsOpenMenu } from "./open-overlays.svelte";
import Toasts from "./Toasts.svelte";
import { NEW_UNDO_RULES } from "./undo-setting.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const REMOVED = "Removed Sample Series 07";
const NEVER_HELD = { ...NEW_UNDO_RULES, holdsWhileHoveredOrFocused: false };

let closeMenu: (() => void) | undefined;

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(async () => {
  closeMenu?.();
  closeMenu = undefined;
  await tick();
  vi.runAllTimers();
  vi.useRealTimers();
  await clearToasts();
});

function openMenu(): HTMLElement {
  const menu = document.createElement("div");
  menu.dataset.state = "open";
  const stop = countsAsOpenMenu(menu);
  closeMenu = () => {
    stop?.();
  };
  return menu;
}

async function noticesOn(platform: Platform) {
  const notices = new Notices(() => NEVER_HELD, "toasts", false);
  await render(Toasts, { notices, platform, theme: "light" });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  return notices;
}

function offerUndo(notices: Notices): void {
  notices.offerUndo({ title: REMOVED, undo: () => undefined });
}

function isUp(notices: Notices): boolean {
  return notices.onScreen.length > 0;
}

test.each(["before", "after"] as const)(
  "gives a notice shown %s a menu opens on an Android phone its whole time once the menu closes",
  async (when) => {
    const notices = await noticesOn("android");
    if (when === "before") {
      offerUndo(notices);
      vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    }
    openMenu();
    await tick();
    if (when === "after") {
      offerUndo(notices);
    }

    vi.advanceTimersByTime(2 * UNDO_WINDOW_MS);
    expect(isUp(notices)).toBe(true);

    closeMenu?.();
    await tick();
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    expect(isUp(notices)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isUp(notices)).toBe(false);
  },
);

test.each([
  ["a phone-sized Linux window", "linux", PHONE],
  ["an Android tablet", "android", TABLET],
] as const)(
  "lets a notice's time run on under a menu in %s",
  async (_, platform, size) => {
    await page.viewport(size.width, size.height);
    const notices = await noticesOn(platform);
    offerUndo(notices);
    openMenu();
    await tick();

    vi.advanceTimersByTime(UNDO_WINDOW_MS);

    expect(isUp(notices)).toBe(false);
  },
);

test("starts a notice's time as soon as a menu begins to close", async () => {
  const notices = await noticesOn("android");
  offerUndo(notices);
  const menu = openMenu();
  await tick();

  menu.dataset.state = "closed";
  await tick();
  await tick();
  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  expect(isUp(notices)).toBe(false);
});
