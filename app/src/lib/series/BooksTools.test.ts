import { afterEach, expect, test, vi } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesBookListing } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import type { ListingChange } from "#lib/series-sections/section-listing.ts";

import BookListingChoices from "./BookListingChoices.svelte";
import BooksTools from "./BooksTools.svelte";

const DESKTOP = { width: 1280, height: 800 } as const;
const IN_ORDER: SeriesBookListing = { shown: "all", direction: "ascending" };

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

function find(): Locator {
  return page.getByRole("button", { name: "Find a book" });
}

function field(): Locator {
  return page.getByRole("searchbox", { name: "Find a book" });
}

async function onLinux(): Promise<void> {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  followCorePlatform("linux");
  const area = document.createElement("main");
  area.style.paddingBlockStart = "80px";
  document.body.append(area);
}

async function showChoices(search = "") {
  await onLinux();
  const onChoose = vi.fn<(change: ListingChange) => void>();
  const onSearch = vi.fn<(typed: string) => void>();
  await render(BookListingChoices, {
    target: document.querySelector("main") ?? document.body,
    props: {
      phone: undefined,
      listing: IN_ORDER,
      onChoose,
      search,
      onSearch,
      onShownCrowded: () => undefined,
      searchPlace: "besideShown",
    },
  });
  return { onChoose, onSearch };
}

test("puts the books shown in one track with find and sort as two 36px icons at the row's end", async () => {
  await showChoices();

  const track = page
    .getByRole("group", { name: "Show" })
    .element()
    .getBoundingClientRect();
  const icons = [
    find(),
    page.getByRole("button", { name: "Sort: In order" }),
  ].map((icon) => {
    const box = icon.element().getBoundingClientRect();
    return {
      size: [box.width, box.height],
      words: icon.element().textContent.trim(),
      isLevel:
        Math.abs(box.top + box.height / 2 - (track.top + track.height / 2)) < 1,
    };
  });

  expect(icons).toEqual([
    { size: [36, 36], words: "", isLevel: true },
    { size: [36, 36], words: "", isLevel: true },
  ]);
  await expect.element(field()).not.toBeInTheDocument();
});

test("opens the search under the row, gives it the focus and lights the icon", async () => {
  await showChoices();

  await find().click();

  await expect.element(field()).toHaveFocus();
  const opened = find().element();
  expect(opened.getAttribute("aria-expanded")).toBe("true");
  expect(opened.getAttribute("aria-controls")).toBe(field().element().id);
  expect(getComputedStyle(opened).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(field().element().getBoundingClientRect().top).toBeGreaterThan(
    opened.getBoundingClientRect().bottom,
  );
});

test.each([
  ["Escape", () => userEvent.keyboard("{Escape}")],
  [
    "its close button",
    () => page.getByRole("button", { name: "Close the search" }).click(),
  ],
  ["the icon", () => find().click()],
])(
  "ends the search with %s and gives the icon the focus",
  async (_, endSearch) => {
    const { onSearch } = await showChoices("harbour");
    field().element().focus();

    await endSearch();

    expect(onSearch).toHaveBeenCalledWith("");
    await expect.element(find()).toHaveFocus();
  },
);

test("names the find icon above it and the close button below it, so neither name covers the other", async () => {
  await showChoices("harbour");
  const close = page.getByRole("button", { name: "Close the search" });
  const nameOf = (words: string): DOMRect =>
    page.getByText(words, { exact: true }).element().getBoundingClientRect();

  await find().hover();
  await expect
    .element(page.getByText("Find a book", { exact: true }))
    .toBeVisible();
  expect(nameOf("Find a book").bottom).toBeLessThanOrEqual(
    find().element().getBoundingClientRect().top,
  );

  await close.hover();
  await expect
    .element(page.getByText("Close the search", { exact: true }))
    .toBeVisible();
  expect(nameOf("Close the search").top).toBeGreaterThanOrEqual(
    close.element().getBoundingClientRect().bottom,
  );
});

test("orders the books from the sort icon's menu, which offers no choice of books the track has", async () => {
  const { onChoose } = await showChoices();

  await page.getByRole("button", { name: "Sort: In order" }).click();
  await expect
    .element(page.getByRole("menuitemradio", { name: "Unread" }))
    .not.toBeInTheDocument();
  await page.getByRole("menuitemradio", { name: "Newest first" }).click();

  expect(onChoose).toHaveBeenCalledWith({ direction: "descending" });
});

test("chooses the books shown in the menu where the row has no room for the track", async () => {
  await onLinux();
  const onChoose = vi.fn<(change: ListingChange) => void>();
  await render(BooksTools, {
    direction: "ascending",
    onChoose,
    search: "",
    onSearch: () => undefined,
    shownInMenu: "unread",
  });
  const sort = page.getByRole("button", { name: "Sort: In order" });

  await expect.element(sort).toHaveAccessibleDescription("Show: Unread");
  await sort.click();
  await expect
    .element(page.getByRole("menuitemradio", { name: "Unread" }))
    .toBeChecked();
  await page.getByRole("menuitemradio", { name: "Bookmarked" }).click();

  expect(onChoose).toHaveBeenCalledWith({ shown: "bookmarked" });
});
