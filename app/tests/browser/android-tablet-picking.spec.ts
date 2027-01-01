import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  type Box,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  selectByLongPress,
  setTextScale,
  settle,
  sidewaysOverflow,
  targetOf,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const UPRIGHT = { width: 800, height: 1280 };
const SIDEWAYS = { width: 1280, height: 800 };
const FORMS = [
  { held: "upright", viewport: UPRIGHT, bar: 64, turned: SIDEWAYS },
  { held: "on its side", viewport: SIDEWAYS, bar: 56, turned: UPRIGHT },
] as const;
const THEMES = ["light", "dark"] as const;
const STATUS_BAR = 24;
const SYSTEM_BAR = 24;
const ACTION_ROW = 64;
const TOUCH_TARGET = 48;
const COVERS_UNDER_BAR = 8;
const MANY = 40;
const READ = 2;
const SCROLLED_PX = 120;
const SAME_PLACE_PX = 1;
const COUNT = "3 selected";
const BOOK_ACTIONS = ["Mark read", "Mark unread", "Bookmark", "Delete"];
const SERIES_ACTIONS = ["Categories and tags", "Mark as read", "Delete"];
const LIBRARY = sampleSeries(60);

const upTo = (count: number) =>
  Array.from({ length: count }, (_, index) => index + 1);

let shelf = new SectionShelf([]);

test.beforeEach(async ({ page, platform, isMobile }) => {
  test.skip(platform !== "android" || !isMobile, "Android tablets");
  shelf = new SectionShelf(volumes(...upTo(MANY)));
  await page.addInitScript(
    ([top, bottom]) => {
      document.addEventListener("DOMContentLoaded", () => {
        const { style } = document.documentElement;
        style.setProperty("--system-inset-top", `${String(top)}px`);
        style.setProperty("--system-inset-bottom", `${String(bottom)}px`);
      });
    },
    [STATUS_BAR, SYSTEM_BAR] as const,
  );
});

function end({ x, width }: Box): number {
  return x + width;
}

function bottom({ y, height }: Box): number {
  return y + height;
}

function middle({ x, y, width, height }: Box): { x: number; y: number } {
  return { x: x + width / 2, y: y + height / 2 };
}

function navigation(page: Page): Locator {
  return page.locator("[data-app-navigation]");
}

function main(page: Page): Locator {
  return page.getByRole("main");
}

function topBar(page: Page): Locator {
  return page.locator(
    "main [data-picking-bar]:has([aria-live]), main [data-page-toolbar]",
  );
}

function actions(page: Page): Locator {
  return page.getByRole("group", { name: /^Selected (?:books|series)$/u });
}

function cross(page: Page): Locator {
  return page.getByRole("button", {
    name: /^(?:Clear the selection|Cancel selecting)/u,
  });
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: /^(?:Volumes|Series)$/u });
}

function cover(page: Page, at: number): Locator {
  return covers(page).getByRole("listitem").nth(at);
}

function scrollPlace(page: Page): Promise<number> {
  return main(page).evaluate(({ scrollTop }) => scrollTop);
}

async function scrollBy(page: Page, amount: number): Promise<void> {
  await main(page).evaluate((element, by) => {
    element.scrollBy(0, by);
  }, amount);
}

async function openSeries(page: Page): Promise<void> {
  await page.goto("/");
  await page.goto(`/series/${SERIES_ID}`);
  await expect(covers(page).getByRole("listitem").first()).toBeVisible();
  await settle(page.locator("body"));
}

/** Picks three covers, each once the page stands still, as a click that finds its cover moving scrolls the page to it. */
async function pickCovers(page: Page): Promise<void> {
  await selectByLongPress(page, cover(page, 3));
  await settle(page.locator("body"));
  for (const at of [4, 5]) {
    await cover(page, at).getByRole("checkbox").click();
  }
  await expect(topBar(page).getByText(COUNT)).toBeVisible();
  await settle(page.locator("body"));
}

