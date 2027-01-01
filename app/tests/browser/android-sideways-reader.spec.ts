import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  holdControls,
  markStripSeen,
  pressControl,
  readerBackend,
  READER_MORE,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import {
  controlsPastTheSides,
  controlsShown,
  overlappingControls,
} from "./reader-controls.ts";

const WINDOWS = [
  { width: 640, height: 320 },
  { width: 800, height: 360 },
  { width: 915, height: 412 },
] as const;
/** The lowest phone's sheet stands a little higher, so one row of it can be read. */
const SHEET_WINDOWS = [
  { width: 640, height: 320, opensTo: 0.6 },
  { width: 800, height: 360, opensTo: 0.54 },
] as const;
const ROOMY = { width: 800, height: 360 };
const BESIDE = { width: 915, height: 412 };
const UPRIGHT = { width: 412, height: 915 };
/** Wide enough upright for each quick setting to keep its words on one line. */
const ROOMY_UPRIGHT = { width: 540, height: 960 };
const SMALL_UPRIGHT = { width: 360, height: 800 };
const TURNS = [
  { from: UPRIGHT, to: BESIDE },
  { from: BESIDE, to: UPRIGHT },
  { from: SMALL_UPRIGHT, to: ROOMY },
  { from: ROOMY, to: SMALL_UPRIGHT },
] as const;
const WAYS_TO_CLOSE = {
  "its button": async (settings: Locator): Promise<void> => {
    await settings
      .getByRole("button", { name: "Close reading settings" })
      .tap();
  },
  Back: async (settings: Locator): Promise<void> => {
    await settings.page().goBack();
  },
} as const;
const SYSTEM_BAR = 24;
const CAMERA = 48;
const HANDS = [
  { camera: "left", left: CAMERA, right: 0 },
  { camera: "right", left: 0, right: CAMERA },
] as const;
const TEXT_SCALES = [1, LARGEST_TEXT_SCALE] as const;
const SIDE_PANEL = 368;
const WIDEST_SHEET = 640;
const LEAST_SHARE_FOR_THE_PAGE = 0.3;
const TABS = ["Page", "Controls", "Session"];
const QUICK_SETTINGS = "Quick settings";

type Sides = Pick<(typeof HANDS)[number], "left" | "right">;

const header = (page: Page): Locator => page.locator("main > header");
const bottomBar = (page: Page): Locator =>
  page.locator("[data-reader-bottom-bar]");
const restingCount = (page: Page): Locator =>
  page.locator("[data-reader-resting-count]");
const problem = (page: Page): Locator =>
  page.getByRole("region", { name: "This page couldn’t be shown." });
const problemParts = (page: Page): Locator[] => [
  problem(page).getByText("This page couldn’t be shown."),
  problem(page).getByRole("button", { name: "Try again" }),
  problem(page).getByRole("button", { name: "Next page" }),
];
const settingsSheet = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Reading settings" });
const settingsPanel = (page: Page): Locator =>
  page.getByRole("complementary", { name: "Reading settings" });

async function provideInsets(
  page: Page,
  { left, right }: Sides,
): Promise<void> {
  await page.addInitScript(
    (insets) => {
      document.addEventListener("DOMContentLoaded", () => {
        for (const [side, inset] of Object.entries(insets)) {
          document.documentElement.style.setProperty(
            `--system-inset-${side}`,
            `${String(inset)}px`,
          );
        }
      });
    },
    { top: SYSTEM_BAR, bottom: SYSTEM_BAR, left, right },
  );
}

async function openReader(
  page: Page,
  {
    sides = HANDS[0],
    failsFirst = false,
  }: { sides?: Sides; failsFirst?: boolean } = {},
): Promise<void> {
  await provideInsets(page, sides);
  await markStripSeen(page, {
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerSettings.all": JSON.stringify({ layout: "one" }),
  });
  await servePages(page, async (route, index) => {
    if (failsFirst && index === 0) {
      await route.abort();
      await new Promise(() => undefined);
    }
  });
  await page.goto(`/read/${BOOK_ID}`);
  if (failsFirst) {
    await expect(problem(page)).toBeVisible();
  }
  await showBars(page);
}

async function showBars(page: Page): Promise<void> {
  const more = page.getByRole("button", { name: READER_MORE });
  await expect(more).toBeAttached();
  await holdControls(more);
  await expect(more).toBeVisible();
  await settle(page.getByRole("main"));
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
}

