import type { Locator, Page, ViewportSize } from "@playwright/test";

import {
  boxOf,
  expect,
  framesPassed,
  isUncovered,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  expectReachable,
  keepNotch,
  SIDEWAYS_SIZES,
  UPRIGHT,
} from "./iphone-sideways.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const READING_LINE = 120;
const WORDS = "sample";

testOnlyInItsWebview("ios");
test.skip(({ hasTouch }) => !hasTouch, "an iPhone has a touch screen");
test.use({ backend: sampleLibraryOn("ios") });

interface Turn {
  readonly name: string;
  readonly from: ViewportSize;
  readonly to: ViewportSize;
}

const TURNS: readonly Turn[] = SIDEWAYS_SIZES.flatMap((sideways) => {
  const upright = { width: sideways.height, height: sideways.width };
  const size = `${String(sideways.width)} by ${String(sideways.height)}`;
  return [
    { name: `onto its side at ${size}`, from: upright, to: sideways },
    { name: `upright from ${size}`, from: sideways, to: upright },
  ];
});

function tiles(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

function more(page: Page): Locator {
  return page
    .getByRole("button", { name: /^More for/u })
    .filter({ visible: true })
    .first();
}

async function openAt(
  page: Page,
  path: string,
  size: ViewportSize,
): Promise<void> {
  await page.setViewportSize(size);
  await keepNotch(page);
  await serveSampleArt(page);
  await page.goto(path);
}

async function openLibrary(page: Page, size: ViewportSize): Promise<void> {
  await openAt(page, "/", size);
  await expect(tiles(page).first()).toBeVisible();
}

async function chooseInMenu(page: Page, entry: string): Promise<void> {
  await expect.poll(() => isUncovered(more(page))).toBe(true);
  await more(page).click();
  const menu = page.getByRole("menu");
  await settle(menu);
  await menu.getByRole("menuitem", { name: entry }).click();
}

async function scrollTo(page: Page, share: number): Promise<void> {
  const main = page.getByRole("main");
  await main.evaluate((screen, part) => {
    screen.scrollTop = (screen.scrollHeight - screen.clientHeight) * part;
  }, share);
  await framesPassed(page);
}

/** The entry of the page's list a reader looks at: the first that begins under the bar. */
async function entryInView(page: Page, entries: string): Promise<string> {
  return page.evaluate(
    ({ selector, line }) => {
      const found = [...document.querySelectorAll(selector)].find(
        (entry) =>
          entry.checkVisibility() &&
          entry.getBoundingClientRect().height > 0 &&
          entry.getBoundingClientRect().top >= line,
      );
      return found?.textContent.trim() ?? "";
    },
    { selector: entries, line: READING_LINE },
  );
}

async function expectInView(
  page: Page,
  entries: string,
  text: string,
): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        ({ selector, wanted }) =>
          [...document.querySelectorAll(selector)].some((entry) => {
            const { top, bottom } = entry.getBoundingClientRect();
            return (
              entry.textContent.trim() === wanted &&
              bottom > 0 &&
              top < innerHeight
            );
          }),
        { selector: entries, wanted: text },
      ),
    )
    .toBe(true);
}

interface ScrolledPage {
  readonly name: string;
  readonly path: string;
  readonly entries: string;
}

const SCROLLED: readonly ScrolledPage[] = [
  {
    name: "the library",
    path: "/",
    entries:
      "main [data-pager-page=chosen] [data-series-id], main [data-series-id]",
  },
  { name: "History", path: "/history", entries: "main li" },
  { name: "Settings", path: "/settings", entries: "main li" },
];

