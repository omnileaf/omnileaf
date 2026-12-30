import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { Platform, ReadMark, SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";

import { book } from "./book-fixture.ts";
import BookListHarness from "./BookListHarness.svelte";
import BookSheet from "./BookSheet.svelte";
import BookTable from "./BookTable.svelte";
import SeriesNotConnectedCard from "./SeriesNotConnectedCard.svelte";

const IPHONE = { width: 390, height: 844 } as const;
const SMALL_IPHONE = { width: 320, height: 568 } as const;
const IPAD_UPRIGHT = { width: 820, height: 1180 } as const;
const IPAD_SIDEWAYS = { width: 1180, height: 820 } as const;
const LARGEST_TEXT_SCALE = "2";

const AWAY: SeriesBook = {
  ...book(1, { state: "started", page: 14 }),
  file: { kind: "notConnected" },
};
const HERE = book(2);

const DEVICES = [
  ["an iPhone", "ios", IPHONE],
  ["an iPad upright", undefined, IPAD_UPRIGHT],
] as const;

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function drawnFor(
  size: { readonly width: number; readonly height: number },
  platform: Platform = "ios",
): Promise<void> {
  await page.viewport(size.width, size.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
}

async function rowsOn(
  phone: "ios" | undefined,
  size: { readonly width: number; readonly height: number },
  heard: string[] = [],
) {
  await drawnFor(size);
  return render(BookListHarness, {
    phone,
    books: [AWAY, HERE],
    onNotConnected: ({ title }: SeriesBook) => heard.push(`why ${title}`),
    onFindFolder: ({ title }: SeriesBook) => heard.push(`find ${title}`),
  });
}

for (const [device, phone, size] of DEVICES) {
  test(`says why a book that isn't connected won't open on ${device}`, async () => {
    const heard: string[] = [];
    const screen = await rowsOn(phone, size, heard);

    await screen
      .getByRole("button", {
        name: /^Volume 1 Page 14 of 188 .*Not connected$/,
      })
      .click();

    expect({
      heard,
      links: screen.getByRole("link").elements().length,
    }).toEqual({ heard: ["why Volume 1"], links: 1 });
  });

  test(`ends a book's row with a soft red tag beside its words on ${device}`, async () => {
    const screen = await rowsOn(phone, size);
    const row = screen.getByRole("button", { name: /^Volume 1/ });
    await expect.element(row).toBeVisible();
    const tag = row.getByText("Not connected").element();
    const words = row.getByText("Page 14 of 188").element();
    const strip = row.getByRole("progressbar").element();
    const rowBox = row.element().getBoundingClientRect();
    const tagBox = tag.getBoundingClientRect();

    expect(tagBox.left).toBeGreaterThanOrEqual(
      words.getBoundingClientRect().right,
    );
    expect(tagBox.top + tagBox.height / 2).toBeCloseTo(
      rowBox.top + rowBox.height / 2,
      0,
    );
    expect(strip.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      words.getBoundingClientRect().bottom,
    );
    expect(getComputedStyle(tag).backgroundColor).toBe(
      resolvedColour("--color-danger-soft", "backgroundColor"),
    );
  });
}

for (const [where, size, scale] of [
  ["a 320 px iPhone", SMALL_IPHONE, "1"],
  ["an iPhone at the largest text", IPHONE, LARGEST_TEXT_SCALE],
  ["a 320 px iPhone at the largest text", SMALL_IPHONE, LARGEST_TEXT_SCALE],
] as const) {
  test(`keeps a book's reading whole beside or above its tag on ${where}`, async () => {
    document.documentElement.style.setProperty("--text-scale", scale);
    const screen = await rowsOn("ios", size);
    const row = screen.getByRole("button", { name: /^Volume 1/ });
    await expect.element(row).toBeVisible();
    const words = row.getByText("Page 14 of 188").element();
    const tag = row.getByText("Not connected").element();

    expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
    expect(tag.getBoundingClientRect().right).toBeLessThanOrEqual(
      row.element().getBoundingClientRect().right,
    );
  });
}

function menuItems(): { name: string; isOff: boolean }[] {
  return page
    .getByRole("menuitem")
    .elements()
    .map((item) => ({
      name: item.textContent.trim(),
      isOff: item.getAttribute("aria-disabled") === "true",
    }));
}

test("puts Find the folder first and turns reading off in an iPhone's menu of a book that isn't connected", async () => {
  const heard: string[] = [];
  const screen = await rowsOn("ios", IPHONE, heard);

  await screen.getByRole("button", { name: "More for Volume 1" }).click();
  await expect.element(page.getByRole("menu")).toBeVisible();
  const items = menuItems();
  await page.getByRole("menuitem", { name: "Find the folder" }).click();

  expect({ items, heard }).toEqual({
    items: [
      { name: "Find the folder", isOff: false },
      { name: "Continue reading", isOff: true },
      { name: "Mark read", isOff: false },
      { name: "Select", isOff: false },
    ],
    heard: ["find Volume 1"],
  });
});

test("keeps an iPhone's menu of a book that is there as it was", async () => {
  const screen = await rowsOn("ios", IPHONE);

  await screen.getByRole("button", { name: "More for Volume 2" }).click();
  await expect.element(page.getByRole("menu")).toBeVisible();

  expect(menuItems()).toEqual([
    { name: "Start reading", isOff: false },
    { name: "Mark read", isOff: false },
    { name: "Select", isOff: false },
  ]);
});

test("puts Find the folder first in an upright iPad's sheet of a book that isn't connected", async () => {
  const heard: string[] = [];
  await drawnFor(IPAD_UPRIGHT);
  await render(BookSheet, {
    book: AWAY,
    isOnPhone: false,
    onMark: (mark: ReadMark) => heard.push(`mark ${mark}`),
    onSelect: () => heard.push("select"),
    onFind: () => heard.push("find"),
  });
  await page.getByRole("button", { name: "More for Volume 1" }).click();
  const sheet = page.getByRole("dialog");
  await expect.element(sheet).toBeVisible();
  const [first] = sheet.getByRole("button").elements();
  await expect
    .element(sheet.getByRole("button", { name: "Continue reading" }))
    .toHaveAttribute("aria-disabled", "true");

  await sheet.getByRole("button", { name: "Find the folder" }).click();

  expect({ first: first?.textContent.trim(), heard }).toEqual({
    first: "Find the folder",
    heard: ["find"],
  });
});

async function tableOn(platform: Platform, heard: string[] = []) {
  await drawnFor(IPAD_SIDEWAYS, platform);
  document.body.append(document.createElement("main"));
  return render(BookTable, {
    books: [AWAY, HERE],
    dates: new Intl.DateTimeFormat("en"),
    isComplete: true,
    onNearEnd: () => undefined,
    selection: new Selection<SeriesBook["id"]>(),
    isPickingAll: false,
    onPickAll: () => undefined,
    onClear: () => undefined,
    onMark: () => undefined,
    onNotConnected: ({ title }: SeriesBook) => heard.push(`why ${title}`),
    onFindFolder: ({ title }: SeriesBook) => heard.push(`find ${title}`),
  });
}

test.each(["ios", "android"] as const)(
  "says why and finds the folder from the table of a sideways tablet on %s",
  async (platform) => {
    const heard: string[] = [];
    const screen = await tableOn(platform, heard);

    await screen
      .getByRole("button", { name: "Volume 1 Not connected", exact: true })
      .click();
    await screen.getByRole("button", { name: "More for Volume 1" }).click();
    await page.getByRole("menuitem", { name: "Find the folder" }).click();

    expect(heard).toEqual(["why Volume 1", "find Volume 1"]);
  },
);

test.each(["linux", "macos", "windows"] as const)(
  "keeps a book that isn't connected as it was in %s's table",
  async (platform) => {
    const screen = await tableOn(platform);

    await screen.getByRole("button", { name: "More for Volume 1" }).click();
    await expect.element(page.getByRole("menu")).toBeVisible();

    expect({
      links: screen.getByRole("link", { name: /^Volume/ }).elements().length,
      tags: screen.getByText("Not connected").elements().length,
      find: page.getByRole("menuitem", { name: "Find the folder" }).elements()
        .length,
      off: menuItems().filter(({ isOff }) => isOff),
    }).toEqual({ links: 2, tags: 0, find: 0, off: [] });
  },
);

const WHOLE = {
  title: "Sample Series 04 isn’t connected",
  body: "Its folder or drive may be disconnected.",
} as const;

for (const [device, , size] of DEVICES) {
  test(`announces the card once and lists its actions as full rows on ${device}`, async () => {
    const heard: string[] = [];
    await drawnFor(size);
    const screen = await render(SeriesNotConnectedCard, {
      ...WHOLE,
      isFinal: true,
      onFind: () => heard.push("find"),
      onCheckAgain: () => heard.push("check again"),
    });
    const card = screen.getByRole("status", { name: WHOLE.title });
    await expect.element(card).toBeVisible();
    const cardWidth = card.element().getBoundingClientRect().width;
    const rows = card.getByRole("button").elements();

    await card.getByRole("button", { name: "Find the folder" }).click();
    await card.getByRole("button", { name: "Check again" }).click();

    expect({
      announced: screen.getByRole("status").elements().length,
      rows: rows.map((row) => [
        row.textContent.trim(),
        row.getBoundingClientRect().width,
      ]),
      heard,
    }).toEqual({
      announced: 1,
      rows: [
        ["Find the folder", cardWidth],
        ["Check again", cardWidth],
      ],
      heard: ["find", "check again"],
    });
  });
}

test("keeps the card of a partly connected series quiet on an iPhone", async () => {
  await drawnFor(IPHONE);
  const screen = await render(SeriesNotConnectedCard, {
    title: "2 of 8 books aren’t connected",
    body: "They’re on a drive that isn’t connected.",
    isFinal: false,
    onFind: () => undefined,
  });

  await expect
    .element(screen.getByText("They’re on a drive that isn’t connected."))
    .toBeVisible();
  expect({
    announced: screen.getByRole("status").elements().length,
    actions: screen
      .getByRole("button")
      .elements()
      .map((button) => button.textContent.trim()),
  }).toEqual({ announced: 0, actions: ["Find the folder"] });
});
