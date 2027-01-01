import { isDeepStrictEqual } from "node:util";

import type { Locator, Page, TestInfo } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  boxOf,
  expect,
  framesPassed,
  hasPhoneForm,
  onPlatform,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { headingSpill } from "./heading-spill.ts";
import { foldsIntoMore, openSortAndFilter } from "./library-controls.ts";
import { listenForPageErrors } from "./page-errors.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const WIDTHS = [
  320, 360, 390, 430, 599, 600, 768, 839, 840, 1024, 1199, 1200, 1280, 1920,
];
const HEIGHT = 900;
const PHONE_WIDTHS = [360, 375, 390, 430];
const RESIZE_SWEEP = Array.from({ length: 41 }, (_, step) => 800 + step * 16);
const TABLET_WIDTH = 840;
const FILTERED_COUNT = 7;
const LARGEST_TEXT = ":root { --text-scale: 2 !important; }";
const LARGER_TEXT = ":root { --text-scale: 1.3 !important; }";
const CROWDED_WIDTH = 1240;
const LARGEST_TEXT_WIDTHS = [360, 375, 390, 430];
const LARGEST_TEXT_WIDE_WIDTHS = [840, 1024, 1200];
const PLATFORMS = ["ios", "android", "linux"] as const;
const LANGUAGES = { en: english, "en-XA": pseudo } as const;
const SCREENSHOT_MODE = ["on", "off"] as const;
const LIBRARIES = ["empty", "filled"] as const;
const SERIES_COUNT = 12_345;
const SERIES_COUNT_SHOWN = /12\D?345/;
const MIN_GAP = 2;

type Platform = (typeof PLATFORMS)[number];
type Library = (typeof LIBRARIES)[number];
type Box = Awaited<ReturnType<typeof boxOf>>;

const SWEEPING_SCREEN = {
  ios: "phone",
  android: "phone",
  linux: "desktop",
} as const satisfies Record<Platform, string>;

function backendFor(platform: Platform, library: Library): FakeBackend {
  const { backend } = onPlatform(platform);
  if (library === "empty") {
    return backend;
  }
  return {
    ...backend,
    librarySeries: pagedSeries(() => sampleSeries(12)),
    librarySeriesCount: () => SERIES_COUNT,
    libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, showsItemCounts: true }),
  };
}

function headingOf(page: Page): Locator {
  return page
    .getByRole("main")
    .locator("header")
    .filter({ has: page.getByRole("heading", { level: 1 }) });
}

const PHONE_CONTROLS = 4;
const IPHONE_CONTROLS = 2;
const DESKTOP_CONTROLS = 3;

function phoneControlsOn(platform: Platform): number {
  return platform === "ios" ? IPHONE_CONTROLS : PHONE_CONTROLS;
}

function controlsShownOn(testInfo: TestInfo, platform: Platform): number {
  return testInfo.project.name.endsWith("desktop")
    ? DESKTOP_CONTROLS
    : phoneControlsOn(platform);
}

function buttonHolderOf(page: Page): Locator {
  return page
    .getByRole("main")
    .locator("header:has(h1), [data-title-bar]")
    .filter({ has: page.getByRole("button") });
}

function controlsOf(heading: Locator): Locator {
  return heading
    .getByRole("button")
    .or(heading.getByRole("link"))
    .or(heading.getByRole("searchbox"));
}

function searchEntryIn(scope: Locator): Locator {
  return scope
    .getByRole("searchbox", { name: english.search_field })
    .or(scope.getByRole("link", { name: english.search_open }));
}

function countOf(page: Page): Locator {
  return headingOf(page).locator("p", { hasText: SERIES_COUNT_SHOWN }).first();
}

function centreOf(box: Box): number {
  return box.y + box.height / 2;
}

function isOnRowOf(box: Box, row: Box): boolean {
  const middle = centreOf(box);
  return middle > row.y && middle < row.y + row.height;
}

