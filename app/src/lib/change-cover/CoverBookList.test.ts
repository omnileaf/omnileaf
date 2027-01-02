import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";
import { book, chapter } from "#lib/series/book-fixture.ts";

import CoverBookList from "./CoverBookList.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("lists each section's heading with its books, and numbers only the books", async () => {
  await page.viewport(400, 800);
  followCorePlatform("android");
  await render(CoverBookList, {
    list: {
      kind: "loaded",
      items: [
        { ...book(1), section: "volumes" },
        { ...book(2), section: "volumes" },
        { ...chapter(3), section: "chapters" },
      ],
      isComplete: true,
    },
    away: [],
    hasManySections: true,
    onChoose: () => undefined,
    onNearEnd: () => undefined,
    onTryAgain: () => undefined,
  });
  const books = page.getByRole("list", { name: "Books" });
  await expect.element(books).toBeVisible();

  const rows = books
    .getByRole("listitem")
    .elements()
    .map((row) => ({
      heading: row.querySelector("h2")?.textContent.trim(),
      at: row.getAttribute("aria-posinset"),
      of: row.getAttribute("aria-setsize"),
    }));

  expect(rows).toEqual([
    { heading: "Volumes", at: null, of: null },
    { heading: undefined, at: "1", of: "3" },
    { heading: undefined, at: "2", of: "3" },
    { heading: "Chapters", at: null, of: null },
    { heading: undefined, at: "3", of: "3" },
  ]);
});
