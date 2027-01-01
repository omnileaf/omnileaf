import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const PAGE_EDGE = 16;
const BAR_ROOM_BELOW = 8;
const BAR_LINE = 1;
const STATUS_BAR = 47;
const EMPTY_ICON = 41;
const NARROW = { width: 320, height: 720 };
const BOOKS = [
  { state: "read" },
  { state: "started", page: 14 },
  { state: "notStarted" },
] as const;
const RELATED = {
  id: "0190a3e4-0000-8000-8000-0000000000a7",
  localNumber: 7,
  title: "Sample Series 07",
  cover: null,
  bookCount: 5,
  readCount: 0,
  reason: { kind: "sameWriter" as const },
  isAdult: false,
};

function onIphone(backend: FakeBackend): { backend: FakeBackend } {
  return { backend: { ...backend, appInfo: () => fakeAppInfo("ios") } };
}

function groundOf(page: Page): Locator {
  return page.locator("[data-ground=grouped]").first();
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("link", { name: "Back to the library" }),
  ).toBeVisible();
}

async function expectGroundToTheEnd(page: Page): Promise<void> {
  await expect
    .poll(() =>
      groundOf(page).evaluate((ground) => {
        const page = ground.closest("main") ?? ground;
        page.scrollTop = page.scrollHeight;
        return Math.abs(
          Math.round(
            ground.getBoundingClientRect().bottom -
              page.getBoundingClientRect().bottom,
          ),
        );
      }),
    )
    .toBe(0);
}

test.describe("an iPhone's series page", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "ios", "the iPhone's series page");
    await page.addInitScript((inset) => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = `:root { --system-inset-top: ${String(inset)}px; }`;
        document.head.append(style);
      });
    }, STATUS_BAR);
  });

  test.describe("with books", () => {
    test.use(
      onIphone(new FakeShelf(BOOKS, { related: [RELATED] }, 192).backend()),
    );

    test("sets Back and More where every other page has them", async ({
      page,
    }) => {
      await openSeries(page);
      const back = await boxOf(
        page.getByRole("link", { name: "Back to the library" }),
      );
      const more = await boxOf(
        page.locator("header").getByRole("button", { name: /^More/ }),
      );

      expect(back.x).toBe(PAGE_EDGE);
      expect(back.y).toBe(STATUS_BAR);
      expect(more.y).toBe(STATUS_BAR);
      expect(more.x + more.width).toBe(viewportOf(page).width - PAGE_EDGE);
    });

    test("starts the cover right under the bar", async ({ page }) => {
      await openSeries(page);
      const back = await boxOf(
        page.getByRole("link", { name: "Back to the library" }),
      );
      const cover = await boxOf(
        page
          .getByRole("heading", { level: 1 })
          .locator("xpath=../preceding-sibling::*[1]"),
      );

      expect(cover.y - (back.y + back.height)).toBeLessThanOrEqual(
        BAR_ROOM_BELOW + BAR_LINE,
      );
    });

    test("carries its grey ground to the page's end", async ({ page }) => {
      await openSeries(page);

      await expectGroundToTheEnd(page);
    });

    test("says why a series is in Also in your library in plain grey", async ({
      page,
    }) => {
      await openSeries(page);
      const related = page.getByRole("region", {
        name: "Also in your library",
      });
      const reason = related.getByText("Same writer");

      await expect(reason).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      await expect(related.locator("[data-slot=badge]")).toHaveCount(0);
      expect((await boxOf(reason)).x).toBe(
        (await boxOf(related.getByText("Sample Series 07"))).x,
      );
    });
  });

  test.describe("with its volumes in single chapters", () => {
    test.use({ backend: sampleLibraryOn("ios") });

    for (const scale of [1, LARGEST_TEXT_SCALE]) {
      test(`says whole under each cover which volume it is in, with text at ${String(scale * 100)}%`, async ({
        page,
      }) => {
        await setTextScale(page, scale);
        await page.goto(`/series/${sampleSeriesId(21)}`);
        const places = page.getByRole("main").getByText(/^In Volume \d/u);
        await expect(places.first()).toBeVisible();

        const cut = await places.evaluateAll((lines) =>
          lines
            .filter(
              (line) =>
                line.scrollWidth > line.clientWidth + 1 ||
                line.scrollHeight > line.clientHeight + 1,
            )
            .map((line) => line.textContent),
        );
        expect(cut).toEqual([]);
      });
    }
  });

  test.describe("while it is read in", () => {
    test.use(
      onIphone({
        ...new FakeShelf(BOOKS).backend(),
        seriesOverview: () => new Promise<never>(() => undefined),
      }),
    );

    test("fills the waiting blocks in the grey of its buttons", async ({
      page,
    }) => {
      await openSeries(page);

      await expect(page.locator("[data-slot=skeleton]").first()).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-native-button-secondary"),
      );
    });
  });

  test.describe("when it can't be read", () => {
    test.use(
      onIphone({
        ...new FakeShelf(BOOKS).backend(),
        seriesOverview: () => {
          throw new CommandFailure({
            code: "internal",
            message: "the catalog couldn't be read",
          });
        },
      }),
    );

    test("draws a bare accent glyph and a grey Try again on the grey ground", async ({
      page,
    }) => {
      await openSeries(page);
      const alert = page.getByRole("alert");
      const glyph = alert.locator("[data-icon=circle-alert]");
      const again = alert.getByRole("button", { name: "Try again" });

      expect((await boxOf(glyph)).width).toBeCloseTo(EMPTY_ICON, 0);
      await expect(glyph).toHaveCSS(
        "color",
        await tokenColour(page, "--color-accent"),
      );
      await expect(again).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-native-button-secondary"),
      );
      await expectGroundToTheEnd(page);
    });
  });

  test.describe("without a book", () => {
    test.use(onIphone(new FakeShelf([]).backend()));

    test("says so on the ground itself, its two buttons one above the other", async ({
      page,
    }) => {
      await openSeries(page);
      const words = page.getByText("No books in this series");
      const rescan = page.getByRole("button", { name: "Rescan the folder" });
      const show = page.getByRole("button", { name: "Show the folder" });

      await expect(words).toHaveCSS("font-size", "22px");
      await expect(page.locator("[data-icon=folder-search]")).toBeVisible();
      const first = await boxOf(rescan);
      const second = await boxOf(show);
      expect(second.y).toBeGreaterThan(first.y + first.height);
      expect(second.width).toBe(first.width);
      expect(second.height).toBe(first.height);
    });

    test("keeps its words and buttons inside a narrow iPhone at the largest text", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openSeries(page);

      await expect(page.getByText("No books in this series")).toBeVisible();
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
});
