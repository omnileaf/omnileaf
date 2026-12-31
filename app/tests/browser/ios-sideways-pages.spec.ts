import type { Locator, Page } from "@playwright/test";

import { brokenWords } from "./broken-words.ts";
import {
  accessibilityViolations,
  type Box,
  boxesOverlap,
  boxOf,
  expect,
  isUncovered,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import {
  expectClearOfHomeBar,
  expectReachable,
  keepNotch,
  NOTCH_SIDES,
  pressedUnderNotch,
  SIDEWAYS_SIZES,
} from "./iphone-sideways.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const TEXT_SCALES = [1, LARGEST_TEXT_SCALE];
const PART_PIXEL = 1;
const BOTH_SIDES = { left: 59, right: 59 };
const FOUND_ROWS = "a[href^='/series/'], [role='option']";
const HOME_BUTTON_PHONE_WIDTH = 667;

testOnlyInItsWebview("ios");
test.skip(({ hasTouch }) => !hasTouch, "an iPhone has a touch screen");
test.use({ backend: sampleLibraryOn("ios") });

function tabBar(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

function tiles(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

function title(page: Page, name: string): Locator {
  return page.getByRole("main").getByRole("heading", { level: 1, name });
}

async function openSettled(page: Page, path: string): Promise<void> {
  await serveSampleArt(page);
  await page.goto(path);
  await expect(page.getByRole("main")).toBeVisible();
}

async function openLibrary(page: Page): Promise<void> {
  await openSettled(page, "/");
  await expect(tiles(page).first()).toBeVisible();
}

async function openSeries(page: Page): Promise<void> {
  await openLibrary(page);
  await tiles(page).first().getByRole("link").first().click();
  await page.waitForURL(/\/series\//u);
  await expect(more(page)).toBeVisible();
}

async function openSearch(page: Page): Promise<void> {
  await openLibrary(page);
  await page
    .getByRole("main")
    .getByRole("link", { name: /^Search/u })
    .click();
  await expect(searchField(page)).toBeVisible();
}

function searchField(page: Page): Locator {
  return page
    .getByRole("searchbox")
    .or(page.getByRole("combobox"))
    .filter({ visible: true })
    .first();
}

function barButtons(page: Page): Promise<Box[]> {
  return page
    .locator("[data-title-bar] button, [data-title-bar] a")
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
}

/** The lower edge of the last of some controls once the page is scrolled to its end. */
function lowestAtEnd(page: Page, controls: string): Promise<number> {
  return page.getByRole("main").evaluate((main, wanted) => {
    main.scrollTop = main.scrollHeight;
    const bottoms = [...main.querySelectorAll(wanted)]
      .filter(
        (control) =>
          control.checkVisibility() && control.closest("[inert]") === null,
      )
      .map((control) => control.getBoundingClientRect().bottom);
    return Math.max(0, ...bottoms);
  }, controls);
}

function more(page: Page): Locator {
  return page
    .getByRole("button", { name: /^More for/u })
    .filter({ visible: true })
    .first();
}

async function openMenu(page: Page): Promise<Locator> {
  await expect.poll(() => isUncovered(more(page))).toBe(true);
  await more(page).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await settle(menu);
  return menu;
}

async function openFromMenu(page: Page, entry: string): Promise<Locator> {
  const menu = await openMenu(page);
  await expectReachable(menu.getByRole("menuitem", { name: entry }));
  await menu.getByRole("menuitem", { name: entry }).click();
  const sheet = page.getByRole("dialog", { name: entry });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function pick(page: Page): Promise<Locator> {
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Select series" }).click();
  await page.getByRole("checkbox").first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  const actions = page.getByRole("group", { name: "Selected series" });
  await settle(actions);
  return actions;
}

interface AppPage {
  readonly name: string;
  readonly open: (page: Page) => Promise<void>;
  readonly title?: string;
}

const PAGES: readonly AppPage[] = [
  { name: "Library", open: openLibrary, title: "Library" },
  { name: "a series' page", open: openSeries },
  {
    name: "Browse",
    open: (page) => openSettled(page, "/browse"),
    title: "Browse",
  },
  {
    name: "History",
    open: (page) => openSettled(page, "/history"),
    title: "History",
  },
  {
    name: "Settings",
    open: (page) => openSettled(page, "/settings"),
    title: "Settings",
  },
];

for (const size of SIDEWAYS_SIZES) {
  test.describe(
    `at ${String(size.width)} by ${String(size.height)}`,
    { tag: "@native" },
    () => {
      test.use({ viewport: size });

      for (const scale of TEXT_SCALES) {
        const percent = `${String(scale * 100)}% text`;

        for (const { name, open, title: heading } of PAGES) {
          test(`keeps the phone's form on ${name} at ${percent}`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await keepNotch(page);
            await open(page);

            const bar = tabBar(page);
            await expect(bar).toBeVisible();
            await expect(bar.getByRole("link")).toHaveCount(4);
            expect((await boxOf(bar)).y).toBeGreaterThan(size.height / 2);
            await expectClearOfHomeBar(bar);
            for (const tab of await bar.getByRole("link").all()) {
              expect(await brokenWords(tab)).toEqual([]);
            }
            if (heading !== undefined) {
              await expect(title(page, heading)).toBeInViewport({ ratio: 1 });
              const drawn = await boxOf(title(page, heading));
              for (const button of await barButtons(page)) {
                expect(boxesOverlap(drawn, button)).toBe(false);
              }
            }
            await expect
              .poll(() => pressedUnderNotch(page, BOTH_SIDES))
              .toEqual([]);
            expect(await sidewaysOverflow(page)).toEqual([]);

            const { y } = await boxOf(bar);
            await expect
              .poll(() => lowestAtEnd(page, "a, button"))
              .toBeLessThanOrEqual(y + PART_PIXEL);
          });
        }

        test(`keeps the phone's form while searching at ${percent}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await keepNotch(page);
          await openSearch(page);
          const field = searchField(page);
          await expectClearOfHomeBar(field);
          expect((await boxOf(field)).y).toBeGreaterThan(size.height / 2);

          await field.fill("sample");
          const found = page.locator(FOUND_ROWS);
          await expect(found.first()).toBeVisible();
          await expect
            .poll(() => pressedUnderNotch(page, BOTH_SIDES))
            .toEqual([]);
          expect(await sidewaysOverflow(page)).toEqual([]);
          const { y } = await boxOf(field);
          await expect
            .poll(() => lowestAtEnd(page, FOUND_ROWS))
            .toBeLessThanOrEqual(y);
        });

        test(`reaches every entry of the library's menu at ${percent}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await keepNotch(page);
          await openLibrary(page);

          const menu = await openMenu(page);

          const box = await boxOf(menu);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height).toBeLessThanOrEqual(size.height);
          expect(await pressedUnderNotch(page, BOTH_SIDES)).toEqual([]);
          for (const entry of await menu.getByRole("menuitem").all()) {
            await expectReachable(entry);
          }
          await expectClearOfHomeBar(menu.getByRole("menuitem").last());
        });

        for (const sheetName of ["Sort and filter", "View options"]) {
          test(`opens ${sheetName} as the phone's sheet at ${percent}`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await keepNotch(page);
            await openLibrary(page);

            const sheet = await openFromMenu(page, sheetName);

            const box = await boxOf(sheet);
            expect(box.y + box.height).toBeGreaterThanOrEqual(
              size.height - PART_PIXEL,
            );
            expect(await pressedUnderNotch(page, BOTH_SIDES)).toEqual([]);
            expect(await sidewaysOverflow(page)).toEqual([]);
            const controls = sheet.locator(
              ":is(button, input, [role=switch], [role=radio]):visible",
            );
            await expectReachable(controls.last());
            await expectClearOfHomeBar(controls.last());
          });
        }

        test(`sets the picking bars clear of the notch at ${percent}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await keepNotch(page);
          await openLibrary(page);

          const actions = await pick(page);

          await expectClearOfHomeBar(actions);
          expect(await pressedUnderNotch(page, BOTH_SIDES)).toEqual([]);
          for (const action of await actions.getByRole("button").all()) {
            expect(await isUncovered(action)).toBe(true);
          }
        });

        test(`draws the category chips' names whole at ${percent}`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await keepNotch(page);
          await openLibrary(page);
          const chip = page.getByRole("tab", { name: "Reading" });
          await expect(chip).toBeVisible();

          const cut = await chip.evaluate((tab) => {
            const text = document.createRange();
            text.selectNodeContents(tab);
            const { top, bottom } = text.getBoundingClientRect();
            const box = tab.getBoundingClientRect();
            return Math.max(box.top - top, bottom - box.bottom);
          });

          expect(cut).toBeLessThanOrEqual(0);
        });
      }

      for (const [side, insets] of Object.entries(NOTCH_SIDES)) {
        test(`keeps the library's controls clear of a notch on ${side}`, async ({
          page,
        }) => {
          await keepNotch(page, insets);
          await openLibrary(page);
          await expect.poll(() => pressedUnderNotch(page, insets)).toEqual([]);

          await openMenu(page);
          expect(await pressedUnderNotch(page, insets)).toEqual([]);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("menu")).toBeHidden();

          await pick(page);
          expect(await pressedUnderNotch(page, insets)).toEqual([]);
        });

        test(`keeps a series' controls clear of a notch on ${side}`, async ({
          page,
        }) => {
          await keepNotch(page, insets);
          await openSeries(page);

          await expect.poll(() => pressedUnderNotch(page, insets)).toEqual([]);
          await openMenu(page);
          expect(await pressedUnderNotch(page, insets)).toEqual([]);
        });
      }

      test("fits a whole cover with its name under the head", async ({
        page,
      }) => {
        if (size.width !== HOME_BUTTON_PHONE_WIDTH) {
          await keepNotch(page);
        }
        await openLibrary(page);

        const tile = await boxOf(tiles(page).first());

        expect(tile.y + tile.height).toBeLessThanOrEqual(
          viewportOf(page).height,
        );
        const bar = await boxOf(tabBar(page));
        expect(tile.x + tile.width).toBeLessThanOrEqual(bar.x);
      });

      test("folds the library's title into the bar on scrolling", async ({
        page,
      }) => {
        await keepNotch(page);
        await openLibrary(page);
        const bar = page.locator("[data-title-bar]");
        const folded = bar.getByText("Library", { exact: true });
        const large = await boxOf(title(page, "Library"));
        const button = await boxOf(more(page));
        expect(large.x + large.width).toBeLessThan(button.x);
        expect(large.y).toBeLessThan(button.y + button.height);
        await expect(folded).toHaveCSS("opacity", "0");

        await page.getByRole("main").evaluate((main) => {
          main.scrollTop = main.clientHeight / 2;
        });
        await expect(folded).toHaveCSS("opacity", "1");
        await expect.poll(() => isUncovered(more(page))).toBe(true);

        await page.getByRole("main").evaluate((main) => {
          main.scrollTop = 0;
        });
        await expect(folded).toHaveCSS("opacity", "0");
      });
    },
  );
}

for (const colorScheme of ["light", "dark"] as const) {
  test(
    `has no accessibility violations on its side in ${colorScheme}`,
    { tag: "@native" },
    async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: 844, height: 390 });
      await keepNotch(page);
      await openLibrary(page);

      expect(await accessibilityViolations(page)).toEqual([]);
    },
  );
}