async function openAt(
  page: Page,
  width: number,
  screenshotMode: (typeof SCREENSHOT_MODE)[number],
): Promise<void> {
  await page.setViewportSize({ width, height: HEIGHT });
  await page.addInitScript((screenshotMode) => {
    if (screenshotMode === "on") {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    }
  }, screenshotMode);
  await page.goto("/");
}

interface HeadingParts {
  readonly title: Box;
  readonly count: Box | undefined;
  readonly label: Box | undefined;
  readonly controls: readonly (readonly [string, Box])[];
}

async function measureHeadingThenLetItRefit(
  page: Page,
  messages: typeof english,
): Promise<HeadingParts> {
  const heading = headingOf(page);
  const parts = heading
    .getByRole("heading", { level: 1 })
    .or(countOf(page))
    .or(heading.getByText(messages.screenshot_mode_title, { exact: true }))
    .or(controlsOf(buttonHolderOf(page)));
  const measured = await parts.evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const kind = element.matches("h1")
        ? "title"
        : element.matches("p")
          ? "count"
          : element.matches("button, a, input")
            ? "control"
            : "label";
      const name =
        element.getAttribute("aria-label") ?? element.textContent.trim();
      return { kind, name, box: { x, y, width, height } };
    }),
  );
  await framesPassed(page);
  const boxOfKind = (kind: string): Box | undefined =>
    measured.find((part) => part.kind === kind)?.box;
  const title = boxOfKind("title");
  if (title === undefined) {
    throw new Error("the heading has no title");
  }
  return {
    title,
    count: boxOfKind("count"),
    label: boxOfKind("label"),
    controls: measured
      .filter((part) => part.kind === "control")
      .map((part) => [part.name, part.box] as const),
  };
}

async function settledHeading(
  page: Page,
  messages: typeof english = english,
): Promise<HeadingParts> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(
    headingOf(page).getByRole("heading", { level: 1 }),
  ).toBeVisible();
  let measured = await measureHeadingThenLetItRefit(page, messages);
  await expect
    .poll(
      async () => {
        const again = await measureHeadingThenLetItRefit(page, messages);
        const isSettled = isDeepStrictEqual(again, measured);
        measured = again;
        return isSettled;
      },
      { message: "the heading settles" },
    )
    .toBe(true);
  return measured;
}

function linesOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set(
      [...range.getClientRects()].map((rect) => Math.round(rect.top)),
    ).size;
  });
}

function isCrowded(a: Box, b: Box): boolean {
  const apartSideways =
    a.x + a.width + MIN_GAP <= b.x || b.x + b.width + MIN_GAP <= a.x;
  const apartUpAndDown =
    a.y + a.height + MIN_GAP <= b.y || b.y + b.height + MIN_GAP <= a.y;
  return !apartSideways && !apartUpAndDown;
}

function crowdedParts({
  title,
  count,
  label,
  controls,
}: HeadingParts): string[] {
  const texts: (readonly [string, Box])[] = [["title", title]];
  if (count !== undefined) {
    texts.push(["count", count]);
  }
  const others = [...controls];
  if (label !== undefined) {
    others.push(["Screenshot mode label", label]);
  }
  return texts.flatMap(([textName, text]) =>
    others
      .filter(([, other]) => isCrowded(text, other))
      .map(([otherName]) => `${textName} / ${otherName}`),
  );
}

