import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform, RemovalTarget } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { book } from "./book-fixture.ts";
import SeriesBooksHarness from "./SeriesBooksHarness.svelte";

const DESKTOP = { width: 1280, height: 800 } as const;
const PHONE = { width: 412, height: 915 } as const;
const BOOKS = [book(1), book(2), book(3)];

beforeEach(() => {
  mockIPC((command) =>
    command === "preview_removal"
      ? { books: 1, files: 1, folders: 1 }
      : undefined,
  );
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.platform;
});

function question(): Locator {
  return page.getByRole("alertdialog", { name: "Remove from your library?" });
}

async function showBooks(
  platform: Platform,
  size: { readonly width: number; readonly height: number },
): Promise<void> {
  await page.viewport(size.width, size.height);
  followCorePlatform(platform);
  await render(SeriesBooksHarness, {
    platform,
    books: BOOKS,
    onRemove: (targets: RemovalTarget[]) =>
      Promise.resolve({
        removedSeries: 0,
        removedBooks: targets.length,
        files: [],
      }),
  });
}

function rowBoxes(): Locator {
  return page.getByRole("checkbox", { name: /Volume \d/ });
}

async function askAboutFirstRow(): Promise<void> {
  await rowBoxes().first().click();
  await page
    .getByRole("group", { name: "Selected books" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect.element(question()).toBeVisible();
}

test("gives the focus to the table's select all box once the picked books are removed", async () => {
  await showBooks("linux", DESKTOP);
  await askAboutFirstRow();

  await question().getByRole("button", { name: "Remove", exact: true }).click();

  await expect.element(question()).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("checkbox", { name: "Select all" }))
    .toHaveFocus();
});

test("picks no more books from the keyboard while it asks about removing", async () => {
  await showBooks("linux", DESKTOP);
  await askAboutFirstRow();

  await userEvent.keyboard("{Control>}a{/Control}");
  await question().getByRole("button", { name: "Cancel" }).click();

  await expect.element(question()).not.toBeInTheDocument();
  await expect.element(rowBoxes().nth(0)).toBeChecked();
  await expect.element(rowBoxes().nth(1)).not.toBeChecked();
});

test("gives the focus to the list's heading once a phone removes a book from its sheet", async () => {
  await showBooks("android", PHONE);
  await page.getByRole("button", { name: /^More/ }).first().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Delete/ })
    .click();
  await expect.element(question()).toBeVisible();

  await question().getByRole("button", { name: "Remove", exact: true }).click();

  await expect.element(question()).not.toBeInTheDocument();
  await expect.element(page.getByRole("heading", { level: 2 })).toHaveFocus();
});
