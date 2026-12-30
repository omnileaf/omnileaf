import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { ReadMark, SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { book } from "./book-fixture.ts";
import BookSheet from "./BookSheet.svelte";

const STARTED = book(3, { state: "started", page: 14 });

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--system-inset-bottom");
  document.body.replaceChildren();
});

async function openSheet(
  shown: SeriesBook,
  heard: string[] = [],
): Promise<void> {
  await page.viewport(400, 800);
  followCorePlatform("android");
  await render(BookSheet, {
    book: shown,
    isOnPhone: true,
    onMark: (mark: ReadMark) => heard.push(`mark ${mark}`),
    onSelect: () => heard.push("select"),
    onShowFile: () => heard.push("show file"),
    onDelete: () => heard.push("delete"),
  });
  await page.getByRole("button", { name: `More for ${shown.title}` }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
}

function actionNames(): string[] {
  return [
    ...page.getByRole("dialog").element().querySelectorAll("a, button"),
  ].map((action) => action.textContent.trim());
}

test("offers Mark read and Mark unread for a started book", async () => {
  const heard: string[] = [];
  await openSheet(STARTED, heard);

  await page.getByRole("button", { name: "Mark unread" }).click();

  expect(heard).toEqual(["mark unread"]);
});

test("lists Show the file after Select and before Delete", async () => {
  await openSheet(STARTED);

  const names = actionNames();

  expect(names.slice(names.indexOf("Select"))).toEqual([
    "Select",
    "Show the file",
    "Delete",
  ]);
});

test("shows the file of a book that is there", async () => {
  const heard: string[] = [];
  await openSheet(STARTED, heard);

  await page.getByRole("button", { name: "Show the file" }).click();

  expect(heard).toEqual(["show file"]);
});

test("turns Show the file off for a book whose file isn't there", async () => {
  const heard: string[] = [];
  await openSheet({ ...STARTED, file: { kind: "notConnected" } }, heard);

  const showFile = page.getByRole("button", { name: "Show the file" });
  const element = showFile.element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("Show the file drew no element");
  }
  element.click();

  await expect.element(showFile).toHaveAttribute("aria-disabled", "true");
  expect(heard).toEqual([]);
});

