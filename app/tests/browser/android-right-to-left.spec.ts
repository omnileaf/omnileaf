import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  FAKE_APP_VERSION,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleLibraryOn } from "./screens.ts";
import { SERIES_ID } from "./series-shelf.ts";

const MIRRORED = "-1 1";

/** No language the app ships reads right to left yet, so the browser is told that this one does. */
async function readRightToLeft(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const direction = { direction: "rtl" };
    Object.defineProperties(Intl.Locale.prototype, {
      getTextInfo: { configurable: true, value: () => direction },
      textInfo: { configurable: true, get: () => direction },
    });
  });
}

function arrowIn(link: Locator): Locator {
  return link.locator("svg, [data-icon]").first();
}

test.describe("right to left on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's phone look");
  });

  test.describe("in the sample library", () => {
    test.use({ backend: sampleLibraryOn("android") });

    test("points a series page's back arrow the way back goes", async ({
      page,
    }) => {
      await readRightToLeft(page);
      await page.goto(`/series/${SERIES_ID}`);

      await expect(arrowIn(page.locator("[data-back-link]").first())).toHaveCSS(
        "scale",
        MIRRORED,
      );
    });

    test("points the arrow that leaves History's search the way back goes", async ({
      page,
    }) => {
      await readRightToLeft(page);
      await page.goto("/history");
      await page
        .getByRole("button", { name: "Search History", exact: true })
        .click();

      await expect(
        arrowIn(
          page.getByRole("button", { name: "Back to History", exact: true }),
        ),
      ).toHaveCSS("scale", MIRRORED);
    });

    test("reads the Library's More menu right to left", async ({ page }) => {
      await readRightToLeft(page);
      await page.goto("/");
      await page
        .getByRole("button", { name: "More for the library", exact: true })
        .click();

      await expect(page.getByRole("menu")).toHaveCSS("direction", "rtl");
    });
  });

  test.describe("in the reader", () => {
    test.use({ backend: readerBackend(DEFAULT_BACKEND) });

    async function openReader(page: Page): Promise<void> {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await waitForTheBook(page);
    }

    test("points Back to the series at a book's end the way back goes", async ({
      page,
    }) => {
      await readRightToLeft(page);
      await openReader(page);
      await page.keyboard.press("End");
      await page.keyboard.press("ArrowRight");

      await expect(
        arrowIn(
          page
            .locator("[data-up-next]")
            .getByRole("link", { name: "Back to the series" }),
        ),
      ).toHaveCSS("scale", MIRRORED);
    });

    test("fills a left-to-right book's page slider as it does left to right", async ({
      page,
    }) => {
      const drawn = async (reader: Page): Promise<string[]> => {
        await openReader(reader);
        return reader
          .getByRole("slider")
          .first()
          .evaluate((slider) => {
            const parts = [
              ...(slider.closest("[data-slider-root]")?.querySelectorAll("*") ??
                []),
            ];
            return parts.flatMap((part) => [
              getComputedStyle(part).clipPath,
              getComputedStyle(part, "::before").clipPath,
            ]);
          });
      };
      const leftToRight = await drawn(page);
      await readRightToLeft(page);

      expect(leftToRight.some((shape) => shape !== "none")).toBe(true);
      expect(await drawn(page)).toEqual(leftToRight);
    });
  });

  test.describe("after an update", () => {
    const notes = {
      version: FAKE_APP_VERSION,
      entries: [{ kind: "feat" as const, summary: "Covers load sooner" }],
    };
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        whatsNew: () => ({ installed: notes, earlier: [] }),
        whatsNewNotice: () => ({ kind: "show", notes }),
      },
    });

    test("leaves an English note's bullet as much room as it has left to right", async ({
      page,
    }) => {
      const bulletRooms = async (): Promise<number[]> => {
        await page.goto("/");
        const sheet = page.getByRole("dialog");
        await settle(sheet);
        const inSheet = await boxOf(sheet.getByRole("listitem"));
        await page.goto("/settings/about/whats-new");
        const onPage = await boxOf(
          page.getByRole("main").getByRole("listitem").first(),
        );
        return [inSheet.x, onPage.x];
      };
      const leftToRight = await bulletRooms();
      await readRightToLeft(page);

      expect(await bulletRooms()).toEqual(leftToRight);
    });
  });
});