async function expectBarsBesideNavigation(
  page: Page,
  height: number,
): Promise<void> {
  const [beside, top, foot] = await Promise.all([
    boxOf(navigation(page)),
    boxOf(topBar(page)),
    boxOf(actions(page)),
  ]);
  const { width, height: windowHeight } = viewportOf(page);
  expect(top).toEqual({
    x: end(beside),
    y: 0,
    width: width - end(beside),
    height: height + STATUS_BAR,
  });
  expect(foot).toEqual({
    x: end(beside),
    y: windowHeight - ACTION_ROW - SYSTEM_BAR,
    width: width - end(beside),
    height: ACTION_ROW + SYSTEM_BAR,
  });
}

/** The names of the app's own moves under way, once every one is held where it starts. */
function moving(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.constructor === Animation)
      .map(({ id }) => id),
  );
}

async function expectActions(
  page: Page,
  names: readonly string[],
): Promise<void> {
  const buttons = actions(page).getByRole("button");
  await expect(buttons).toHaveCount(names.length);
  const foot = await boxOf(actions(page));
  for (const [index, name] of names.entries()) {
    const button = buttons.nth(index);
    await expect(button).toHaveAccessibleName(name);
    await expect(button).toHaveText("");
    expect(await targetOf(button)).toMatchObject({
      width: TOUCH_TARGET,
      height: TOUCH_TARGET,
    });
    expect(middle(await boxOf(button)).y).toBeCloseTo(
      foot.y + ACTION_ROW / 2,
      0,
    );
  }
  await expect(buttons.last()).toHaveCSS(
    "color",
    await tokenColour(page, "--native-color-on-button-destructive"),
  );
}