for (const { name, from, to } of TURNS) {
  test.describe(`turned ${name}`, { tag: "@native" }, () => {
    for (const { name: where, path, entries } of SCROLLED) {
      test(`keeps the place in ${where}`, async ({ page }) => {
        await openAt(page, path, from);
        await expect(
          page.locator(entries).filter({ visible: true }).first(),
        ).toBeVisible();
        await scrollTo(page, 0.5);
        const seen = await entryInView(page, entries);
        expect(seen).not.toBe("");

        await page.setViewportSize(to);
        await expectInView(page, entries, seen);

        await page.setViewportSize(from);
        await expectInView(page, entries, seen);
      });
    }

    test("keeps the place on a series' page", async ({ page }) => {
      await openLibrary(page, from);
      await tiles(page).first().getByRole("link").first().click();
      await page.waitForURL(/\/series\//u);
      const books = "main a[href*='/read/']";
      await expect(page.locator(books).first()).toBeAttached();
      await scrollTo(page, 0.6);
      const seen = await entryInView(page, books);
      expect(seen).not.toBe("");

      await page.setViewportSize(to);
      await expectInView(page, books, seen);

      await page.setViewportSize(from);
      await expectInView(page, books, seen);
    });

    test("keeps the picked series and their place", async ({ page }) => {
      await openLibrary(page, from);
      await chooseInMenu(page, "Select series");
      const boxes = page.getByRole("checkbox");
      await boxes.nth(1).click();
      await boxes.nth(2).click();
      await expect(page.getByText("2 selected")).toBeVisible();

      for (const size of [to, from]) {
        await page.setViewportSize(size);
        await expect(page.getByText("2 selected")).toBeVisible();
        await expect(boxes.nth(1)).toBeChecked();
        await expect(boxes.nth(2)).toBeChecked();
        await expect(boxes.nth(0)).not.toBeChecked();
        const actions = page.getByRole("group", { name: "Selected series" });
        await settle(actions);
        const { y, height } = await boxOf(actions);
        expect(y + height).toBeLessThanOrEqual(size.height);
      }
    });

    test("keeps the library's menu open and whole", async ({ page }) => {
      await openLibrary(page, from);
      await expect.poll(() => isUncovered(more(page))).toBe(true);
      await more(page).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();

      for (const size of [to, from]) {
        await page.setViewportSize(size);
        await expect(menu).toHaveCount(1);
        for (const entry of await menu.getByRole("menuitem").all()) {
          await expect(entry).toBeInViewport({ ratio: 1 });
        }
      }
    });

    test("keeps the sheet of an entry in History open", async ({ page }) => {
      await openAt(page, "/history", from);
      const entryMore = page
        .getByRole("main")
        .getByRole("listitem")
        .getByRole("button", { name: /^More/u })
        .first();
      await expect.poll(() => isUncovered(entryMore)).toBe(true);
      await entryMore.click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();

      for (const size of [to, from]) {
        await page.setViewportSize(size);
        await expect(sheet).toHaveCount(1);
        await settle(sheet);
        for (const button of await sheet.getByRole("button").all()) {
          await expectReachable(button);
        }
      }
    });

    for (const sheetName of ["Sort and filter", "View options"]) {
      test(`keeps ${sheetName} open`, async ({ page }) => {
        await openLibrary(page, from);
        await chooseInMenu(page, sheetName);
        const sheet = page.getByRole("dialog", { name: sheetName });
        await expect(sheet).toBeVisible();
        await settle(sheet);

        for (const size of [to, from]) {
          await page.setViewportSize(size);
          await expect(sheet).toBeVisible();
          await settle(sheet);
          await expect(page.getByRole("dialog")).toHaveCount(1);
          const { y, height } = await boxOf(sheet);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(Math.abs(y + height - size.height)).toBeLessThanOrEqual(1);
        }
      });
    }

    test("keeps the words typed in Search and what they found", async ({
      page,
    }) => {
      await openLibrary(page, from);
      await page
        .getByRole("main")
        .getByRole("link", { name: /^Search/u })
        .click();
      const field = page
        .getByRole("searchbox")
        .or(page.getByRole("combobox"))
        .filter({ visible: true })
        .first();
      await field.fill(WORDS);
      const found = page.locator("a[href^='/series/'], [role='option']");
      await expect(found.first()).toBeVisible();

      for (const size of [to, from]) {
        await page.setViewportSize(size);
        await expect(field).toHaveValue(WORDS);
        await expect(field).toBeFocused();
        await expect(found.first()).toBeVisible();
      }
    });

    test("keeps the words typed in a sheet", async ({ page }) => {
      await openLibrary(page, from);
      await chooseInMenu(page, "Select series");
      await page.getByRole("checkbox").first().click();
      const actions = page.getByRole("group", { name: "Selected series" });
      await settle(actions);
      await actions.getByRole("button", { name: "Categories" }).click();
      const field = page.getByRole("textbox", { name: "New category" });
      await field.fill(WORDS);

      for (const size of [to, from]) {
        await page.setViewportSize(size);
        await expect(field).toBeVisible();
        await expect(field).toHaveValue(WORDS);
      }
    });
  });
}

test(
  "goes back to the upright look once upright again",
  { tag: "@native" },
  async ({ page }) => {
    await openLibrary(page, UPRIGHT);
    const upright = await boxOf(page.getByRole("heading", { level: 1 }));

    await page.setViewportSize({ width: 844, height: 390 });
    await expect
      .poll(
        async () => (await boxOf(page.getByRole("heading", { level: 1 }))).y,
      )
      .toBeLessThan(upright.y);
    await page.setViewportSize(UPRIGHT);

    await expect
      .poll(async () => boxOf(page.getByRole("heading", { level: 1 })))
      .toEqual(upright);
  },
);
