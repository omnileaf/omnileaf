import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { FolderScan } from "#lib/ipc/bindings.ts";

import type { FolderOutcome } from "./followed-add.svelte";
import ScanToast from "./ScanToast.svelte";

const FOUND_SO_FAR = 812;

const SCAN: FolderScan = {
  name: "Comics",
  series: 2,
  books: 12,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

async function showing(first: FolderOutcome) {
  const adding = $state({ outcome: first });
  await render(ScanToast, {
    adding,
    toast: { dismiss: vi.fn(), lapse: vi.fn(), keep: vi.fn() },
    folderName: (scan: FolderScan) => scan.name,
    problemsIn: () => undefined,
    onShow: undefined,
  });
  return adding;
}

test("drops the books found so far once the count is left out", async () => {
  const adding = await showing({ kind: "finding", found: FOUND_SO_FAR });
  await expect.element(page.getByText("812 so far")).toBeVisible();

  adding.outcome = { kind: "finding", found: null };

  await expect.element(page.getByText("Finding books")).toBeVisible();
  await expect.element(page.getByText(/\d/u)).not.toBeInTheDocument();
});

test("takes the count off a finished notice once the count is left out", async () => {
  const adding = await showing({ kind: "scanned", scan: SCAN });
  await expect
    .element(page.getByText("Added 12 books from Comics"))
    .toBeVisible();

  adding.outcome = {
    kind: "scanned",
    scan: { ...SCAN, series: null, books: null },
  };

  await expect
    .element(page.getByText("Added books from Comics", { exact: true }))
    .toBeVisible();
  await expect.element(page.getByText(/\d/u)).not.toBeInTheDocument();
});