for (const platform of PLATFORMS) {
  for (const [language, messages] of Object.entries(LANGUAGES)) {
    for (const screenshotMode of SCREENSHOT_MODE) {
      for (const library of LIBRARIES) {
        test.describe(`${platform} in ${language}, Screenshot mode ${screenshotMode}, ${library} library`, () => {
          testOnlyInItsWebview(platform);
          test.use({ backend: backendFor(platform, library) });

          test("keeps the title and count clear of the heading's buttons at every width", async ({
            page,
          }, testInfo) => {
            test.skip(
              !testInfo.project.name.endsWith(SWEEPING_SCREEN[platform]),
              "each platform sweeps every width once per engine it ships in, from the screen it runs on",
            );
            await page.addInitScript(
              ({ language, screenshotMode }) => {
                localStorage.setItem("omnileaf.language", language);
                if (screenshotMode === "on") {
                  localStorage.setItem(
                    "omnileaf.screenshotMode",
                    JSON.stringify({ activity: { kind: "on" } }),
                  );
                }
              },
              { language, screenshotMode },
            );
            await page.goto("/");
            await expect(controlsOf(buttonHolderOf(page))).toHaveCount(
              library === "empty" ? 0 : controlsShownOn(testInfo, platform),
            );
            if (library === "filled") {
              await expect(countOf(page)).toBeVisible();
            }

            for (const width of WIDTHS) {
              await page.setViewportSize({ width, height: HEIGHT });

              const parts = await settledHeading(page, messages);

              expect(
                {
                  crowded: crowdedParts(parts),
                  hasCount: parts.count !== undefined,
                  hasLabel: parts.label !== undefined,
                },
                `at ${String(width)}px`,
              ).toEqual({
                crowded: [],
                hasCount: library === "filled",
                hasLabel: screenshotMode === "on",
              });
              expect(
                await sidewaysOverflow(page),
                `at ${String(width)}px`,
              ).toEqual([]);
            }
          });
        });
      }
    }
  }
}

function isStackedUnder(
  buttons: readonly Box[],
  title: Box,
  count: Box | undefined,
): boolean {
  const [first] = buttons;
  return (
    first !== undefined &&
    buttons.every(
      (button) =>
        isOnRowOf(button, first) && button.y >= title.y + title.height,
    ) &&
    (count === undefined || count.y >= first.y + first.height)
  );
}

for (const platform of PLATFORMS) {
  for (const screenshotMode of SCREENSHOT_MODE) {
    for (const library of LIBRARIES) {
      test.describe(`the heading on a ${platform} phone, Screenshot mode ${screenshotMode}, ${library} library`, () => {
        testOnlyInItsWebview(platform);
        test.use({ backend: backendFor(platform, library) });

        for (const width of PHONE_WIDTHS) {
          test(`keeps the buttons on the title's row, or above a phone's large title, and moves the count and label under it at ${String(width)}px`, async ({
            page,
          }, testInfo) => {
            test.skip(
              !testInfo.project.name.endsWith("phone"),
              "phone widths only",
            );
            await openAt(page, width, screenshotMode);
            await expect(controlsOf(buttonHolderOf(page))).toHaveCount(
              library === "empty" ? 0 : phoneControlsOn(platform),
            );

            const parts = await settledHeading(page);
            const { title, count, label } = parts;
            const buttons = parts.controls.map(([, box]) => box);

            expect([count !== undefined, label !== undefined]).toEqual([
              library === "filled",
              screenshotMode === "on",
            ]);
            const isOnTitleRow = buttons.every((button) =>
              isOnRowOf(button, title),
            );
            const isNarrowDesktopWindow =
              platform === "linux" && isStackedUnder(buttons, title, count);
            const isAboveLargeTitle =
              (platform === "ios" || platform === "android") &&
              buttons.every((button) => button.y + button.height <= title.y);
            expect(
              isOnTitleRow || isNarrowDesktopWindow || isAboveLargeTitle,
            ).toBe(true);
            const underTitle = title.y + title.height;
            if (count !== undefined) {
              expect(count.y).toBeGreaterThanOrEqual(underTitle);
            }
            if (label !== undefined) {
              expect(label.y).toBeGreaterThanOrEqual(underTitle);
            }
            if (count !== undefined && label !== undefined) {
              expect(isOnRowOf(label, count)).toBe(true);
              expect(label.x).toBeGreaterThan(count.x + count.width);
            }
            expect(crowdedParts(parts)).toEqual([]);
            expect(await sidewaysOverflow(page)).toEqual([]);
          });
        }
      });
    }
  }
}

