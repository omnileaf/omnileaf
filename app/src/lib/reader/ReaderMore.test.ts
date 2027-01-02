import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { showFileLabel } from "#lib/page/show-file.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import ReaderTopBarHarness from "./ReaderTopBarHarness.svelte";

const PHONE = { width: 400, height: 800 };
const DESKTOP = { width: 1280, height: 800 };

async function openMore(
  platform: Platform,
  size: { width: number; height: number },
  onShowFile: (() => void) | undefined,
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(size.width, size.height);
  await render(ReaderTopBarHarness, { platform, onShowFile });
  await page
    .getByRole("button", { name: "More for Volume 2", exact: true })
    .click();
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

test("keeps the iPhone's More menu on the narrowest screen at the largest text", async () => {
  const narrow = { width: 320, height: 568 };
  document.documentElement.style.setProperty("--text-scale", "2");
  await openMore("ios", narrow, vi.fn());

  await expect
    .poll(() => {
      const menu = page.getByRole("menu").element().getBoundingClientRect();
      return menu.left >= 0 && menu.right <= narrow.width;
    })
    .toBe(true);
});

const LAYOUTS = [
  ["windows", DESKTOP, "menuitem"],
  ["macos", DESKTOP, "menuitem"],
  ["linux", DESKTOP, "menuitem"],
  ["ios", PHONE, "menuitem"],
  ["android", PHONE, "menuitem"],
] as const;

test.each(LAYOUTS)(
  "shows the book's file from %s's More",
  async (platform, size, role) => {
    const onShowFile = vi.fn();
    await openMore(platform, size, onShowFile);

    await page.getByRole(role, { name: showFileLabel(platform) }).click();

    expect(onShowFile).toHaveBeenCalledOnce();
  },
);

test("closes the Android phone More sheet once the file is shown", async () => {
  await openMore("android", PHONE, vi.fn());

  await page.getByRole("menuitem", { name: "Show the file" }).click();

  await expect
    .element(page.getByRole("menuitem", { name: "Show the file" }))
    .not.toBeInTheDocument();
});

test.each(LAYOUTS)(
  "leaves Show the file out of %s's More when the book is not in the library",
  async (platform, size) => {
    await openMore(platform, size, undefined);

    expect(page.getByText("Mark read").elements()).not.toHaveLength(0);
    expect(page.getByText(showFileLabel(platform)).elements()).toHaveLength(0);
  },
);

const ROWS = ["Mark read", "Start over", "Show the file"] as const;
const CLEAR = "rgba(0, 0, 0, 0)";

function backRow(): HTMLElement {
  const element = page
    .getByRole("menuitem", { name: "Back to the library" })
    .element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("More drew no way back");
  }
  return element;
}

function actionRow(name: string): HTMLElement {
  const element = page.getByRole("menuitem", { name }).element();
  if (!(element instanceof HTMLElement)) {
    throw new Error(`More drew no ${name} row`);
  }
  return element;
}

test("sets every Android phone More row in the board's 56px row with a 4px corner", async () => {
  await openMore("android", PHONE, vi.fn());

  const rows = [...ROWS.map(actionRow), backRow()].map((row) => {
    const style = getComputedStyle(row);
    return [
      style.paddingLeft,
      style.paddingRight,
      style.columnGap,
      style.minHeight,
      style.borderTopLeftRadius,
    ];
  });

  expect(rows).toEqual(
    Array(rows.length).fill(["16px", "24px", "16px", "56px", "4px"]),
  );
});

function focusedRow(): HTMLElement {
  const row = [...ROWS.map(actionRow), backRow()].find(
    (candidate) => candidate === document.activeElement,
  );
  if (row === undefined) {
    throw new Error("no More row has the keyboard focus");
  }
  return row;
}

test("leaves every Android phone More row clear at rest", async () => {
  await openMore("android", PHONE, vi.fn());

  const backgrounds = [...ROWS.map(actionRow), backRow()].map(
    (row) => getComputedStyle(row).backgroundColor,
  );

  expect(backgrounds).toEqual(Array(backgrounds.length).fill(CLEAR));
});

test("tints and rings the keyboard-focused Android phone More row", async () => {
  await openMore("android", PHONE, vi.fn());
  page.getByRole("menuitem").elements()[0]?.focus();

  await userEvent.keyboard("{ArrowDown}");

  const row = focusedRow();
  await expect
    .poll(() => getComputedStyle(row).backgroundColor)
    .toBe(resolvedColour("--native-color-row-pressed", "backgroundColor"));
  const style = getComputedStyle(row);
  expect([style.outlineStyle, style.outlineWidth, style.outlineColor]).toEqual([
    "solid",
    "2px",
    resolvedColour("--color-accent", "outlineColor"),
  ]);
});

const TITLE_BELOW_SHEET_TOP = 48;
const SHEET_INSET = 16;
const ROW_ICON = 20;
const BELOW_THE_LAST_ROW = 8;

