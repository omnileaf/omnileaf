import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  openLongStrip,
  PAGE_COUNT,
  pinchTo,
  readerBackend,
  servePages,
  tallStripBook,
} from "./reader-book.ts";

const PILL_HEIGHT = 24;
const ELEVATION_TWO =
  /rgba\(0, 0, 0, 0\.3\) 0px 1px 2px 0px, rgba\(0, 0, 0, 0\.15\) 0px 2px 6px 2px$/u;
const PAGED_PILL_LIFT = 40;
const STRIP_PILL_LIFT = 32;
const PILL_MARGIN = 16;
const GUIDES_SEEN = ["omnileaf.readerGuide.leftToRight"];
const OPENING = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;

function restingCount(page: Page): Locator {
  return page.locator("main [data-reader-resting-count]");
}

async function hideTheControls(page: Page): Promise<void> {
  await page
    .locator('[data-tap-zones] > button[aria-label="Hide the controls"]')
    .click();
  await expect(restingCount(page)).toBeVisible();
}

async function expectPillType(pill: Locator): Promise<void> {
  const type = await pill.evaluate((element) => {
    const style = getComputedStyle(element);
    return [
      style.fontSize,
      style.fontWeight,
      style.letterSpacing,
      style.paddingTop,
      style.paddingLeft,
      Number.parseFloat(style.borderTopLeftRadius) >=
        element.getBoundingClientRect().height / 2,
    ];
  });
  expect(type).toEqual(["12px", "500", "0.5px", "4px", "12px", true]);
}

test.describe("the page count on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ page, platform }) => {
    test.skip(
      platform === "ios" || viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the Android phone look is drawn on Android below 600 wide",
    );
  });

  test.describe("in a paged book", () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND, OPENING),
        appInfo: () => fakeAppInfo("android"),
      },
    });

    test("rests as a 24 tall pill on the bar's colour, raised to elevation 2, 40 above the screen's foot", async ({
      page,
    }) => {
      await page.addInitScript((guides) => {
        for (const guide of guides) {
          localStorage.setItem(guide, "seen");
        }
      }, GUIDES_SEEN);
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await hideTheControls(page);
      const pill = restingCount(page);

      const box = await boxOf(pill);

      expect(box.height).toBeCloseTo(PILL_HEIGHT, 0);
      expect(viewportOf(page).height - (box.y + box.height)).toBeCloseTo(
        PAGED_PILL_LIFT,
        0,
      );
      await expectPillType(pill);
      await expect(pill).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-top-bar-scrolled", "dark"),
      );
      await expect(pill).toHaveCSS("box-shadow", ELEVATION_TWO);
      await expect(pill).toHaveText(`14 / ${String(PAGE_COUNT)}`);
    });

    for (const theme of ["dark", "light"] as const) {
      test(`draws the zoom level in the same 24 tall pill, raised to elevation 2, ${theme}`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: theme });
        await page.addInitScript(
          ({ guides, look }) => {
            for (const guide of guides) {
              localStorage.setItem(guide, "seen");
            }
            localStorage.setItem("omnileaf.readerSettings.all", look);
          },
          {
            guides: GUIDES_SEEN,
            look: JSON.stringify({
              controls: theme === "dark" ? "dark" : "matchApp",
            }),
          },
        );
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await hideTheControls(page);
        const zoomPill = page.getByText("200% · Double-tap to fit");

        await pinchTo(page, 2);

        await expect(zoomPill).toBeVisible();
        expect((await boxOf(zoomPill)).height).toBeCloseTo(PILL_HEIGHT, 0);
        await expectPillType(zoomPill);
        await expect(zoomPill).toHaveCSS(
          "background-color",
          await tokenColour(page, "--native-color-top-bar-scrolled", theme),
        );
        await expect(zoomPill).toHaveCSS("box-shadow", ELEVATION_TWO);
      });
    }
  });

  test.describe("in a long strip", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: () => tallStripBook(),
        appInfo: () => fakeAppInfo("android"),
      },
    });

    test("rests as a light pill naming the book and the page, 32 above the screen's foot", async ({
      page,
    }) => {
      await openLongStrip(page);
      await hideTheControls(page);
      const pill = restingCount(page);

      const box = await boxOf(pill);

      expect(box.height).toBeCloseTo(PILL_HEIGHT, 0);
      expect(viewportOf(page).height - (box.y + box.height)).toBeCloseTo(
        STRIP_PILL_LIFT,
        0,
      );
      await expectPillType(pill);
      await expect(pill).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-notice", "dark"),
      );
      await expect(pill).toHaveCSS("box-shadow", "none");
      await expect(pill).toHaveText(
        `${BOOK_TITLE} · Page 1 of ${String(PAGE_COUNT)}`,
      );
    });

    for (const viewport of [
      { width: 412, height: 915 },
      { width: 320, height: 640 },
    ]) {
      test.describe(`${String(viewport.width)} wide`, () => {
        test.use({ viewport });

        test("cuts the book's name, not the page, inside the screen's margins at the largest text", async ({
          page,
        }) => {
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await openLongStrip(page);
          await hideTheControls(page);
          const pill = restingCount(page);

          const { x, width } = await boxOf(pill);
          expect(x).toBeGreaterThanOrEqual(PILL_MARGIN);
          expect(x + width).toBeLessThanOrEqual(viewport.width - PILL_MARGIN);

          const parts = await pill.locator("span").evaluateAll((spans) =>
            spans.map((span) => ({
              text: span.textContent,
              isCut: span.scrollWidth > span.clientWidth,
              ending: getComputedStyle(span).textOverflow,
            })),
          );
          expect(parts).toEqual([
            { text: BOOK_TITLE, isCut: true, ending: "ellipsis" },
            {
              text: ` · Page 1 of ${String(PAGE_COUNT)}`,
              isCut: false,
              ending: "ellipsis",
            },
          ]);
        });
      });
    }
  });
});