for (const platform of PLATFORMS) {
  test.describe(`the heading on a ${platform} phone in a longer language`, () => {
    test.use({ backend: backendFor(platform, "filled") });

    test("keeps the title whole at 360px, without crowding or overflow", async ({
      page,
    }, testInfo) => {
      test.skip(!testInfo.project.name.endsWith("phone"), "phone widths only");
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.language", "en-XA");
      });
      await openAt(page, 360, "off");
      await expect(countOf(page)).toBeVisible();

      const parts = await settledHeading(page, pseudo);

      expect(
        await linesOf(headingOf(page).getByRole("heading", { level: 1 })),
      ).toBe(1);
      expect(crowdedParts(parts)).toEqual([]);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
}

test.describe("the heading at the largest text size on an ios phone", () => {
  test.use({ backend: backendFor("ios", "filled") });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript((css) => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = css;
        document.head.append(style);
      });
    }, LARGEST_TEXT);
  });

  for (const width of LARGEST_TEXT_WIDTHS) {
    test(`keeps the large title whole under the buttons at ${String(width)}px`, async ({
      page,
    }, testInfo) => {
      test.skip(!testInfo.project.name.endsWith("phone"), "phone widths only");
      await openAt(page, width, "off");
      await expect(countOf(page)).toBeVisible();
      const title = headingOf(page).getByRole("heading", { level: 1 });

      const parts = await settledHeading(page);

      expect(await linesOf(title)).toBe(1);
      expect(parts.controls).toHaveLength(IPHONE_CONTROLS);
      for (const [, button] of parts.controls) {
        expect(button.y + button.height).toBeLessThanOrEqual(parts.title.y);
      }
      expect(crowdedParts(parts)).toEqual([]);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  }
});

for (const platform of PLATFORMS) {
  test.describe(`the heading at the largest text size in a longer language with Screenshot mode on, wide on ${platform}`, () => {
    test.use({ backend: backendFor(platform, "filled") });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((css) => {
        localStorage.setItem("omnileaf.language", "en-XA");
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent = css;
          document.head.append(style);
        });
      }, LARGEST_TEXT);
    });

    for (const width of LARGEST_TEXT_WIDE_WIDTHS) {
      test(`keeps the title whole and nothing spilling sideways at ${String(width)}px`, async ({
        page,
      }, testInfo) => {
        test.skip(
          !testInfo.project.name.endsWith(SWEEPING_SCREEN[platform]),
          "each engine checks the width once, from the screen the platform runs on",
        );
        await openAt(page, width, "on");
        await expect(countOf(page)).toBeVisible();
        const title = headingOf(page).getByRole("heading", { level: 1 });

        const parts = await settledHeading(page, pseudo);

        expect(await headingSpill(headingOf(page))).toBe(0);
        expect(await linesOf(title)).toBe(1);
        expect(crowdedParts(parts)).toEqual([]);
      });
    }

    for (const { planted, css } of [
      { planted: "two pixels past", css: "margin-inline-end: -2px" },
      { planted: "wider than", css: "min-inline-size: 200vw" },
    ]) {
      test(`tells a button ${planted} the heading`, async ({
        page,
      }, testInfo) => {
        test.skip(
          platform === "ios" ||
            !testInfo.project.name.endsWith(SWEEPING_SCREEN[platform]),
          "each engine checks a heading that holds its buttons once",
        );
        await openAt(page, CROWDED_WIDTH, "off");
        await expect(countOf(page)).toBeVisible();
        const heading = headingOf(page);
        await expect.poll(() => headingSpill(heading)).toBe(0);

        await heading
          .getByRole("button")
          .last()
          .evaluate((button, style) => {
            button.style.cssText += `;${style}`;
          }, css);

        await expect.poll(() => headingSpill(heading)).toBeGreaterThan(0);
      });
    }
  });
}