for (const { held, viewport, bar, turned } of FORMS) {
  test.describe(
    `picking a series' covers on an Android tablet ${held}`,
    { tag: "@native" },
    () => {
      test.use({
        viewport,
        backend: {
          ...DEFAULT_BACKEND,
          seriesOverview: (id) => shelf.backend().seriesOverview(id),
          seriesBooks: (id, listing, after) =>
            shelf.backend().seriesBooks(id, listing, after),
          markBooksUndoable: (books, mark) =>
            shelf.backend().markBooksUndoable(books, mark),
        },
      });

      test("puts the phone's two bars beside the main tabs, with no boxes on the covers", async ({
        page,
      }) => {
        await openSeries(page);

        await pickCovers(page);

        await expectBarsBesideNavigation(page, bar);
        await expectActions(page, BOOK_ACTIONS);
        await expect(
          topBar(page).getByRole("button", { name: "Select all" }),
        ).toHaveText("Select all");
        await expect(
          covers(page).locator("[data-slot=selection-mark]"),
        ).toHaveCount(0);
        await expect(cover(page, 3).getByRole("checkbox")).toBeChecked();
        await expect(cover(page, 2).getByRole("checkbox")).not.toBeChecked();
      });

      test("keeps the ticks of the read books while picking", async ({
        page,
      }) => {
        shelf = new SectionShelf(
          volumes(...upTo(MANY)).map((book, index) =>
            index < READ ? { ...book, reading: { state: "read" } } : book,
          ),
        );
        await openSeries(page);
        const ticks = covers(page).locator("[data-read-mark]");
        await expect(ticks).toHaveCount(READ);

        await pickCovers(page);

        await expect(ticks).toHaveCount(READ);
        for (const at of upTo(READ).map((position) => position - 1)) {
          await expect(
            cover(page, at).locator("[data-read-mark]"),
          ).toBeVisible();
        }
      });

      test("puts the cross where Back stood, which can't be reached meanwhile", async ({
        page,
      }) => {
        await openSeries(page);
        const back = page.locator("[data-back-link]");
        const stood = await boxOf(back);

        await pickCovers(page);

        const close = await boxOf(cross(page));
        expect(middle(close).x).toBe(middle(stood).x);
        expect([close.width, close.height]).toEqual([
          stood.width,
          stood.height,
        ]);
        expect(middle(close).y).toBe(STATUS_BAR + bar / 2);
        await expect(back).toBeHidden();
        await back.evaluate((link: HTMLElement) => {
          link.focus();
        });
        await expect(back).not.toBeFocused();
      });

      test("moves nothing on the page as picking starts and ends", async ({
        page,
      }) => {
        await openSeries(page);
        await scrollBy(page, SCROLLED_PX);
        const at = 5;
        const stood = await boxOf(cover(page, at));
        const scrolled = await scrollPlace(page);

        await pickCovers(page);
        const picking = await boxOf(cover(page, at));
        await cross(page).click();
        await expect(actions(page)).toHaveCount(0);
        const after = await boxOf(cover(page, at));

        for (const box of [picking, after]) {
          expect(Math.abs(box.y - stood.y)).toBeLessThan(SAME_PLACE_PX);
          expect(Math.abs(box.x - stood.x)).toBeLessThan(SAME_PLACE_PX);
          expect(Math.abs(box.height - stood.height)).toBeLessThan(
            SAME_PLACE_PX,
          );
        }
        expect(await scrollPlace(page)).toBe(scrolled);
      });

      test("keeps the picks and fits both bars once the tablet is turned", async ({
        page,
      }) => {
        await openSeries(page);
        await pickCovers(page);

        await page.setViewportSize(turned);

        const other = FORMS.find((form) => form.held !== held)?.bar ?? 0;
        await expect(async () => {
          await expectBarsBesideNavigation(page, other);
        }).toPass();
        await expect(topBar(page).getByText(COUNT)).toBeVisible();
        await expect(
          covers(page).getByRole("checkbox", { checked: true }),
        ).toHaveCount(3);
      });

      test("ends picking on Back, on Escape and with the last cover unpicked", async ({
        page,
      }) => {
        await openSeries(page);
        const url = page.url();

        for (const leave of [
          () => page.goBack(),
          () => page.keyboard.press("Escape"),
          async () => {
            for (const at of [3, 4, 5]) {
              await cover(page, at).getByRole("checkbox").click();
            }
          },
        ]) {
          await cover(page, 3).getByRole("link").first().waitFor();
          await pickCovers(page);
          await leave();
          await expect(actions(page)).toHaveCount(0);
          await expect(topBar(page)).toHaveCount(0);
          expect(page.url()).toBe(url);
        }
      });

      test("sets a notice above the docked bar", async ({ page }) => {
        await openSeries(page);
        await pickCovers(page);
        await actions(page).getByRole("button", { name: "Mark read" }).click();
        const notice = page.locator("[data-sonner-toast]");
        await expect(notice).toBeVisible();

        await pickCovers(page);

        await expect(async () => {
          const [said, foot] = await Promise.all([
            boxOf(notice),
            boxOf(actions(page)),
          ]);
          expect(bottom(said)).toBeLessThanOrEqual(foot.y);
        }).toPass();
      });

      test("slides the docked bar up beside tabs that stay, and down again", async ({
        page,
      }) => {
        await openSeries(page);
        const tabs = await boxOf(navigation(page));
        await holdScriptedAnimations(page);

        await selectByLongPress(page, cover(page, 3));
        await expect
          .poll(() => moving(page))
          .toEqual(expect.arrayContaining(["bar-slides-in", "count-fades-in"]));
        expect(await boxOf(navigation(page))).toEqual(tabs);

        await cross(page).click();
        const leaving = page.locator("[data-leaving-bar]");
        await expect(leaving).toHaveCount(1);
        const { x, width } = await boxOf(leaving);
        expect([x, x + width]).toEqual([end(tabs), viewport.width]);
        expect(await boxOf(navigation(page))).toEqual(tabs);
      });

      for (const colorScheme of THEMES) {
        test(`frames picked covers in the accent in the ${colorScheme} theme, and breaks no accessibility rule`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await openSeries(page);

          await pickCovers(page);

          const frame = await cover(page, 3)
            .getByRole("checkbox")
            .evaluate((element) => {
              const { backgroundColor, content } = getComputedStyle(
                element,
                "::before",
              );
              return { backgroundColor, isDrawn: content !== "none" };
            });
          expect(frame).toEqual({
            backgroundColor: await tokenColour(
              page,
              "--native-color-cover-accent",
            ),
            isDrawn: true,
          });
          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }

      test("keeps both bars whole at the largest text", async ({ page }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openSeries(page);
        await cover(page, 3).scrollIntoViewIfNeeded();

        await selectByLongPress(page, cover(page, 3));
        await settle(page.locator("body"));

        const shown = await boxOf(topBar(page));
        for (const part of [
          cross(page),
          topBar(page).getByText("1 selected"),
          topBar(page).getByRole("button", { name: "Select all" }),
        ]) {
          const box = await boxOf(part);
          expect(box.x).toBeGreaterThanOrEqual(shown.x);
          expect(end(box)).toBeLessThanOrEqual(end(shown));
          expect(bottom(box)).toBeLessThanOrEqual(bottom(shown));
        }
        await expectActions(page, BOOK_ACTIONS);
        expect(await sidewaysOverflow(page)).toEqual([]);
        expect(await accessibilityViolations(page)).toEqual([]);
      });

      test("says the count as it changes", async ({ page }) => {
        await openSeries(page);
        await pickCovers(page);

        const count = topBar(page).getByRole("heading", { name: COUNT });
        await expect(count).toHaveAttribute("aria-live", "polite");
        await topBar(page).getByRole("button", { name: "Select all" }).click();
        await expect(
          topBar(page).getByText(`${String(MANY)} selected`),
        ).toBeVisible();
      });

      test("puts the same bars over books listed in rows, which stay where they are", async ({
        page,
      }) => {
        shelf = new SectionShelf(chapters(...upTo(MANY)));
        await page.goto("/");
        await page.goto(`/series/${SERIES_ID}`);
        const books = page.locator("[data-place-rows]");
        const name = books.getByText("Chapter 5", { exact: true });
        await expect(name).toBeVisible();
        const stood = await boxOf(name);

        if (held === "upright") {
          await selectByLongPress(
            page,
            books
              .getByRole("listitem")
              .filter({ hasText: "Chapter 4" })
              .first(),
          );
        } else {
          await books.getByRole("checkbox", { name: /Chapter 4$/u }).click();
        }

        await expect(topBar(page).getByText("1 selected")).toBeVisible();
        await settle(page.locator("body"));
        await expectBarsBesideNavigation(page, bar);
        await expectActions(page, BOOK_ACTIONS);
        expect((await boxOf(name)).y).toBe(stood.y);
      });
    },
  );
}

test.describe(
  "picking a series' covers on an Android tablet on its side",
  { tag: "@native" },
  () => {
    test.use({
      viewport: SIDEWAYS,
      backend: sampleLibraryOn("android", { content: "designs" }),
    });

    test("hides none of the series' cover or of the card beside it", async ({
      page,
    }) => {
      await serveSampleArt(page);
      await page.goto("/");
      await covers(page)
        .getByRole("link", { name: /^Sample Series 04\b/u })
        .click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Sample Series 04" }),
      ).toBeVisible();
      await settle(main(page));

      await pickCovers(page);

      const head = await boxOf(topBar(page));
      const card = main(page)
        .getByRole("region")
        .filter({ has: page.getByRole("link", { name: /^Continue/u }) })
        .first();
      const picture = main(page).locator(".aspect-cover").first();
      for (const part of [picture, card]) {
        expect((await boxOf(part)).y).toBeGreaterThanOrEqual(bottom(head));
      }
      await expect(cross(page)).toBeVisible();
    });
  },
);

