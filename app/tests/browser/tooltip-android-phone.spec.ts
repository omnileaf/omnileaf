import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  NOT_STARTED,
  pressControl,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const shelf = new FakeShelf([{ state: "notStarted" }]);
const BACK_LABEL = `Back to ${SERIES_TITLE}`;
const INVERSE_SURFACE_ON_DARK = "rgb(247, 250, 245)";
const INVERSE_INK_ON_DARK = "rgb(82, 86, 82)";
const TOOLTIP_HEIGHT = 24;
const BELOW_THE_BAR = 24;
const FROM_THE_EDGE = 12;
const STATUS_BAR_INSET = 24;
const BACK_SIZE = 40;
const RESTING_RADIUS = "20px";
const HELD_RADIUS = "8px";
const HELD_TINT = "rgba(164, 174, 165, 0.1)";
const HELD_FILL = `linear-gradient(${HELD_TINT}, ${HELD_TINT})`;
const HELD_RIPPLE_INK = "color(srgb 0.870588 0.909804 0.87451 / 0.1)";
const HELD_RIPPLE = `radial-gradient(28.2843px at 20px 20px, ${HELD_RIPPLE_INK} 100%, rgba(0, 0, 0, 0) 100%)`;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    openBook: (id) => ({
      ...readerBook(NOT_STARTED),
      id,
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
  },
});

async function openReader(page: Page): Promise<Locator> {
  await servePages(page);
  await page.goto(`/series/${SERIES_ID}`);
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`${SERIES_TITLE} v01`) })
    .first()
    .click();
  const back = page.getByRole("link", { name: BACK_LABEL });
  await expect(back).toBeVisible();
  return back;
}

async function pointAtTheBackArrow(page: Page): Promise<Locator> {
  const back = await openReader(page);
  await back.hover();
  const tooltip = page.getByText(BACK_LABEL, { exact: true }).locator("..");
  await expect(tooltip).toBeVisible();
  await settle(tooltip);
  return tooltip;
}

test.describe(
  "the reader's back arrow tooltip on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's plain tooltip");
    });

    test("is Material's plain tooltip in the bars' dark colours, 24px tall at 4px corners with no arrow", async ({
      page,
    }) => {
      const tooltip = await pointAtTheBackArrow(page);

      await expect(tooltip).toHaveCSS(
        "background-color",
        INVERSE_SURFACE_ON_DARK,
      );
      await expect(tooltip).toHaveCSS("color", INVERSE_INK_ON_DARK);
      await expect(tooltip).toHaveCSS("border-top-left-radius", "4px");
      await expect(tooltip).toHaveCSS("font-size", "12px");
      expect((await boxOf(tooltip)).height).toBeCloseTo(TOOLTIP_HEIGHT, 0);
      await expect(
        tooltip.locator("svg:visible, [data-icon]:visible"),
      ).toHaveCount(0);
    });

    test("opens 24px under the top bar, 12px in from the edge", async ({
      page,
    }) => {
      const tooltip = await pointAtTheBackArrow(page);
      const bar = await boxOf(
        page.getByRole("link", { name: BACK_LABEL }).locator("xpath=.."),
      );

      const box = await boxOf(tooltip);

      expect(box.y - (bar.y + bar.height)).toBeCloseTo(BELOW_THE_BAR, 0);
      expect(box.x).toBeCloseTo(FROM_THE_EDGE, 0);
    });

    test("goes away when the phone turns, leaving the page as wide as the screen", async ({
      page,
    }) => {
      const { width, height } = viewportOf(page);
      await page.setViewportSize({ width: height, height: width });
      const back = await openReader(page);
      const tooltip = page.getByText(BACK_LABEL, { exact: true });
      await back.dispatchEvent("pointerdown", {
        pointerType: "touch",
        isPrimary: true,
      });
      await expect(tooltip).toBeVisible();

      await page.setViewportSize({ width, height });

      await expect(tooltip).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => window.innerWidth))
        .toBe(width);
    });

    for (const { ending, input } of [
      { ending: "lift", input: "touchEnd" },
      { ending: "cancel", input: "touchCancel" },
    ] as const) {
      test(`keeps Back tinted under the held finger until ${ending}, then lets the next tap go back`, async ({
        page,
      }) => {
        await page.addInitScript((top) => {
          document.addEventListener("DOMContentLoaded", () => {
            document.documentElement.style.setProperty(
              "--system-inset-top",
              `${String(top)}px`,
            );
          });
        }, STATUS_BAR_INSET);
        const back = await openReader(page);
        const reader = page.url();
        const box = await boxOf(back);
        const bar = await boxOf(back.locator("xpath=.."));
        const tooltip = page
          .getByText(BACK_LABEL, { exact: true })
          .locator("..");
        const session = await page.context().newCDPSession(page);

        await expect(back).toHaveCSS("border-top-left-radius", RESTING_RADIUS);
        await expect(back).toHaveCSS("background-image", "none");

        await session.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [
            { x: box.x + box.width / 2, y: box.y + box.height / 2 },
          ],
        });

        await expect(tooltip).toHaveCSS("opacity", "1");
        await expect(back).toHaveCSS(
          "background-image",
          `${HELD_RIPPLE}, ${HELD_FILL}`,
        );
        await expect(back).toHaveCSS("border-top-left-radius", HELD_RADIUS);
        expect(await boxOf(back)).toEqual({
          ...box,
          width: BACK_SIZE,
          height: BACK_SIZE,
        });
        const tip = await boxOf(tooltip);
        expect(tip.x).toBeCloseTo(FROM_THE_EDGE, 0);
        expect(tip.y - (bar.y + bar.height)).toBeCloseTo(BELOW_THE_BAR, 0);
        expect(tip.y).toBeGreaterThan(STATUS_BAR_INSET);

        await session.send("Input.dispatchTouchEvent", {
          type: input,
          touchPoints: [],
        });
        await session.detach();

        await expect(back).toHaveCSS("background-image", "none");
        await expect(back).toHaveCSS("border-top-left-radius", RESTING_RADIUS);
        await expect(page).toHaveURL(reader);

        await pressControl(back, "tap");

        await expect(page).toHaveURL(`/series/${SERIES_ID}`);
      });
    }
  },
);