test.describe("the heading as a filter changes the count", () => {
  test.use({
    backend: {
      ...backendFor("ios", "filled"),
      librarySeriesCount: (filter) =>
        filter.started === "hide" ? FILTERED_COUNT : SERIES_COUNT,
    },
  });

  for (const width of PHONE_WIDTHS) {
    test(`keeps its rows when the count shrinks from five digits to one at ${String(width)}px`, async ({
      page,
    }, testInfo) => {
      test.skip(!testInfo.project.name.endsWith("phone"), "phone widths only");
      await openAt(page, width, "off");
      await expect(countOf(page)).toBeVisible();
      const before = await settledHeading(page);

      await openSortAndFilter(page);
      const panel = page.getByRole("dialog", { name: "Sort and filter" });
      await settle(panel);
      await panel
        .getByRole("combobox", { name: "Read state" })
        .selectOption({ label: "Unread" });
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(
        headingOf(page).getByText(`${String(FILTERED_COUNT)} series`, {
          exact: true,
        }),
      ).toBeVisible();
      const after = await settledHeading(page);
      const count = await boxOf(
        headingOf(page)
          .locator("p", { hasText: String(FILTERED_COUNT) })
          .first(),
      );

      expect(count.y).toBe(before.count?.y);
      expect(count.x).toBe(before.count?.x);
      expect(after.title).toEqual(before.title);
      const boxesOf = (parts: HeadingParts): Box[] =>
        parts.controls.map(([, box]) => box);
      expect(boxesOf(after)).toEqual(boxesOf(before));
    });
  }
});

