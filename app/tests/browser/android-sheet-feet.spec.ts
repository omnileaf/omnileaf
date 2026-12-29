import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  screenSizeOf,
  setTextScale,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  cropDialog,
  croppingBackend,
  deliveryButton,
  openCrop,
  openReview,
} from "./panel-export.ts";
import { BOOK_ID, servePages } from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";

const FOOT_PX = 16;
const GESTURE_BAR_PX = 24;
const NAVIGATION_BUTTONS_PX = 48;
const NARROW_PHONE = { width: 320, height: 640 };
const LIBRARY = sampleSeries(6);
const FOLDER = {
  id: "24",
  kind: "linked",
  name: "Sample Reading Shelf",
  location: "/media/Sample Reading Shelf",
  isAvailable: true,
} as const;

const BACKEND = {
  ...croppingBackend(DEFAULT_BACKEND),
  librarySeries: () => ({ series: LIBRARY, next: null }),
  librarySeriesCount: () => LIBRARY.length,
  libraryFolders: () => ({ folders: [FOLDER], next: null }),
};

async function openFrom(
  page: Page,
  path: string,
  button: string | RegExp,
  title: string,
): Promise<Locator> {
  await page.goto(path);
  await page.getByRole("button", { name: button }).tap();
  const sheet = page.getByRole("dialog", { name: title });
  await settle(sheet);
  return sheet;
}

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
}

const SHEETS = [
  {
    name: "Reading order",
    last: async (page: Page) =>
      (
        await openFrom(
          page,
          "/settings/library",
          `Reading order for ${FOLDER.name}`,
          "Reading order",
        )
      ).getByRole("button", { name: "Done", exact: true }),
  },
  {
    name: "the panel's area",
    last: async (page: Page) => {
      await openBook(page);
      await openCrop(page);
      return cropDialog(page).getByRole("button", { name: "Review crop" });
    },
  },
  {
    name: "the panel's review",
    last: async (page: Page) => {
      await openBook(page);
      return deliveryButton(await openReview(page), "Share");
    },
  },
  {
    name: "Sort and filter",
    last: async (page: Page) =>
      (
        await openFrom(page, "/", /^Sort and filter/, "Sort and filter")
      ).getByRole("button", { name: /^Show \d+ series$/ }),
  },
] as const;

async function giveTheScreenABottomInset(
  page: Page,
  px: number,
): Promise<void> {
  await page.evaluate((inset) => {
    document.documentElement.style.setProperty(
      "--system-inset-bottom",
      `${String(inset)}px`,
    );
  }, px);
}

async function roomUnder(page: Page, button: Locator): Promise<number> {
  const box = await boxOf(button);
  return viewportOf(page).height - (box.y + box.height);
}

test.describe(
  "the foot of a sheet on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: BACKEND });

    test.beforeEach(({ page, platform }) => {
      test.skip(
        platform !== "android" || screenSizeOf(page) !== "phone",
        "an Android phone's own sheets",
      );
    });

    for (const { name, last } of SHEETS) {
      test(`ends the last button of ${name} 16px over the phone's own bar, however tall`, async ({
        page,
      }) => {
        const button = await last(page);

        for (const bar of [GESTURE_BAR_PX, NAVIGATION_BUTTONS_PX]) {
          await giveTheScreenABottomInset(page, bar);

          await expect
            .poll(() => roomUnder(page, button), {
              message: `${String(bar)}px bar`,
            })
            .toBeCloseTo(FOOT_PX + bar, 0);
        }
      });
    }

    test.describe("on a narrow phone at the largest text", () => {
      test.use({ viewport: NARROW_PHONE });

      for (const { name, last } of SHEETS) {
        test(`keeps the last button of ${name} on the screen over a tall bar`, async ({
          page,
        }) => {
          const button = await last(page);
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await giveTheScreenABottomInset(page, NAVIGATION_BUTTONS_PX);
          await button.scrollIntoViewIfNeeded();

          await expect
            .poll(() => roomUnder(page, button))
            .toBeCloseTo(FOOT_PX + NAVIGATION_BUTTONS_PX, 0);
        });
      }
    });
  },
);