function moreSheet(): DOMRect {
  return page.getByRole("dialog").element().getBoundingClientRect();
}

test("heads the Android phone More sheet 48px below its top, 16px in", async () => {
  await openMore("android", PHONE, vi.fn());

  const title = page.getByRole("heading").element().getBoundingClientRect();

  expect(title.top - moreSheet().top).toBeCloseTo(TITLE_BELOW_SHEET_TOP, 0);
  expect(title.left - moreSheet().left).toBeCloseTo(SHEET_INSET, 0);
});

test("draws the Android phone More rows' icons 20px and ends the sheet 8px under the last row", async () => {
  await openMore("android", PHONE, vi.fn());

  const icons = [...ROWS.map(actionRow), backRow()].map(
    (row) =>
      row.querySelector("[data-icon], svg")?.getBoundingClientRect().width,
  );

  expect(icons).toEqual(Array(icons.length).fill(ROW_ICON));
  await expect
    .poll(() => moreSheet().bottom - backRow().getBoundingClientRect().bottom)
    .toBeCloseTo(BELOW_THE_LAST_ROW, 0);
});

test("draws the Android phone More rows' icons in the muted ink, under ink labels", async () => {
  await openMore("android", PHONE, vi.fn());

  const rows = [...ROWS.map(actionRow), backRow()];
  const icons = rows.map((row) => {
    const icon = row.querySelector("[data-icon]");
    return icon === null ? undefined : getComputedStyle(icon).color;
  });

  expect(icons).toEqual(Array(rows.length).fill("rgb(88, 97, 90)"));
  expect(getComputedStyle(backRow()).color).toBe("rgb(44, 53, 46)");
});

test("keeps the iPhone's More as its menu", async () => {
  await openMore("ios", PHONE, vi.fn());

  expect(page.getByRole("dialog").elements()).toHaveLength(0);
});

test("announces the Android phone More sheet's actions as a menu named after the book", async () => {
  await openMore("android", PHONE, vi.fn());

  const menu = page.getByRole("menu", { name: "Volume 2" });

  await expect.element(menu).toBeVisible();
  expect(
    menu
      .getByRole("menuitem")
      .elements()
      .map((item) => item.textContent.trim()),
  ).toEqual([...ROWS, "Back to the library"]);
});

test("keeps the Android phone More menu's way back a link to the library", async () => {
  await openMore("android", PHONE, vi.fn());

  const back = page
    .getByRole("menuitem", { name: "Back to the library" })
    .element();

  expect([back.tagName, back.getAttribute("href")]).toEqual(["A", "/"]);
});

test("moves through the Android phone More menu with the arrow keys", async () => {
  await openMore("android", PHONE, vi.fn());
  const items = page.getByRole("menuitem").elements();
  const visited: (string | undefined)[] = [];
  items[0]?.focus();

  for (const key of ["{ArrowDown}", "{ArrowDown}", "{End}", "{Home}"]) {
    await userEvent.keyboard(key);
    visited.push(document.activeElement?.textContent.trim());
  }

  expect(visited).toEqual([
    "Start over",
    "Show the file",
    "Back to the library",
    "Mark read",
  ]);
});

function tabStops(): string[] {
  return page
    .getByRole("menuitem")
    .elements()
    .filter((item) => item instanceof HTMLElement && item.tabIndex === 0)
    .map((item) => item.textContent.trim());
}

test("makes the Android phone More menu one Tab stop, on its first item", async () => {
  await openMore("android", PHONE, vi.fn());

  expect(tabStops()).toEqual(["Mark read"]);
});

test("moves the Android phone More menu's Tab stop with the arrows and starts it again at the top when the sheet reopens", async () => {
  await openMore("android", PHONE, vi.fn());
  page.getByRole("menuitem").elements()[0]?.focus();

  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  const moved = tabStops();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await page
    .getByRole("button", { name: "More for Volume 2", exact: true })
    .click();

  expect([moved, tabStops()]).toEqual([["Show the file"], ["Mark read"]]);
});

test("insets the rule of an Android tablet's More menu as Android's menus do", async () => {
  await openMore("android", { width: 1280, height: 800 }, undefined);
  const menu = page.getByRole("menu").element();
  const rule = menu.querySelector("hr, [role=separator]");
  if (rule === null) {
    throw new Error("the More menu drew no rule");
  }

  const [around, drawn] = [
    menu.getBoundingClientRect(),
    rule.getBoundingClientRect(),
  ];

  expect(drawn.left - around.left).toBeCloseTo(16, 0);
  expect(around.right - drawn.right).toBeCloseTo(16, 0);
  expect(getComputedStyle(rule).marginBlock).toBe("4px");
  expect(getComputedStyle(rule).borderTopColor).toBe("rgb(171, 180, 172)");
});