for (const platform of PLATFORMS) {
  test.describe(`the heading's buttons on a ${platform} phone`, () => {
    test.use({ backend: backendFor(platform, "filled") });

    test("show every heading button and the search link as a round icon of one size, each named in a tooltip", async ({
      page,
    }, testInfo) => {
      test.skip(!testInfo.project.name.endsWith("phone"), "phone widths only");
      await page.goto("/");
      const heading = buttonHolderOf(page);
      const folded = await foldsIntoMore(page);
      const searchName =
        platform === "android"
          ? english.search_open_library
          : english.search_open;
      const named = [
        ...(folded
          ? []
          : ([
              [
                heading.getByRole("button", {
                  name: english.library_view_options,
                }),
                english.library_view_options,
              ],
              [
                heading.getByRole("button", {
                  name: english.library_filter_and_sort,
                }),
                english.library_filter_and_sort,
              ],
            ] as const)),
        [heading.getByRole("link", { name: searchName }), searchName],
        [
          heading.getByRole("button", { name: english.library_more }),
          english.library_more,
        ],
      ] as const;
      await expect(controlsOf(heading)).toHaveCount(named.length);

      const sizes = new Set<string>();
      for (const [button] of named) {
        const box = await boxOf(button);
        sizes.add(`${String(box.width)}x${String(box.height)}`);
      }

      expect([...sizes]).toHaveLength(1);
      for (const [button, name] of named) {
        await button.hover();
        await expect(button).toHaveAccessibleDescription(name);
        await expect(button).not.toHaveAttribute("title");
      }
    });
  });

  test.describe(`the library heading on ${platform}`, () => {
    test.describe("with books in the library", () => {
      test.use({ backend: backendFor(platform, "filled") });

      test("leaves adding folders to Settings > Library and offers View options", async ({
        page,
      }) => {
        await page.goto("/");
        await expect(countOf(page)).toBeVisible();

        const heading = buttonHolderOf(page);

        if (await foldsIntoMore(page)) {
          await heading
            .getByRole("button", { name: english.library_more })
            .click();
          await expect(
            page.getByRole("menuitem", { name: english.library_view_options }),
          ).toBeVisible();
          await page.keyboard.press("Escape");
        } else {
          await expect(
            heading.getByRole("button", {
              name: english.library_view_options,
            }),
          ).toBeVisible();
        }
        await expect(
          heading.getByRole("button", { name: english.library_add_folder }),
        ).toHaveCount(0);
      });
    });

    test.describe("with an empty library", () => {
      test.use({ backend: backendFor(platform, "empty") });

      test("offers Add a folder in the empty library, not in its heading", async ({
        page,
      }) => {
        await page.goto("/");

        const empty = page.getByRole("region", {
          name: english.library_empty,
        });

        await expect(
          empty.getByRole("button", { name: english.library_add_folder }),
        ).toBeVisible();
        await expect(
          headingOf(page).getByRole("button", {
            name: english.library_add_folder,
          }),
        ).toHaveCount(0);
      });
    });

    test.describe("when the library can't be read", () => {
      test.use({
        backend: {
          ...backendFor(platform, "empty"),
          librarySeries: () => {
            throw new CommandFailure({
              code: "internal",
              message: "the library could not be read",
            });
          },
        },
      });

      test("says nothing changed, offers Try again in place of Add a folder, and keeps only Search and More on an Android phone", async ({
        page,
      }) => {
        await page.goto("/");
        const keepsSearchAndMore =
          platform === "android" && hasPhoneForm(page, platform);

        const problem = page.getByRole("alert");

        await expect(
          problem.getByRole("heading", { name: english.library_series_failed }),
        ).toBeVisible();
        await expect(
          problem.getByText(english.library_unchanged),
        ).toBeVisible();
        await expect(
          problem.getByRole("button", { name: english.library_try_again }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: english.library_add_folder }),
        ).toHaveCount(0);
        const main = page.getByRole("main");
        await expect(searchEntryIn(main)).toHaveCount(
          keepsSearchAndMore ? 1 : 0,
        );
        await expect(
          main.getByRole("button", { name: english.library_more }),
        ).toHaveCount(keepsSearchAndMore ? 1 : 0);
        await expect(
          main.getByRole("button", { name: english.library_filter_and_sort }),
        ).toHaveCount(0);
        await expect(
          main.getByRole("button", { name: english.library_view_options }),
        ).toHaveCount(0);
      });
    });

    test.describe("while the series load", () => {
      test.use({
        backend: {
          ...backendFor(platform, "filled"),
          librarySeries: () => new Promise(() => {}),
        },
      });

      test("keeps search, filter and view in the toolbar, and the count only on an Android phone", async ({
        page,
      }) => {
        await page.goto("/");
        const holder = buttonHolderOf(page);

        await expect(
          searchEntryIn(holder).filter({ visible: true }),
        ).toBeVisible();
        if (await foldsIntoMore(page)) {
          await expect(
            holder.getByRole("button", { name: english.library_more }),
          ).toBeVisible();
        } else {
          await expect(
            holder.getByRole("button", {
              name: english.library_filter_and_sort,
            }),
          ).toBeVisible();
          await expect(
            holder.getByRole("button", { name: english.library_view_options }),
          ).toBeVisible();
        }
        await expect(countOf(page)).toHaveCount(
          platform === "android" && hasPhoneForm(page, platform) ? 1 : 0,
        );
      });
    });
  });
}

test.describe("the heading's search on linux", () => {
  test.use({ backend: backendFor("linux", "filled") });

  test("draws the search field's border in the colour of the buttons beside it", async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.name.endsWith("desktop"), "desktop only");
    await page.emulateMedia({ colorScheme: "dark" });
    await openAt(page, 1280, "off");
    const heading = headingOf(page);
    const borderOf = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).borderTopColor);

    const field = await borderOf(
      heading
        .getByRole("searchbox", { name: english.search_field })
        .locator(".."),
    );
    const viewOptions = await borderOf(
      heading.getByRole("button", { name: english.library_view_options }),
    );

    expect(field).toBe(viewOptions);
  });

  test("tints the search link under the pointer as it tints the buttons beside it", async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.name.endsWith("desktop"), "desktop only");
    await openAt(page, 1024, "off");
    const heading = headingOf(page);
    const tintOf = async (locator: Locator) => {
      await locator.hover();
      await settle(locator);
      return locator.evaluate(
        (element) => getComputedStyle(element).backgroundImage,
      );
    };

    const link = await tintOf(
      heading.getByRole("link", { name: english.search_open }),
    );
    const viewOptions = await tintOf(
      heading.getByRole("button", { name: english.library_view_options }),
    );

    expect(viewOptions).not.toBe("none");
    expect(link).toBe(viewOptions);
  });
});