async function openAwaySheet(heard: string[]): Promise<void> {
  await page.viewport(400, 800);
  followCorePlatform("android");
  const away: SeriesBook = { ...STARTED, file: { kind: "notConnected" } };
  await render(BookSheet, {
    book: away,
    isOnPhone: true,
    onMark: (mark: ReadMark) => heard.push(`mark ${mark}`),
    onSelect: () => heard.push("select"),
    onShowFile: () => heard.push("show file"),
    onDelete: () => heard.push("delete"),
    onFind: () => heard.push("find"),
  });
  await page.getByRole("button", { name: `More for ${away.title}` }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
}

function clickAnyway(name: string): void {
  const element = page
    .getByRole("dialog")
    .getByRole("button", { name })
    .element();
  if (!(element instanceof HTMLElement)) {
    throw new Error(`${name} drew no element`);
  }
  element.click();
}

test("puts Find the folder first for a book that isn't connected", async () => {
  const heard: string[] = [];
  await openAwaySheet(heard);

  const names = actionNames();
  await page.getByRole("button", { name: "Find the folder" }).click();

  expect({ first: names.find((name) => name !== ""), heard }).toEqual({
    first: "Find the folder",
    heard: ["find"],
  });
});

test("turns Continue reading, Show the file and Delete off for a book that isn't connected", async () => {
  const heard: string[] = [];
  await openAwaySheet(heard);

  for (const name of ["Continue reading", "Show the file", "Delete"]) {
    clickAnyway(name);
  }

  expect({
    off: ["Continue reading", "Show the file", "Delete"].map((name) =>
      page
        .getByRole("dialog")
        .getByRole("button", { name })
        .element()
        .getAttribute("aria-disabled"),
    ),
    heard,
  }).toEqual({ off: ["true", "true", "true"], heard: [] });
});

test("keeps marking a book that isn't connected", async () => {
  const heard: string[] = [];
  await openAwaySheet(heard);

  await page.getByRole("button", { name: "Mark unread" }).click();

  expect(heard).toEqual(["mark unread"]);
});

test("offers the same actions for a book that isn't connected on an Android tablet", async () => {
  await page.viewport(900, 800);
  followCorePlatform("android");
  const heard: string[] = [];
  const away: SeriesBook = { ...STARTED, file: { kind: "notConnected" } };
  await render(BookSheet, {
    book: away,
    isOnPhone: false,
    onMark: (mark: ReadMark) => heard.push(`mark ${mark}`),
    onSelect: () => heard.push("select"),
    onShowFile: () => heard.push("show file"),
    onDelete: () => heard.push("delete"),
    onFind: () => heard.push("find"),
  });
  await page.getByRole("button", { name: `More for ${away.title}` }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();

  const names = actionNames();
  await page.getByRole("button", { name: "Find the folder" }).click();

  expect({
    first: names.find((name) => name !== ""),
    marks: names.filter((name) => name.startsWith("Mark")),
    heard,
  }).toEqual({
    first: "Find the folder",
    marks: ["Mark read", "Mark unread"],
    heard: ["find"],
  });
});

const BOARD_SHEET = {
  titleBelowTop: 48,
  inset: 16,
  title: ["22px", "28px", "400"],
  icon: 20,
  labelStart: 52,
  ruleInset: 16,
  muted: "rgb(88, 97, 90)",
  moreEndInset: 12,
  gestureBar: 24,
  belowLastRow: 32,
} as const;

async function atRest(sheet: Element): Promise<void> {
  await Promise.all(sheet.getAnimations().map((slide) => slide.finished));
}

function boxOf(element: Element | null): DOMRect {
  if (element === null) {
    throw new Error("the element is not drawn");
  }
  return element.getBoundingClientRect();
}

test("heads an Android phone's book sheet as Material's, with the book's page of pages", async () => {
  await openSheet({ ...STARTED, pageCount: 192 });
  const sheet = page.getByRole("dialog").element();
  await atRest(sheet);
  const title = page.getByRole("heading", { name: STARTED.title }).element();
  const style = getComputedStyle(title);

  expect([style.fontSize, style.lineHeight, style.fontWeight]).toEqual(
    BOARD_SHEET.title,
  );
  expect(boxOf(title).top - boxOf(sheet).top).toBe(BOARD_SHEET.titleBelowTop);
  expect(boxOf(title).left).toBe(BOARD_SHEET.inset);
  expect(title.nextElementSibling?.textContent.trim()).toBe("Page 14 of 192");
});

test("draws an Android phone's book sheet rows with 20px muted icons and an inset rule", async () => {
  await openSheet(STARTED);
  const row = page.getByRole("button", { name: "Mark unread" }).element();
  const icon = row.querySelector("svg, [data-icon]");
  const label = row.querySelector("[data-slot=item-title]");
  const rule = page.getByRole("dialog").element().querySelector("hr");

  expect([
    boxOf(icon).width,
    getComputedStyle(row.querySelector("svg, [data-icon]") ?? row).color,
  ]).toEqual([BOARD_SHEET.icon, BOARD_SHEET.muted]);
  expect(boxOf(label).left).toBe(BOARD_SHEET.labelStart);
  expect(boxOf(rule).left).toBe(BOARD_SHEET.ruleInset);
  expect(boxOf(rule).right).toBe(400 - BOARD_SHEET.ruleInset);
});

test("sets an Android phone's book More button 12px in from the end, muted", async () => {
  await page.viewport(400, 800);
  followCorePlatform("android");
  await render(BookSheet, {
    book: STARTED,
    isOnPhone: true,
    onMark: () => undefined,
    onSelect: () => undefined,
  });
  const more = page
    .getByRole("button", { name: `More for ${STARTED.title}` })
    .element();

  expect(getComputedStyle(more).color).toBe(BOARD_SHEET.muted);
  expect(getComputedStyle(more).marginInlineEnd).toBe(
    `${String(BOARD_SHEET.moreEndInset)}px`,
  );
});

test("ends an Android phone's book sheet 8px below its last row, above the gesture bar", async () => {
  document.documentElement.style.setProperty(
    "--system-inset-bottom",
    `${String(BOARD_SHEET.gestureBar)}px`,
  );
  await openSheet(STARTED);
  const sheet = page.getByRole("dialog").element();
  const last = page.getByRole("button", { name: "Delete" }).element();

  await expect
    .poll(() => boxOf(sheet).bottom - boxOf(last).bottom)
    .toBe(BOARD_SHEET.belowLastRow);
});

test("greys the icons of the actions a book that isn't connected turns off, as their words", async () => {
  await openAwaySheet([]);

  const colours = ["Continue reading", "Show the file", "Delete"].map(
    (name) => {
      const row = page
        .getByRole("dialog")
        .getByRole("button", { name })
        .element();
      const icon = row.querySelector("svg, [data-icon]");
      const words = row.querySelector("[data-slot=item-title]");
      if (icon === null || words === null) {
        throw new Error(`${name} has no icon or words`);
      }
      return [getComputedStyle(icon).color, getComputedStyle(words).color];
    },
  );

  expect(colours.map(([icon, words]) => icon === words)).toEqual([
    true,
    true,
    true,
  ]);
  expect(colours[0]?.[0]).not.toBe(BOARD_SHEET.muted);
});
