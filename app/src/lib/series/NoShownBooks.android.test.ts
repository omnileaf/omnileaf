import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { BookSection } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import NoShownBooks from "./NoShownBooks.svelte";

const BOARD = {
  fill: "rgb(219, 229, 220)",
  edge: "0px",
  clearIcon: 20,
} as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function searchOnAndroidPhone(
  tab: BookSection | undefined,
  search = "harbour",
) {
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await render(NoShownBooks, {
    phone: "android",
    search,
    shown: search === "" ? "unread" : "all",
    tab,
    onClearSearch: () => undefined,
    onShowAll: () => undefined,
  });
}

test.each([
  ["chapters", "No chapter matches “harbour”."],
  ["volumes", "No volume matches “harbour”."],
  ["specials", "No special matches “harbour”."],
] as const)(
  "says no %s matches when searching that tab",
  async (tab, words) => {
    await searchOnAndroidPhone(tab);

    await expect.element(page.getByText(words)).toBeVisible();
  },
);

test("says no book in the series matches when it has no tabs", async () => {
  await searchOnAndroidPhone(undefined);

  await expect
    .element(page.getByText("No book in this series matches “harbour”."))
    .toBeVisible();
});

test("fills an Android phone's no-match box in the highest container, with a 20px clear icon", async () => {
  await searchOnAndroidPhone(undefined);
  const message = page.getByText(/matches/).element();
  const box = message.parentElement;
  const icon = page
    .getByRole("button", { name: "Clear the search" })
    .element()
    .querySelector("svg, [data-icon]");
  if (box === null || icon === null) {
    throw new Error("the box is not drawn");
  }

  expect({
    fill: getComputedStyle(box).backgroundColor,
    edge: getComputedStyle(box).borderTopWidth,
    clearIcon: icon.getBoundingClientRect().width,
  }).toEqual(BOARD);
});

test.each([
  ["harbour", "No book in this series matches “harbour”."],
  ["", "Every book in this series is read."],
])(
  "sets an Android phone's words for search %j in Material's 16px body type with 0.5px letter spacing",
  async (search, words) => {
    await searchOnAndroidPhone(undefined, search);
    const style = getComputedStyle(page.getByText(words).element());

    expect([
      style.fontSize,
      style.lineHeight,
      style.fontWeight,
      style.letterSpacing,
    ]).toEqual(["16px", "24px", "400", "0.5px"]);
  },
);
