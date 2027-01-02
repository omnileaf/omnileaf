import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import {
  COVERS_PER_ROW,
  type CoversPerRow,
  DEFAULT_LIBRARY_VIEW,
  type LibraryDisplay,
} from "../../src/lib/ipc/bindings.ts";
import { type FakeBackend, fakeProtocolRoute } from "./fake-backend.ts";
import {
  APP_PAGES,
  appPageShown,
  expect,
  onPlatform,
  LARGEST_TEXT_SCALE,
  NOTHING_READ_THIS_WEEK,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  MEDIUM_MIN_WIDTH,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { BOOK_ID, readerBackend, servePages } from "./reader-book.ts";
import { isTabletSized } from "./reading-settings-tabs.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { foundByTitle } from "./found-series.ts";
import { headingSpill } from "./heading-spill.ts";
import { goToReturningStep, RETURNING_STEPS } from "./first-launch-steps.ts";
import { sampleLibraryOn } from "./screens.ts";

const PAGES = [
  ...APP_PAGES,
  "/settings/library/adult-content",
  "/settings/library/tabs",
  "/settings/library/tags",
  "/settings/advanced/animations",
  "/settings/storage",
  "/settings/privacy",
  "/settings/privacy/screenshot-mode",
] as const;
const PLATFORMS = ["ios", "android"] as const;
const SMALLEST_IPHONE_WAYS = [
  { width: 320, height: 568 },
  { width: 568, height: 320 },
];
const WORDS_BESIDE_AN_ICON = [
  "/settings/privacy/permissions",
  "/settings/general/language",
] as const;
const FIELD_BOX = '[data-slot="input-group"]';
const GLYPH_OVERSHOOT = 4;
const IPAD_LANDSCAPE = { width: 1180, height: 820 };
const PHONE_WIDTHS = [390, 360];
const PHONE_HEIGHT = 800;
const SUBPIXEL = 0.5;
const DISPLAYS: readonly LibraryDisplay[] = [
  "grid",
  "compact",
  "covers",
  "list",
];
const SERIES_IN_LIBRARY = 60;
const LIBRARY_WIDTHS = [390, 744, 840, 1024, 1200, 1280, 1440];
const LIBRARY_HEIGHT = 900;
const SWEEPING_SCREEN = "-tablet";
const LANGUAGES = ["en", "en-XA"] as const;
const COVERS_PER_ROW_CHOICES = {
  "the default covers per row": DEFAULT_LIBRARY_VIEW.coversPerRow,
  "the most covers per row": {
    phone: COVERS_PER_ROW.phone.most,
    tablet: COVERS_PER_ROW.tablet.most,
    desktop: COVERS_PER_ROW.desktop.most,
  },
  "the most covers per row that still show book counts": {
    phone: 3,
    tablet: 8,
    desktop: 8,
  },
} as const satisfies Record<string, CoversPerRow>;
const COVER_IMAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#7fcb9d"/></svg>`;
const FIRST_LAUNCH_STEPS = ["welcome", "home", "link", "choices", "ready"];
const IPAD_PRO_LANDSCAPE = { width: 1376, height: 1032 };
const TOUCH_TARGET_PX = 48;
const MESSAGES = { en: english, "en-XA": pseudo } as const;
const READ_AT_MS = Date.parse("2026-10-05T19:05:00.000Z");
const DAY_MS = 86_400_000;

type WireEntry = Awaited<
  ReturnType<FakeBackend["readingHistory"]>
>["entries"][number];

function historyEntry(
  number: number,
  reading: WireEntry["reading"],
): WireEntry {
  return {
    book: `0190a3e4-0000-8000-8000-00000000000${String(number)}`,
    bookTitle: `Sample Series 0${String(number)} v0${String(number)}`,
    kind: null,
    numbers: null,
    series: `0190a3e4-0000-8000-8001-00000000000${String(number)}`,
    seriesNumber: number,
    seriesTitle: `Sample Series 0${String(number)}`,
    position: number,
    cover: null,
    startedAtMs: READ_AT_MS - number * 60_000,
    utcOffsetMinutes: 0,
    readSeconds: 600,
    readTo:
      reading.state === "read"
        ? { state: "end" }
        : { state: "page", page: 14, pageCount: 30 },
    reading,
    day: { day: Math.floor(READ_AT_MS / DAY_MS), readSeconds: 1200 },
  };
}

const READ_ENTRIES = [
  historyEntry(1, { state: "started", page: 14 }),
  historyEntry(2, { state: "read" }),
];

function linkFits(page: Page): Promise<{ spills: boolean; height: number }[]> {
  return page
    .getByRole("main")
    .getByRole("link")
    .filter({ visible: true })
    .evaluateAll((links) =>
      links.map((link) => ({
        spills:
          link.scrollWidth > link.clientWidth ||
          link.scrollHeight > link.clientHeight,
        height: link.getBoundingClientRect().height,
      })),
    );
}

function textSpillingDown(page: Page): Promise<string[]> {
  return page.evaluate((overshoot) => {
    function fontOvershootBelowLine(text: Text, lineHeight: string): number {
      const range = document.createRange();
      range.selectNodeContents(text);
      const glyphHeight = range.getClientRects()[0]?.height ?? 0;
      const lineHeightPx = Number.parseFloat(lineHeight);
      return Number.isNaN(lineHeightPx)
        ? 0
        : Math.max(0, (glyphHeight - lineHeightPx) / 2);
    }

    const spilled: string[] = [];
    for (const element of document.querySelectorAll("body *")) {
      const style = getComputedStyle(element);
      if (
        element.clientWidth === 0 ||
        element.closest("[aria-hidden=true], [inert]") !== null ||
        style.textOverflow === "ellipsis" ||
        style.clipPath !== "none" ||
        style.webkitLineClamp !== "none"
      ) {
        continue;
      }
      const text = [...element.childNodes].find(
        (node): node is Text =>
          node instanceof Text && node.textContent.trim() !== "",
      );
      const isScroller = ["auto", "scroll"].includes(style.overflowY);
      if (
        text !== undefined &&
        !isScroller &&
        element.scrollHeight - element.clientHeight >
          overshoot + fontOvershootBelowLine(text, style.lineHeight)
      ) {
        spilled.push(element.outerHTML.slice(0, 140));
      }
    }
    return spilled;
  }, GLYPH_OVERSHOOT);
}

test.skip(
  ({ isMobile }) => !isMobile,
  "the system text size reaches phones and tablets",
);

function paintedOutside(container: Locator): Promise<string[]> {
  return container.evaluate((element, overshoot) => {
    const edge = element.getBoundingClientRect();
    return [...element.querySelectorAll("*")]
      .filter((part) => {
        const box = part.getBoundingClientRect();
        return (
          box.width > 0 &&
          (box.left < edge.left - overshoot ||
            box.right > edge.right + overshoot ||
            box.top < edge.top - overshoot ||
            box.bottom > edge.bottom + overshoot)
        );
      })
      .map((part) => part.outerHTML.slice(0, 120));
  }, SUBPIXEL);
}

test.describe("with the largest text on the smallest iPhone", () => {
  testOnlyInItsWebview("ios");
  test.use(onPlatform("ios"));

  for (const viewport of SMALLEST_IPHONE_WAYS) {
    for (const path of WORDS_BESIDE_AN_ICON) {
      test(`breaks a word longer than its row on ${path}, ${String(viewport.width)} wide`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.addInitScript(() => {
          window.localStorage.setItem("omnileaf.language", "en-XA");
        });
        await page.goto(path);
        await appPageShown(page);

        expect(await sidewaysOverflow(page, "body")).toEqual([]);
      });
    }
  }
});

