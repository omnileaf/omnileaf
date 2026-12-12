import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { HistoryEntry, Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { historyEntryLook } from "./history-entry-look.ts";
import HistoryEntryMenu from "./HistoryEntryMenu.svelte";

const PHONE = { width: 414, height: 896 } as const;
const TABLET = { width: 768, height: 1024 } as const;

const ENTRY = {
  bookTitle: "Volume 3",
  seriesTitle: "Sample Series 07",
  readTo: { state: "page", page: 14, pageCount: 192 },
} as HistoryEntry;

const ACTIONS = {
  continueReading: () => undefined,
  openSeries: () => undefined,
  remove: () => undefined,
};

let main: HTMLElement;

beforeEach(() => {
  main = document.createElement("main");
  document.body.appendChild(main);
});

afterEach(async () => {
  cleanup();
  main.remove();
  delete document.documentElement.dataset.platform;
  await page.viewport(PHONE.width, PHONE.height);
});

function moreLook(more: HTMLElement): { radius: string; layer: string } {
  const style = getComputedStyle(more);
  return { radius: style.borderTopLeftRadius, layer: style.backgroundImage };
}

async function openMenuOn(
  platform: Platform,
  size: { width: number; height: number },
  widthClass: WidthClass,
): Promise<{ more: HTMLElement; closed: ReturnType<typeof moreLook> }> {
  followCorePlatform(platform);
  await page.viewport(size.width, size.height);
  const look = historyEntryLook(platform, widthClass);
  await render(HistoryEntryMenu, {
    entry: ENTRY,
    actions: ACTIONS,
    buttonClass: look.menuButton,
  });
  const more = page
    .getByRole("button", { name: "More for Sample Series 07, Volume 3" })
    .element() as HTMLElement;
  const closed = moreLook(more);
  await userEvent.click(more);
  await expect.element(page.getByRole("menu")).toBeVisible();
  return { more, closed };
}

test("keeps an entry's ⋮ pressed, 8px and tinted, while its menu is open on an Android phone", async () => {
  const { more } = await openMenuOn("android", PHONE, "compact");

  await expect
    .poll(() => moreLook(more))
    .toEqual({
      radius: "8px",
      layer: "linear-gradient(rgba(88, 97, 90, 0.1), rgba(88, 97, 90, 0.1))",
    });
});

test("leaves an entry's ⋮ as it was while its menu is open on an Android tablet", async () => {
  const { more, closed } = await openMenuOn("android", TABLET, "medium");

  expect(moreLook(more)).toEqual(closed);
});