for (const platform of ["ios", "linux"] as const) {
  test.describe(`the heading resized across its folds on ${platform}`, () => {
    test.use({
      backend: backendFor(platform, "filled"),
      deviceScaleFactor: 1,
    });

    test("refits without a single page or interface error", async ({
      page,
    }, testInfo) => {
      test.skip(
        !testInfo.project.name.endsWith(SWEEPING_SCREEN[platform]),
        "each engine resizes once, from the screen the platform runs on",
      );
      test.slow(true, "resizing the window 82 times takes WebKit a while");
      const heard = await listenForPageErrors(page);
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.language", "en-XA");
        localStorage.setItem(
          "omnileaf.screenshotMode",
          JSON.stringify({ activity: { kind: "on" } }),
        );
      });
      await openAt(page, RESIZE_SWEEP[0] ?? 0, "on");
      await expect(countOf(page)).toBeVisible();

      for (const width of [...RESIZE_SWEEP, ...RESIZE_SWEEP.toReversed()]) {
        await page.setViewportSize({ width, height: HEIGHT });
      }

      await expect.poll(() => sidewaysOverflow(page)).toEqual([]);
      expect(await heard()).toEqual([]);
    });
  });
}

test.describe("the heading after the library empties", () => {
  let holdsSeries = true;
  const filledWithBarControls = backendFor("android", "filled");
  test.use({
    backend: {
      ...filledWithBarControls,
      librarySeries: (after, listing) =>
        holdsSeries
          ? filledWithBarControls.librarySeries(after, listing)
          : { series: [], next: null },
      librarySeriesCount: () => (holdsSeries ? SERIES_COUNT : 0),
    },
  });

  test.beforeEach(() => {
    holdsSeries = true;
  });

  test("offers Add a folder in the empty library once it empties", async ({
    page,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.endsWith("phone"),
      "the screen the phone projects sweep",
    );
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.language", "en-XA");
    });
    await openAt(page, TABLET_WIDTH, "off");
    await expect(countOf(page)).toBeVisible();

    holdsSeries = false;
    await emitFakeEvent(page, "library-changed");

    await expect(controlsOf(headingOf(page))).toHaveCount(0);
    await expect(
      page
        .getByRole("region", { name: pseudo.library_empty })
        .getByRole("button", { name: pseudo.library_add_folder }),
    ).toBeVisible();
  });

  test("sets the Screenshot mode label back beside the title once the count it gave way to goes", async ({
    page,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.endsWith("phone"),
      "the screen the phone projects sweep",
    );
    await page.addInitScript((css) => {
      localStorage.setItem("omnileaf.language", "en-XA");
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = css;
        document.head.append(style);
      });
    }, LARGER_TEXT);
    await openAt(page, CROWDED_WIDTH, "on");
    await expect(countOf(page)).toBeVisible();
    const title = headingOf(page).getByRole("heading", { level: 1 });
    const labelSits = async (): Promise<"beside" | "below"> => {
      const titleBox = await boxOf(title);
      const label = headingOf(page).getByText(pseudo.screenshot_mode_title, {
        exact: true,
      });
      return isOnRowOf(await boxOf(label), titleBox) ? "beside" : "below";
    };
    await expect.poll(labelSits).toBe("below");

    holdsSeries = false;
    await emitFakeEvent(page, "library-changed");
    await expect(controlsOf(headingOf(page))).toHaveCount(0);

    await expect.poll(labelSits).toBe("beside");
  });
});
