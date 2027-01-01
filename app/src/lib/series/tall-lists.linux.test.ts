import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";

import { blurredShadowsAsTallAs } from "../../../tests/components/blurred-shadows";

import { book } from "./book-fixture.ts";
import BookListHarness from "./BookListHarness.svelte";
import BookTable from "./BookTable.svelte";

const FEWEST_ROWS_OF_A_TALL_LIST = 8;

beforeEach(async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

function booksNumbering(count: number): SeriesBook[] {
  return Array.from({ length: count }, (_, index) =>
    book(index + 1, { state: "notStarted" }),
  );
}

async function drawTable(books: SeriesBook[]): Promise<void> {
  document.body.append(document.createElement("main"));
  await render(BookTable, {
    books,
    dates: new Intl.DateTimeFormat("en"),
    isComplete: true,
    onNearEnd: () => undefined,
    selection: new Selection<SeriesBook["id"]>(),
    isPickingAll: false,
    onPickAll: () => undefined,
    onClear: () => undefined,
    onMark: () => undefined,
  });
}

async function drawList(books: SeriesBook[]): Promise<void> {
  await render(BookListHarness, { phone: undefined, books });
}

const LISTS = [
  { name: "table", draw: drawTable },
  { name: "list", draw: drawList },
];

async function tallShadows(
  draw: (books: SeriesBook[]) => Promise<void>,
  rows: number,
): Promise<string[]> {
  await draw(booksNumbering(rows));
  await expect.element(page.getByText("Volume 1").first()).toBeVisible();
  const card = document.querySelector("[data-slot=card]");
  if (card === null) {
    throw new Error("the books drew no card");
  }
  return blurredShadowsAsTallAs(card);
}

test.each(LISTS)(
  "paints no blurred shadow as tall as a long $name of books on linux",
  async ({ draw }) => {
    expect(await tallShadows(draw, FEWEST_ROWS_OF_A_TALL_LIST)).toEqual([]);
  },
);

test.each(LISTS)(
  "paints the card's own shadow around a short $name of books on linux",
  async ({ draw }) => {
    expect(
      await tallShadows(draw, FEWEST_ROWS_OF_A_TALL_LIST - 1),
    ).toHaveLength(2);
  },
);
