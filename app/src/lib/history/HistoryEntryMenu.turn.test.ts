import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { HistoryEntry } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import HistoryEntryMenu from "./HistoryEntryMenu.svelte";

const UPRIGHT = { width: 390, height: 844 } as const;
const TURNED = { width: 580, height: 320 } as const;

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

beforeEach(async () => {
  main = document.createElement("main");
  document.body.appendChild(main);
  await page.viewport(UPRIGHT.width, UPRIGHT.height);
});

afterEach(() => {
  cleanup();
  main.remove();
  delete document.documentElement.dataset.platform;
});

test("closes an entry's menu when an iPhone turns", async () => {
  followCorePlatform("ios");
  await render(HistoryEntryMenu, {
    entry: ENTRY,
    actions: ACTIONS,
    buttonClass: "",
  });
  await userEvent.click(
    page.getByRole("button", { name: "More for Sample Series 07, Volume 3" }),
  );
  await expect.element(page.getByRole("menu")).toBeVisible();

  await page.viewport(TURNED.width, TURNED.height);

  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
});
