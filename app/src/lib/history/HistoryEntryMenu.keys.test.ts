import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { HistoryEntry, Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import HistoryEntryMenu from "./HistoryEntryMenu.svelte";

const PHONE = { width: 414, height: 896 };
const TABLET = { width: 834, height: 1194 };

const ENTRY = {
  bookTitle: "Volume 3",
  seriesTitle: "Sample Series 07",
  readTo: { state: "page", page: 14, pageCount: 192 },
} as HistoryEntry;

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

test.each<[Platform, boolean]>([
  ["ios", false],
  ["android", false],
  ["linux", true],
])(
  "names the key that removes a book on desktops only: %s",
  async (platform, isNamed) => {
    followCorePlatform(platform);
    await page.viewport(TABLET.width, TABLET.height);
    await render(HistoryEntryMenu, {
      entry: ENTRY,
      actions: {
        continueReading: () => undefined,
        openSeries: () => undefined,
        remove: () => undefined,
      },
      buttonClass: "",
    });
    await userEvent.click(
      page.getByRole("button", { name: "More for Sample Series 07, Volume 3" }),
    );
    await expect.element(page.getByRole("menu")).toBeVisible();

    expect(page.getByRole("menu").element().querySelector("kbd") !== null).toBe(
      isNamed,
    );
  },
);
