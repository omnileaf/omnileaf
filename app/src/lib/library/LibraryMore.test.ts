import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import LibraryMore from "./LibraryMore.svelte";

let main: HTMLElement;

beforeEach(() => {
  main = document.createElement("main");
  document.body.appendChild(main);
});

afterEach(() => {
  main.remove();
});

test("renders native Icon on Android trigger", async () => {
  followCorePlatform("android");
  const screen = await render(LibraryMore, {
    keepsLabels: true,
    onSelect: () => {},
  });

  const icon = screen.container.querySelector('[data-icon="ellipsis"]');
  expect(icon).not.toBeNull();
});

const PHONE = { width: 390, height: 844 };
const ANDROID_MENU_ICON_SIZE = 20;
const ANDROID_OPEN_RADIUS = "8px";

async function openMenuOn(platform: "android" | "ios"): Promise<void> {
  followCorePlatform(platform);
  await page.viewport(PHONE.width, PHONE.height);
  await render(LibraryMore, { keepsLabels: true, onSelect: () => undefined });
  await page.getByRole("button", { name: "More for the library" }).click();
}

test("draws the menu's items with 20px Material icons on an Android phone", async () => {
  await openMenuOn("android");

  const icons = page
    .getByRole("menuitem")
    .elements()
    .map((item) => item.querySelector("[data-icon]"));

  expect(icons).toHaveLength(4);
  for (const icon of icons) {
    expect(icon?.getBoundingClientRect().width).toBe(ANDROID_MENU_ICON_SIZE);
  }
});

test("rounds the open More button to 8px on an Android phone", async () => {
  await openMenuOn("android");

  const trigger = page
    .getByRole("button", { name: "More for the library" })
    .element();

  await expect
    .poll(() => getComputedStyle(trigger).borderTopLeftRadius)
    .toBe(ANDROID_OPEN_RADIUS);
});

test("draws an iPhone's 17px symbols in the menu, 33px before the words", async () => {
  await openMenuOn("ios");

  const item = page.getByRole("menuitem").first().element();
  const icon = item.querySelector("[data-icon]")?.getBoundingClientRect();
  const words = document.createRange();
  const text = [...item.childNodes].find(
    (node) => node instanceof Text && node.data.trim() !== "",
  );
  words.selectNodeContents(text ?? item);

  expect(icon?.width).toBe(17);
  expect(
    Math.round(words.getBoundingClientRect().left - (icon?.left ?? 0)),
  ).toBe(33);
});

test("sets the menu at least 208 wide on an Android phone", async () => {
  await openMenuOn("android");

  const menu = page.getByRole("menu").element();

  expect(menu.getBoundingClientRect().width).toBeGreaterThanOrEqual(208);
});

test("lets the menu hug its items on an iPhone", async () => {
  await openMenuOn("ios");

  const menu = page.getByRole("menu").element();

  expect(menu.getBoundingClientRect().width).toBeLessThan(208);
});

const TABLET = { width: 768, height: 1024 };

const OPEN_TINT = {
  "light/none": "rgba(88, 97, 90, 0.1)",
  "dark/none": "rgba(164, 174, 165, 0.1)",
  "light/medium": "rgba(60, 69, 62, 0.1)",
  "dark/medium": "rgba(177, 187, 179, 0.1)",
  "light/high": "rgba(29, 38, 32, 0.1)",
  "dark/high": "rgba(222, 232, 223, 0.1)",
} as const;

type OpenTintMode = keyof typeof OPEN_TINT;

function openMoreLook(): { radius: string; fill: string; layer: string } {
  const style = getComputedStyle(
    page.getByRole("button", { name: "More for the library" }).element(),
  );
  return {
    radius: style.borderTopLeftRadius,
    fill: style.backgroundColor,
    layer: style.backgroundImage,
  };
}

test.each(Object.keys(OPEN_TINT) as OpenTintMode[])(
  "tints the open More button with its icon's pressed layer on an Android phone, %s",
  async (mode) => {
    const [theme, contrast] = mode.split("/") as [string, string];
    document.documentElement.dataset.theme = theme;
    if (contrast !== "none") {
      document.documentElement.dataset.contrast = contrast;
    }
    try {
      await openMenuOn("android");
      const tint = OPEN_TINT[mode];

      await expect.poll(openMoreLook).toEqual({
        radius: ANDROID_OPEN_RADIUS,
        fill: "rgba(0, 0, 0, 0)",
        layer: `linear-gradient(${tint}, ${tint})`,
      });
    } finally {
      delete document.documentElement.dataset.theme;
      delete document.documentElement.dataset.contrast;
    }
  },
);

async function closedThenOpenOn(
  platform: "android" | "ios",
  size: { readonly width: number; readonly height: number },
) {
  followCorePlatform(platform);
  await page.viewport(size.width, size.height);
  await render(LibraryMore, { keepsLabels: true, onSelect: () => undefined });
  const closed = openMoreLook();
  await page.getByRole("button", { name: "More for the library" }).click();
  await expect.element(page.getByRole("menu")).toBeVisible();
  return closed;
}

test("leaves the open More button untinted on an iPhone", async () => {
  const closed = await closedThenOpenOn("ios", PHONE);

  expect(openMoreLook()).toEqual(closed);
});

test("rounds and tints the open More button on an Android tablet as on the phone", async () => {
  document.documentElement.dataset.theme = "light";
  await closedThenOpenOn("android", TABLET);
  const tint = OPEN_TINT["light/none"];

  await expect.poll(openMoreLook).toEqual({
    radius: ANDROID_OPEN_RADIUS,
    fill: "rgba(0, 0, 0, 0)",
    layer: `linear-gradient(${tint}, ${tint})`,
  });
  delete document.documentElement.dataset.theme;
});

test("rules Sort and filter and View options off from the rest on an iPad", async () => {
  followCorePlatform("ios");
  await page.viewport(820, 1180);
  await render(LibraryMore, {
    keepsLabels: true,
    onSelect: () => undefined,
    folded: {
      filtersCount: 0,
      onSortAndFilter: () => undefined,
      onViewOptions: () => undefined,
    },
  });
  await page.getByRole("button", { name: "More for the library" }).click();

  const rows = page
    .getByRole("menu")
    .element()
    .querySelectorAll('[role="menuitem"], [role="separator"]');

  expect(
    [...rows].map((row) =>
      row.getAttribute("role") === "separator" ? "—" : row.textContent.trim(),
    ),
  ).toEqual([
    "Sort and filter",
    "View options",
    "—",
    "Select series",
    "Edit categories",
    "Manage tags",
    "—",
    "Library settings",
  ]);
});
