import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  openLongStrip,
  readerBackend,
  servePages,
  tallStripBook,
} from "./reader-book.ts";

const SHARED = "omnileaf.readerSettings.all";
const SERIES = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;
const READER_FILTER = "Page filter";

function setting(page: Page): Locator {
  return page.getByRole("combobox", { name: READER_FILTER });
}

async function openSettings(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await expect(setting(page)).toBeVisible();
  await settle(
    page
      .getByRole("dialog", { name: "Reading settings" })
      .or(page.getByRole("complementary", { name: "Reading settings" })),
  );
}

async function choose(page: Page, name: string): Promise<void> {
  await setting(page).click();
  await page.getByRole("option", { name, exact: true }).click();
}

async function savedLook(page: Page): Promise<Record<string, string | null>> {
  return page.evaluate(
    (keys) =>
      Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
    [SHARED, SERIES, `omnileaf.readerSettings.scope.${BOOK_SERIES_ID}`],
  );
}

test.describe("page filters", { tag: "@native" }, () => {
  test.use({ backend: readerBackend(DEFAULT_BACKEND) });

  test("previews artwork, cancels without saving, and remembers an applied filter", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const artwork = page.locator('img[alt="Page 1"][data-decoded]');
    await expect(artwork).toBeVisible();
    await openSettings(page);
    const initial = await savedLook(page);
    const source = await artwork.getAttribute("src");

    await choose(page, "Paper");
    await expect(artwork).toHaveCSS(
      "filter",
      "sepia(0.24) saturate(0.85) brightness(0.96)",
    );
    await expect(setting(page)).toHaveCSS("filter", "none");
    expect(await savedLook(page)).toEqual(initial);

    await page.getByRole("button", { name: "Cancel filter preview" }).click();
    await expect(artwork).toHaveCSS("filter", "none");
    await expect(setting(page)).toHaveText("Original");
    await expect(setting(page)).toBeFocused();
    expect(await savedLook(page)).toEqual(initial);

    await page.getByRole("radio", { name: /^This series/u }).click();
    const beforeApply = await savedLook(page);
    await choose(page, "Greyscale");
    await page.getByRole("button", { name: "Apply filter" }).click();
    const applied = await savedLook(page);
    expect(applied[SERIES]).toContain('"pageFilter":"greyscale"');
    expect(applied[SHARED]).toEqual(beforeApply[SHARED]);
    await choose(page, "High contrast");
    await expect(artwork).toHaveCSS("filter", "contrast(1.38)");
    await page.getByRole("button", { name: "Cancel filter preview" }).click();
    await expect(artwork).toHaveCSS("filter", "grayscale(1)");
    await expect(artwork).toHaveAttribute("src", source ?? "");
    await expect(page.locator("[data-shown-page]")).toHaveAttribute(
      "data-shown-page",
      "1",
    );

    await page.reload();
    await expect(artwork).toHaveCSS("filter", "grayscale(1)");
  });

  for (const pageTurn of ["slide", "instant"] as const) {
    test(`filters both pages of a spread and keeps its position with ${pageTurn}`, async ({
      page,
    }) => {
      await page.addInitScript(
        ({ key, turn }) => {
          localStorage.setItem(
            key,
            JSON.stringify({ layout: "two", pageTurn: turn }),
          );
          localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
        },
        { key: SHARED, turn: pageTurn },
      );
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("img", { name: "Page 1", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("ArrowRight");
      const left = page.getByRole("img", { name: "Page 2", exact: true });
      const right = page.getByRole("img", { name: "Page 3", exact: true });
      await expect(left).toBeVisible();
      await expect(right).toBeVisible();
      await page.keyboard.press("m");
      await openSettings(page);

      await setting(page).press("Enter");
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");

      await expect(left).toHaveCSS("filter", "contrast(1.38)");
      await expect(right).toHaveCSS("filter", "contrast(1.38)");
      await page.keyboard.press("Escape");
      await expect(setting(page)).toBeHidden();
      await expect(left).toHaveCSS("filter", "none");
      await expect(right).toHaveCSS("filter", "none");
      await expect(page.locator("[data-shown-page]")).toHaveAttribute(
        "data-shown-page",
        "2",
      );
    });
  }

  test("leaves private stand-in pages unfiltered", async ({ page }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, JSON.stringify({ pageFilter: "highContrast" }));
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({
          activity: { kind: "on" },
          options: {
            blankReaderPages: true,
            showLabel: true,
            turnOffAfterAnHour: false,
          },
        }),
      );
    }, SHARED);
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toHaveCSS("filter", "none");
    await expect(page.locator("[data-shown-page] img")).toHaveCount(0);
  });
});

test.describe("phone drawer filter focus", { tag: "@native" }, () => {
  test.use({ backend: readerBackend(DEFAULT_BACKEND) });
  test.skip(({ platform }) => platform !== "ios" && platform !== "android");

  for (const action of ["Cancel filter preview", "Apply filter"] as const) {
    test(`reveals the clipped trigger after ${action}`, async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      });
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await openSettings(page);
      await choose(page, "Sepia");
      const trigger = setting(page);
      const button = page.getByRole("button", { name: action });
      await button.scrollIntoViewIfNeeded();
      await trigger.evaluate((element) => {
        const scroller = element.closest(".overflow-y-auto");
        if (scroller === null) {
          throw new Error("No settings scroller");
        }
        scroller.scrollTop +=
          element.getBoundingClientRect().bottom -
          scroller.getBoundingClientRect().top +
          1;
      });
      await expect(trigger).not.toBeInViewport();
      await expect(button).toBeInViewport({ ratio: 1 });

      await button.click();

      await expect(trigger).toBeFocused();
      await expect(trigger).toBeInViewport({ ratio: 1 });
    });
  }
});

test.describe("long-strip page filters", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => ({
        ...tallStripBook(),
        reading: { state: "started", page: 14 },
        startPage: 13,
      }),
    },
  });

  test("filters mid-strip artwork through inheritance and preserves the offset", async ({
    page,
  }) => {
    await openLongStrip(page);
    const strip = page.locator("[data-strip]");
    const artwork = strip.locator('img[alt="Page 14"]');
    await expect(artwork).toBeInViewport();
    await openSettings(page);

    const before = await strip.evaluate((element) => element.scrollTop);
    expect(before).toBeGreaterThan(0);

    await choose(page, "Sepia");

    await expect(artwork).toHaveCSS("filter", "sepia(0.94)");
    await expect(strip).toHaveCSS("filter", "none");
    await expect(strip.locator('img[style*="filter"]')).toHaveCount(0);
    expect(await strip.evaluate((element) => element.scrollTop)).toBe(before);

    await page.getByRole("button", { name: "Cancel filter preview" }).click();
    await expect(artwork).toHaveCSS("filter", "none");
    expect(await strip.evaluate((element) => element.scrollTop)).toBe(before);
  });
});
