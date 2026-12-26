import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import FolderCounting from "./FolderCounting.svelte";
import type { ScanStep } from "./scan-step";

async function counting(step: ScanStep) {
  await render(FolderCounting, {
    outcome: step,
    folder: "Manga",
    look: "words-and-bar",
  });
  return page.getByRole("progressbar", { includeHidden: true });
}

test("counts the books found so far and read", async () => {
  await counting({ kind: "finding", found: 7 });
  await expect.element(page.getByText("Counting… 7 so far")).toBeVisible();
});

test("counts the books read against the books found", async () => {
  const bar = await counting({ kind: "reading", scanned: 3, total: 12 });

  await expect.element(page.getByText("3 of 12 books")).toBeVisible();
  await expect.element(bar).toHaveAttribute("aria-valuenow", "3");
});

test("says it is counting, without a number, while 18+ series are left out", async () => {
  await counting({ kind: "finding", found: null });

  await expect
    .element(page.getByText("Counting…", { exact: true }))
    .toBeVisible();
});

test("reads with words and a bar that only moves while 18+ series are left out", async () => {
  const bar = await counting({ kind: "reading", scanned: null, total: null });

  await expect
    .element(page.getByText("Counting…", { exact: true }))
    .toBeVisible();
  await expect.element(bar).not.toHaveAttribute("aria-valuenow");
});
