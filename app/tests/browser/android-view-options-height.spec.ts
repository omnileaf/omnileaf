import type { Locator, Page } from "@playwright/test";

import type { LibraryDisplay } from "../../src/lib/ipc/bindings.ts";
import { boxOf, expect, framesPassed, settle, test } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { choose, openViewOptions, viewOptions } from "./view-options.ts";

const PHONE = { width: 426, height: 952 };
const TURNED = { width: 426, height: 500 };

const sample = sampleLibraryOn("android");
let display: LibraryDisplay;

test.use({
  backend: {
    ...sample,
    libraryView: async () => ({ ...(await sample.libraryView()), display }),
    setLibraryView: () => null,
  },
});

function displayRow(options: Locator): Locator {
  return options.getByRole("radiogroup", { name: "Display" });
}

/** Scrolls the sheet's options to their end and answers how far that was. */
function scrollToEnd(options: Locator): Promise<number> {
  return displayRow(options).evaluate((row) => {
    let scroller = row.parentElement;
    while (
      scroller !== null &&
      getComputedStyle(scroller).overflowY !== "auto"
    ) {
      scroller = scroller.parentElement;
    }
    scroller?.scrollTo({ top: scroller.scrollHeight });
    return scroller?.scrollTop ?? 0;
  });
}

async function openAt(page: Page, shown: LibraryDisplay): Promise<Locator> {
  display = shown;
  await page.setViewportSize(PHONE);
  await page.goto("/");
  return openViewOptions(page);
}

test.describe(
  "the View options sheet on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material sheet");
    });

    for (const [from, to] of [
      ["grid", "List"],
      ["list", "Grid"],
    ] as const) {
      test(`keeps the Display row under the finger when ${to} is chosen over ${from}`, async ({
        page,
      }) => {
        const options = await openAt(page, from);
        const row = await boxOf(displayRow(options));

        await choose(options, to);

        await expect(
          options.getByRole("radio", { name: to, exact: true }),
        ).toBeChecked();
        await framesPassed(page);
        await settle(options);
        expect(await boxOf(displayRow(options))).toEqual(row);
      });
    }

    test("keeps the Display row still in a sheet scrolled to its end", async ({
      page,
    }) => {
      const options = await openAt(page, "grid");
      expect(await scrollToEnd(options)).toBeGreaterThan(0);
      await expect(displayRow(options)).toBeInViewport({ ratio: 1 });
      const row = await boxOf(displayRow(options));

      await choose(options, "List");

      await framesPassed(page);
      expect(await boxOf(displayRow(options))).toEqual(row);
    });

    test("fits its options again when it is next opened", async ({ page }) => {
      const options = await openAt(page, "grid");
      const { height } = await boxOf(options);
      await choose(options, "List");
      await framesPassed(page);
      expect((await boxOf(options)).height).toBe(height);
      await page.keyboard.press("Escape");
      await expect(viewOptions(page)).toHaveCount(0);

      const again = await openViewOptions(page);

      expect((await boxOf(again)).height).toBeLessThan(height);
    });

    test("fits its options again once the phone is turned and turned back", async ({
      page,
    }) => {
      const options = await openAt(page, "grid");
      const { height } = await boxOf(options);
      await choose(options, "List");
      await framesPassed(page);
      expect((await boxOf(options)).height).toBe(height);

      await page.setViewportSize(TURNED);
      await expect
        .poll(async () => (await boxOf(options)).height)
        .toBeLessThan(TURNED.height);
      await page.setViewportSize(PHONE);

      await expect
        .poll(async () => (await boxOf(options)).height)
        .toBeLessThan(height);
      const turned = await boxOf(options);
      await page.keyboard.press("Escape");
      await expect(viewOptions(page)).toHaveCount(0);
      expect(await boxOf(await openViewOptions(page))).toEqual(turned);
    });

    test("scrolls no further than its options once the phone is turned and turned back", async ({
      page,
    }) => {
      const options = await openAt(page, "grid");
      await scrollToEnd(options);
      await choose(options, "List");
      await framesPassed(page);

      await page.setViewportSize(TURNED);
      await framesPassed(page);
      await page.setViewportSize(PHONE);
      await framesPassed(page);

      expect(await scrollToEnd(options)).toBe(0);
    });

    test("holds a scrolled sheet's options still while it slides away", async ({
      page,
    }) => {
      const options = await openAt(page, "grid");
      expect(await scrollToEnd(options)).toBeGreaterThan(0);
      await choose(options, "List");
      await framesPassed(page);
      const offsets = await options.evaluateHandle((sheet) => {
        const seen: number[] = [];
        const row = sheet.querySelector("[role=radiogroup]");
        const eachFrame = (): void => {
          if (row?.isConnected === true) {
            seen.push(
              Math.round(
                row.getBoundingClientRect().top -
                  sheet.getBoundingClientRect().top,
              ),
            );
            requestAnimationFrame(eachFrame);
          }
        };
        eachFrame();
        return seen;
      });

      await page.keyboard.press("Escape");
      await expect(viewOptions(page)).toHaveCount(0);

      const seen = await offsets.jsonValue();
      expect(seen.length).toBeGreaterThan(3);
      expect(new Set(seen).size).toBe(1);
    });
  },
);