for (const platform of PLATFORMS) {
  test.describe(`with the largest text on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use(onPlatform(platform));

    test.beforeEach(async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
    });

    async function expectNothingSpills(page: Page, where = ""): Promise<void> {
      expect(await sidewaysOverflow(page, "body"), where).toEqual([]);
      expect(await textSpillingDown(page), where).toEqual([]);
    }

    for (const path of PAGES) {
      for (const language of LANGUAGES) {
        test(`fits ${path} without spilling in ${language}`, async ({
          page,
        }) => {
          test.skip(
            language !== "en" && path.startsWith("/read/"),
            "the reader's problem buttons keep a long language's label on one line",
          );
          await page.addInitScript((chosen) => {
            window.localStorage.setItem("omnileaf.language", chosen);
          }, language);
          await page.goto(path);
          await appPageShown(page);

          await expectNothingSpills(page);
        });
      }

      test(`fits ${path} without spilling in an iPad's landscape window`, async ({
        page,
      }) => {
        await page.setViewportSize(IPAD_LANDSCAPE);
        await page.goto(path);
        await appPageShown(page);

        await expectNothingSpills(page);
      });
    }

    test.describe("with a book open", () => {
      test.use({ backend: readerBackend(onPlatform(platform).backend) });

      test("fits the reader's controls without spilling", async ({ page }) => {
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await expect(
          page.getByRole("group", {
            name:
              platform === "android" && isTabletSized(page)
                ? "Reader controls"
                : "Quick settings",
          }),
        ).toBeVisible();

        await expectNothingSpills(page);
      });
    });

    for (const display of DISPLAYS) {
      for (const [choice, coversPerRow] of Object.entries(
        COVERS_PER_ROW_CHOICES,
      )) {
        for (const language of LANGUAGES) {
          test.describe(`with series shown as ${display} at ${choice} in ${language}`, () => {
            test.use({
              backend: {
                ...onPlatform(platform).backend,
                librarySeries: pagedSeries(() =>
                  sampleSeries(SERIES_IN_LIBRARY).map((series, index) => ({
                    ...series,
                    cover: `thumb/v1/0190a3e4-0000-8000-8000-000000000001/${String(index + 1)}/1`,
                  })),
                ),
                librarySeriesCount: () => SERIES_IN_LIBRARY,
                libraryView: () => ({
                  ...DEFAULT_LIBRARY_VIEW,
                  display,
                  coversPerRow,
                }),
              },
            });

            test("fits the library without spilling at every width", async ({
              page,
            }, testInfo) => {
              test.skip(
                !testInfo.project.name.endsWith(SWEEPING_SCREEN),
                "each engine sweeps every width once, from a tablet",
              );
              await page.addInitScript((chosen) => {
                localStorage.setItem("omnileaf.language", chosen);
              }, language);
              await page.route(fakeProtocolRoute("omni"), (route) =>
                route.fulfill({
                  contentType: "image/svg+xml",
                  body: COVER_IMAGE,
                }),
              );
              await page.goto("/");
              await expect(
                page.getByText("Sample Series 0001").first(),
              ).toBeVisible();

              for (const width of LIBRARY_WIDTHS) {
                await page.setViewportSize({ width, height: LIBRARY_HEIGHT });

                await expectNothingSpills(page, `at ${String(width)}px`);
                expect(
                  await headingSpill(page.locator("main header").first()),
                  `at ${String(width)}px`,
                ).toBe(0);
              }
            });
          });
        }
      }
    }

    test("fits every filter typed into the search field without spilling", async ({
      page,
    }) => {
      await page.goto("/search");

      const main = page.getByRole("main");
      const name = "Search your library";
      await main
        .getByRole("combobox", { name })
        .or(main.getByRole("searchbox", { name }))
        .pressSequentially("unread started finished harbour");
      await expect(
        page.getByRole("button", { name: /^Remove the/ }),
      ).toHaveCount(3);

      expect(await sidewaysOverflow(page, FIELD_BOX)).toEqual([]);
      expect(await textSpillingDown(page)).toEqual([]);
    });

    test("keeps every filter in reach inside the search field as filters come and go", async ({
      page,
    }) => {
      const field = page.getByLabel("Search your library", { exact: true });
      const filters = page.getByRole("button", { name: /^Remove the/ });
      const expectEveryFilterInReach = async (
        names: readonly string[],
        when: string,
      ): Promise<void> => {
        await expect(filters, when).toHaveCount(names.length);
        await settle(page.getByRole("main"));
        expect(await sidewaysOverflow(page, FIELD_BOX), when).toEqual([]);
        expect(await textSpillingDown(page), when).toEqual([]);
        for (const name of names) {
          await page
            .getByRole("button", { name: `Remove the ${name} filter` })
            .click({ trial: true });
          await page.mouse.move(0, 0);
        }
      };
      await page.goto("/search");
      await field.pressSequentially("unread started finished harbour");
      await expectEveryFilterInReach(
        ["Unread", "Started", "Finished"],
        "as typed",
      );

      await page
        .getByRole("button", { name: "Remove the Unread filter" })
        .tap();
      await expectEveryFilterInReach(["Started", "Finished"], "one removed");

      await field.press("Home");
      await field.pressSequentially("unread ");
      await expectEveryFilterInReach(
        ["Started", "Finished", "Unread"],
        "one added again",
      );
      await expect(field).toHaveValue("harbour");
    });

    test("keeps every tab inside the floating bar on a 360 point iPhone", async ({
      page,
    }, testInfo) => {
      test.skip(platform !== "ios", "the floating bar is the iPhone's");
      test.skip(
        testInfo.project.name.endsWith(SWEEPING_SCREEN),
        "each engine checks a phone width once, from a phone",
      );
      await page.setViewportSize({ width: 360, height: PHONE_HEIGHT });
      await page.goto("/");
      const bar = page.getByRole("navigation", { name: "Main" });
      await expect(bar.getByRole("link")).toHaveCount(4);

      expect(await paintedOutside(bar)).toEqual([]);
    });

    test.describe("with search results", () => {
      test.use({
        backend: {
          ...onPlatform(platform).backend,
          librarySearch: () => ({
            series: foundByTitle(sampleSeries(3)),
            next: null,
          }),
          librarySearchCount: () => 3,
        },
      });

      for (const width of PHONE_WIDTHS) {
        test(`fits the search page at ${String(width)} points without spilling`, async ({
          page,
        }, testInfo) => {
          test.skip(
            testInfo.project.name.endsWith(SWEEPING_SCREEN),
            "each engine checks a phone width once, from a phone",
          );
          await page.setViewportSize({ width, height: PHONE_HEIGHT });
          await page.goto("/search?q=sample");
          await expect(
            page.locator('[aria-label="Series found"] > li').first(),
          ).toBeVisible();

          await expectNothingSpills(page);
        });
      }
    });

    test.describe("on a series' page", () => {
      const shelf = new FakeShelf([
        { state: "read" },
        { state: "started", page: 15 },
        { state: "notStarted" },
      ]);

      test.use({
        backend: {
          ...onPlatform(platform).backend,
          seriesOverview: (id) => shelf.backend().seriesOverview(id),
          seriesBooks: (id, listing, after) =>
            shelf.backend().seriesBooks(id, listing, after),
        },
      });

      for (const isPicking of [false, true]) {
        test(`fits a series' page without spilling${isPicking ? " while picking books" : ""}`, async ({
          page,
        }) => {
          await page.goto(`/series/${SERIES_ID}`);
          await expect(
            page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
          ).toBeVisible();
          if (isPicking) {
            await pickFirstBook(page);
          }

          await expectNothingSpills(page);
        });
      }

      test("keeps the selection toolbar's actions inside it on a 360 point iPhone", async ({
        page,
      }, testInfo) => {
        test.skip(platform !== "ios", "the floating toolbar is the iPhone's");
        test.skip(
          testInfo.project.name.endsWith(SWEEPING_SCREEN),
          "each engine checks a phone width once, from a phone",
        );
        await page.setViewportSize({ width: 360, height: PHONE_HEIGHT });
        await page.goto(`/series/${SERIES_ID}`);
        await expect(
          page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
        ).toBeVisible();

        await pickFirstBook(page);

        expect(
          await paintedOutside(
            page.getByRole("group", { name: "Selected books" }),
          ),
        ).toEqual([]);
      });

      async function pickFirstBook(page: Page): Promise<void> {
        const firstBook = page.getByRole("checkbox", {
          name: `Select ${shelf.titleOf(0)}`,
        });
        const more = page.getByRole("button", {
          name: `More for ${shelf.titleOf(0)}`,
        });
        await page
          .getByRole("heading", { level: 2, name: "3 books" })
          .scrollIntoViewIfNeeded();
        await expect(firstBook.or(more).first()).toBeVisible();
        if (await firstBook.isVisible()) {
          await firstBook.check();
        } else {
          await more.click();
          await panelAtRest(page);
          await page
            .getByRole("dialog")
            .getByRole("button", { name: "Select", exact: true })
            .or(
              page
                .getByRole("menu")
                .getByRole("menuitem", { name: "Select", exact: true }),
            )
            .click();
        }
      }
    });

    test.describe("in History with books read", () => {
      test.use({
        backend: {
          ...onPlatform(platform).backend,
          readingHistory: () => ({ entries: READ_ENTRIES, next: null }),
          readingWeek: () => ({ ...NOTHING_READ_THIS_WEEK, readSeconds: 1200 }),
        },
      });

      for (const [language, messages] of Object.entries(MESSAGES)) {
        test(`fits each session's link to its text and a finger in an iPad's widest landscape window in ${language}`, async ({
          page,
        }) => {
          await page.addInitScript((chosen) => {
            window.localStorage.setItem("omnileaf.language", chosen);
          }, language);
          await page.setViewportSize(IPAD_PRO_LANDSCAPE);
          await page.goto("/history");
          await expect(
            page.getByRole("heading", {
              level: 1,
              name: messages.history_title,
            }),
          ).toBeVisible();
          await expect(
            page.getByRole("main").getByRole("link").filter({ visible: true }),
          ).toHaveCount(READ_ENTRIES.length);
          await page.evaluate(() => document.fonts.ready);

          const fits = await linkFits(page);

          expect(fits.map(({ spills }) => spills)).toEqual(
            READ_ENTRIES.map(() => false),
          );
          for (const { height } of fits) {
            expect(height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
          }
          await expectNothingSpills(page);
        });
      }
    });

    test.describe("on first launch", () => {
      test.use({
        backend: {
          ...onPlatform(platform).backend,
          firstLaunchFinished: () => false,
        },
      });

      for (const [index, step] of FIRST_LAUNCH_STEPS.entries()) {
        test(`fits the ${step} step without spilling`, async ({ page }) => {
          await page.goto("/first-launch");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          for (let left = 0; left < index; left += 1) {
            await page
              .getByRole("main")
              .getByRole("button", {
                name: /^(Get started|Continue|Skip, I’ll add them later|Skip for now)$/,
              })
              .click();
            await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
          }

          await expectNothingSpills(page);
        });
      }
    });

    if (platform === "android") {
      test.describe("on the first launch of someone coming back", () => {
        test.use({
          backend: sampleLibraryOn(platform, {
            launch: "first",
            home: "backups",
          }),
        });

        for (const step of RETURNING_STEPS) {
          test(`fits the ${step} step without spilling`, async ({
            page,
            viewport,
          }) => {
            test.skip(
              (viewport?.width ?? 0) >= MEDIUM_MIN_WIDTH,
              "only an Android phone shows it",
            );
            await goToReturningStep(page, step);

            await expectNothingSpills(page);
          });
        }
      });
    }
  });
}