test.describe(
  "picking series in the Library on an Android tablet on its side",
  { tag: "@native" },
  () => {
    test.use({
      viewport: SIDEWAYS,
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: pagedSeries(() => LIBRARY),
        librarySeriesCount: () => LIBRARY.length,
        seriesLabels: () => ({
          keepsLabels: true,
          categories: [],
          tags: [],
          suggestedTags: [],
        }),
        markSeriesRead: () => null,
      },
    });

    async function openLibrary(page: Page): Promise<void> {
      await page.goto("/");
      await expect(cover(page, 0)).toBeVisible();
      await settle(page.locator("body"));
    }

    test("puts the phone's two bars over the whole page beside the sidebar", async ({
      page,
    }) => {
      await openLibrary(page);

      await pickCovers(page);

      await expectBarsBesideNavigation(page, 56);
      await expectActions(page, SERIES_ACTIONS);
      const buttons = topBar(page).getByRole("button");
      for (const [index, name] of [
        "Cancel selecting",
        "Select all",
        "Invert the selection",
      ].entries()) {
        await expect(buttons.nth(index)).toHaveAccessibleName(name);
        await expect(buttons.nth(index)).toHaveText("");
      }
      await expect(buttons).toHaveCount(3);
      for (const gone of [
        page.getByRole("button", { name: "Sort and filter" }),
        page.getByRole("button", { name: "More for the library" }),
        page.getByRole("tablist"),
      ]) {
        await expect(gone).toHaveCount(0);
      }
    });

    test("starts the covers 8px under the bar, the first row whole", async ({
      page,
    }) => {
      await openLibrary(page);

      await pickCovers(page);

      const [head, first] = await Promise.all([
        boxOf(topBar(page)),
        boxOf(cover(page, 0)),
      ]);
      expect(first.y - bottom(head)).toBeCloseTo(COVERS_UNDER_BAR, 0);
    });

    test("opens the one sheet of categories and tags", async ({ page }) => {
      await openLibrary(page);
      await pickCovers(page);

      await actions(page)
        .getByRole("button", { name: "Categories and tags" })
        .click();

      await expect(
        page.getByRole("dialog", { name: "Categories and tags" }),
      ).toBeVisible();
    });

    test("goes back to where the covers stood", async ({ page }) => {
      await openLibrary(page);
      await scrollBy(page, SCROLLED_PX);
      await settle(main(page));
      const at = await covers(page)
        .getByRole("listitem")
        .evaluateAll((all) =>
          all.findIndex((one) => one.getBoundingClientRect().top > 200),
        );
      const id = await cover(page, at).getAttribute("aria-posinset");
      const one = covers(page).locator(`[aria-posinset="${id ?? ""}"]`);
      const stood = await boxOf(one);

      await selectByLongPress(page, one);
      await settle(page.locator("body"));
      const picking = await boxOf(one);
      await cross(page).click();
      await settle(page.locator("body"));
      const after = await boxOf(one);

      expect(Math.abs(picking.y - stood.y)).toBeLessThan(SAME_PLACE_PX);
      expect(Math.abs(after.y - stood.y)).toBeLessThan(SAME_PLACE_PX);
    });

    test("sets a notice above the docked bar", async ({ page }) => {
      await openLibrary(page);
      await pickCovers(page);
      await actions(page).getByRole("button", { name: "Mark as read" }).click();
      const notice = page.locator("[data-sonner-toast]");
      await expect(notice).toBeVisible();

      await pickCovers(page);

      await expect(async () => {
        const [said, foot] = await Promise.all([
          boxOf(notice),
          boxOf(actions(page)),
        ]);
        expect(bottom(said)).toBeLessThanOrEqual(foot.y);
      }).toPass();
    });

    test("slides the docked bar up beside the sidebar, and down again", async ({
      page,
    }) => {
      await openLibrary(page);
      const tabs = await boxOf(navigation(page));
      await holdScriptedAnimations(page);

      await selectByLongPress(page, cover(page, 3));
      await expect
        .poll(() => moving(page))
        .toEqual(expect.arrayContaining(["bar-slides-in", "count-fades-in"]));

      await cross(page).click();
      const leaving = page.locator("[data-leaving-bar]");
      await expect(leaving).toHaveCount(1);
      const { x, width } = await boxOf(leaving);
      expect([x, x + width]).toEqual([end(tabs), SIDEWAYS.width]);
      expect(await boxOf(navigation(page))).toEqual(tabs);
    });

    for (const colorScheme of THEMES) {
      for (const textScale of [1, LARGEST_TEXT_SCALE]) {
        test(`keeps both bars whole at text scale ${String(textScale)} in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await setTextScale(page, textScale);
          await openLibrary(page);

          await pickCovers(page);

          await expectActions(page, SERIES_ACTIONS);
          const shown = await boxOf(topBar(page));
          const count = await boxOf(topBar(page).getByText(COUNT));
          expect(bottom(count)).toBeLessThanOrEqual(bottom(shown));
          expect(await sidewaysOverflow(page)).toEqual([]);
          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }
    }
  },
);