async function openSettingsSheet(page: Page): Promise<Locator> {
  await openSettings(page);
  const sheet = settingsSheet(page);
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

/** The room between the reader's two bars, where the page can be seen. */
async function roomForThePage(
  page: Page,
): Promise<{ readonly top: number; readonly bottom: number }> {
  const top = await boxOf(header(page));
  const bottom = await boxOf(bottomBar(page));
  return { top: top.y + top.height, bottom: bottom.y };
}

async function expectClear(page: Page, sides: Sides): Promise<void> {
  const width = page.viewportSize()?.width ?? 0;
  const controls = await controlsShown(page);
  expect(controls).not.toEqual([]);
  expect(controlsPastTheSides(controls, { ...sides, width })).toEqual([]);
  expect(overlappingControls(controls)).toEqual([]);
}

test.describe(
  "the reader on an Android phone held on its side",
  { tag: "@native" },
  () => {
    test.use({ backend: readerBackend(DEFAULT_BACKEND) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "an Android phone's reader");
    });

    for (const window of WINDOWS) {
      test.describe(`${String(window.width)}x${String(window.height)}`, () => {
        test.use({ viewport: window });

        test("runs the phone's bars from edge to edge", async ({ page }) => {
          await openReader(page);

          const top = await boxOf(header(page));
          expect([top.x, top.y, top.width]).toEqual([0, 0, window.width]);
          const bottom = await boxOf(bottomBar(page));
          expect([bottom.x, bottom.width]).toEqual([0, window.width]);
          expect(bottom.y + bottom.height).toBe(window.height);
        });

        for (const { camera, ...sides } of HANDS) {
          for (const scale of TEXT_SCALES) {
            test(`keeps its controls clear with the camera on the ${camera} at ${String(scale)}x text`, async ({
              page,
            }) => {
              await setTextScale(page, scale);
              await openReader(page, { sides });
              await expectClear(page, sides);

              await openSettings(page);
              const settings = settingsSheet(page).or(settingsPanel(page));
              await expect(settings).toBeVisible();
              await settle(page.getByRole("main"));
              await expectClear(page, sides);
            });
          }
        }

        for (const scale of TEXT_SCALES) {
          test(`leaves the page room between its bars at ${String(scale)}x text`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await openReader(page);

            const { top, bottom } = await roomForThePage(page);
            expect((bottom - top) / window.height).toBeGreaterThanOrEqual(
              LEAST_SHARE_FOR_THE_PAGE,
            );
          });

          test(`shows a page problem whole between its bars at ${String(scale)}x text`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await openReader(page, { failsFirst: true });

            const { top, bottom } = await roomForThePage(page);
            for (const part of problemParts(page)) {
              await expect(part).toBeInViewport({ ratio: 1 });
              const { x, y, width, height } = await boxOf(part);
              expect(y).toBeGreaterThanOrEqual(top);
              expect(y + height).toBeLessThanOrEqual(bottom);
              expect(x).toBeGreaterThanOrEqual(CAMERA);
              expect(x + width).toBeLessThanOrEqual(window.width);
            }
          });
        }

        test("opens More as the phone's sheet", async ({ page }) => {
          await openReader(page);
          await pressControl(page.getByRole("button", { name: READER_MORE }));

          const sheet = page.getByRole("dialog");
          await expect(sheet).toBeVisible();
          await settle(sheet);
          const { x, y, width, height } = await boxOf(sheet);
          expect([x, width]).toEqual([
            (window.width - WIDEST_SHEET) / 2,
            WIDEST_SHEET,
          ]);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y + height).toBe(window.height);
        });

        test("opens Jump to a book as the phone's sheet", async ({ page }) => {
          await openReader(page);
          await pressControl(
            page.getByRole("button", { name: /Jump to a book$/ }),
          );

          const sheet = page.getByRole("dialog", { name: "Jump to a book" });
          await expect(sheet).toBeVisible();
          await settle(sheet);
          const { x, y, width, height } = await boxOf(sheet);
          expect([x, width]).toEqual([
            (window.width - WIDEST_SHEET) / 2,
            WIDEST_SHEET,
          ]);
          expect(y + height).toBe(window.height);
        });
      });
    }

    for (const window of SHEET_WINDOWS) {
      test.describe(`Reading settings ${String(window.width)}x${String(window.height)}`, () => {
        test.use({
          viewport: { width: window.width, height: window.height },
        });

        test("opens a low sheet with tabs, with the whole page above it", async ({
          page,
        }) => {
          await openReader(page);
          const sheet = await openSettingsSheet(page);

          await expect(sheet.getByRole("tab")).toHaveText(TABS);
          const { x, y, width } = await boxOf(sheet);
          expect([x, width]).toEqual([0, window.width]);
          expect((window.height - y) / window.height).toBeCloseTo(
            window.opensTo,
            2,
          );
          const shown = await boxOf(page.locator("[data-reader-preview]"));
          expect(shown.y).toBeGreaterThanOrEqual(SYSTEM_BAR);
          expect(shown.y + shown.height).toBeLessThanOrEqual(y + 1);
          const count = await boxOf(restingCount(page));
          expect(count.y).toBeGreaterThanOrEqual(shown.y);
          expect(count.y + count.height).toBeLessThanOrEqual(y);
        });

        test("keeps the page's number off a page problem over the sheet", async ({
          page,
        }) => {
          await openReader(page, { failsFirst: true });
          await expect(problem(page)).toBeVisible();
          await openSettingsSheet(page);

          await expect(problem(page)).toBeVisible();
          await expect(restingCount(page)).toHaveCount(0);
        });

        test("pulls the sheet up for more of its rows", async ({ page }) => {
          await openReader(page);
          const sheet = await openSettingsSheet(page);
          const opened = await boxOf(sheet);

          await page.getByRole("button", { name: "Expand" }).focus();
          await page.keyboard.press("ArrowUp");
          await settle(sheet);

          const pulled = await boxOf(sheet);
          expect(pulled.height).toBeGreaterThan(opened.height);
          expect(pulled.y).toBeGreaterThanOrEqual(SYSTEM_BAR);
          await page.keyboard.press("ArrowDown");
          await settle(sheet);
          expect((await boxOf(sheet)).height).toBe(opened.height);
        });
      });
    }

    test.describe("from 840 px wide", () => {
      test.use({ viewport: BESIDE });

      for (const { camera, ...sides } of HANDS) {
        for (const scale of TEXT_SCALES) {
          test(`stands Reading settings beside the page with the camera on the ${camera} at ${String(scale)}x text`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await openReader(page, { sides });
            await openSettings(page);
            const panel = settingsPanel(page);
            await expect(panel).toBeVisible();
            await settle(page.getByRole("main"));

            await expect(panel.getByRole("tab")).toHaveText(TABS);
            const panelBox = await boxOf(panel);
            expect(panelBox).toEqual({
              x: BESIDE.width - SIDE_PANEL - sides.right,
              y: 0,
              width: SIDE_PANEL + sides.right,
              height: BESIDE.height,
            });
            const heading = await boxOf(
              panel.getByRole("heading", { name: "Reading settings" }),
            );
            expect(heading.y).toBeGreaterThanOrEqual(SYSTEM_BAR);

            const shown = await boxOf(page.locator("[data-reader-preview]"));
            expect(shown).toEqual({
              x: 0,
              y: 0,
              width: panelBox.x,
              height: BESIDE.height,
            });
            const count = await boxOf(restingCount(page));
            expect(count.x + count.width / 2).toBeCloseTo(panelBox.x / 2, 0);
          });

          test(`shows a page problem whole beside Reading settings with the camera on the ${camera} at ${String(scale)}x text`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await openReader(page, { sides, failsFirst: true });
            await openSettings(page);
            await expect(settingsPanel(page)).toBeVisible();
            await settle(page.getByRole("main"));

            const { x: end } = await boxOf(settingsPanel(page));
            for (const part of problemParts(page)) {
              await expect(part).toBeInViewport({ ratio: 1 });
              const { x, width } = await boxOf(part);
              expect(x).toBeGreaterThanOrEqual(sides.left);
              expect(x + width).toBeLessThanOrEqual(end);
            }
          });
        }
      }

      test("hides its bars while Reading settings is open", async ({
        page,
      }) => {
        await openReader(page);
        await openSettings(page);
        await expect(settingsPanel(page)).toBeVisible();

        for (const bar of [header(page), bottomBar(page)]) {
          await expect(bar).toHaveCSS("opacity", "0");
          await expect(bar).toHaveAttribute("inert");
        }
      });

      test("gives the focus back to the page as the upright phone's sheet does", async ({
        page,
      }) => {
        await openReader(page);
        await openSettings(page);
        const panel = settingsPanel(page);
        await expect(panel).toBeVisible();

        await panel
          .getByRole("button", { name: "Close reading settings" })
          .press("Enter");

        await expect(panel).toHaveCount(0);
        await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
        await expect(header(page)).toHaveCSS("opacity", "0");
      });

      test("leaves the page to itself once a tap closes Reading settings", async ({
        page,
      }) => {
        await openReader(page);
        await openSettings(page);
        const panel = settingsPanel(page);
        await expect(panel).toBeVisible();

        await panel
          .getByRole("button", { name: "Close reading settings" })
          .tap();

        await expect(panel).toHaveCount(0);
        await expect(header(page)).toHaveCSS("opacity", "0");
      });
    });

    test.describe("turned while Reading settings is open", () => {
      test.use({ viewport: UPRIGHT });

      test("keeps the settings open from sheet to panel and back", async ({
        page,
      }) => {
        await openReader(page);
        await openSettingsSheet(page);

        await page.setViewportSize(BESIDE);
        await expect(settingsPanel(page)).toBeVisible();
        await expect(settingsSheet(page)).toHaveCount(0);
        await page.setViewportSize(UPRIGHT);
        await expect(settingsSheet(page)).toBeVisible();
        await expect(settingsPanel(page)).toHaveCount(0);
      });

      for (const { from, to } of TURNS) {
        for (const [way, close] of Object.entries(WAYS_TO_CLOSE)) {
          test(`closes by ${way} after a turn from ${String(from.width)} to ${String(to.width)} px wide and puts the page back`, async ({
            page,
          }) => {
            const artwork = page.locator('img[alt="Page 1"][data-decoded]');
            const settings = settingsSheet(page).or(settingsPanel(page));
            await page.setViewportSize(to);
            await openReader(page);
            const inPlace = await boxOf(artwork);

            await page.setViewportSize(from);
            await showBars(page);
            await openSettings(page);
            await expect(settings).toBeVisible();
            await settle(settings);
            await page.setViewportSize(to);
            await expect(settings).toBeVisible();
            await settle(settings);
            await expect.poll(() => boxOf(artwork)).not.toEqual(inPlace);
            await close(settings);

            await expect(settings).toHaveCount(0);
            await expect.poll(() => boxOf(artwork)).toEqual(inPlace);
            await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
          });
        }
      }
    });

    test("wears the upright phone's controls", async ({ page }) => {
      const controls = [
        page.getByRole("link", { name: /^Back/ }),
        page.getByRole("button", { name: "Reading settings", exact: true }),
        page.getByRole("button", { name: READER_MORE }),
        page.getByRole("group", { name: QUICK_SETTINGS }).getByRole("button"),
      ].map((control) => control.first());
      const looks = async (): Promise<unknown[]> =>
        Promise.all(
          controls.map((control) =>
            control.evaluate((element) => {
              const { height, borderRadius, fontSize, color, borderWidth } =
                getComputedStyle(element);
              return { height, borderRadius, fontSize, color, borderWidth };
            }),
          ),
        );
      await page.setViewportSize(ROOMY_UPRIGHT);
      await openReader(page);
      const upright = await looks();

      await page.setViewportSize(ROOMY);
      await showBars(page);
      expect(await looks()).toEqual(upright);
    });

    test.describe("in a long strip", () => {
      test.use({ backend: tallStripBackend(DEFAULT_BACKEND), viewport: ROOMY });

      test("slides along the page's edge as upright", async ({ page }) => {
        await openReader(page);

        const scrubber = page.locator("[data-scrubber]");
        await expect(scrubber).toBeVisible();
        const { x, width } = await boxOf(scrubber);
        expect(x + width).toBeGreaterThan(ROOMY.width - CAMERA);
        const { top, bottom } = await roomForThePage(page);
        const along = await boxOf(scrubber);
        expect(along.y).toBeGreaterThanOrEqual(top);
        expect(along.y + along.height).toBeLessThanOrEqual(bottom);
      });
    });
  },
);
