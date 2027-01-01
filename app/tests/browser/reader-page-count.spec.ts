import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  pressControl,
  READER_MORE,
  openLongStrip,
  readerBook,
  servePages,
  tallStripBook,
} from "./reader-book.ts";
import { ReaderChoice } from "./reading-settings-tabs.ts";

function pageCountSwitch(page: Page): Locator {
  return page.getByRole("switch", { name: "Show page count", exact: true });
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
}

async function closeSettings(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: /^(Close reading settings|Done)$/ })
    .click();
  await expect(pageCountSwitch(page)).toBeHidden();
}

async function expectHorizontalScrub(page: Page): Promise<void> {
  const slider = page.getByRole("slider", { name: "Page" });
  const preview = page.locator("[data-reader-scrub-count]");
  const nearby = page.getByRole("list", { name: "Nearby pages" });
  await expect(page.locator("[data-reader-count]")).toHaveCount(0);
  await expect(preview).toHaveCount(0);
  const bounds = await boxOf(slider);
  const y = bounds.y + bounds.height / 2;

  await page.mouse.move(bounds.x + bounds.width / 5, y);
  await page.mouse.down();
  try {
    await page.mouse.move(bounds.x + (bounds.width * 2) / 3, y);
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 20 of 30");
    await expect(nearby).toHaveCount(0);
    await expect(preview).toBeVisible();
    await expect(preview).toHaveText("20 / 30");
    expect(await boxOf(slider)).toEqual(bounds);
  } finally {
    await page.mouse.up();
  }

  await expect(slider).toHaveAttribute("aria-valuetext", "Page 20 of 30");
  await expect(
    page.getByRole("img", { name: "Page 20", exact: true }),
  ).toBeInViewport();
  await expect(preview).toHaveCount(0);
}

test.describe("the reader page count", { tag: "@native" }, () => {
  test.use({
    backend: { ...DEFAULT_BACKEND, openBook: () => readerBook(NOT_STARTED) },
    reducedMotion: "reduce",
  });

  test("hides passive counts live and after reopening while keeping page navigation", async ({
    page,
    platform,
  }) => {
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const slider = page.getByRole("slider", { name: "Page" });
    const dockCount = page.locator("[data-reader-count]");
    const restingCount = page.locator("[data-reader-resting-count]");
    const headerCount = page
      .locator("main header")
      .getByText(/Page 1 of 30|1 of 30/);
    const hide = page.getByRole("button", {
      name: "Hide the controls",
      exact: true,
    });
    const show = page.getByRole("button", {
      name: "Show the controls",
      exact: true,
    });
    await expect(dockCount).toHaveText("1 / 30");
    if (platform !== undefined) {
      await expect(headerCount).toBeVisible();
    }
    const sliderWithCount = await boxOf(slider);
    await hide.click();
    await expect(restingCount).toBeVisible();
    await show.click();

    await openSettings(page);
    await expect(pageCountSwitch(page)).toBeChecked();
    await pageCountSwitch(page).click();
    await closeSettings(page);

    await expect(dockCount).toHaveCount(0);
    await expect(headerCount).toHaveCount(0);
    expect((await boxOf(slider)).width).toBeGreaterThan(sliderWithCount.width);
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 1 of 30");
    if (platform === undefined) {
      await hide.click();
    }
    await expect(show).toBeVisible();
    await expect(restingCount).toHaveCount(0);
    await show.click();
    await page.reload();
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 1 of 30");
    await expect(dockCount).toHaveCount(0);

    await slider.focus();
    const nearby = page.getByRole("list", { name: "Nearby pages" });
    await expect(nearby.getByRole("button", { name: "Page 2" })).toBeVisible();

    await pressControl(page.getByRole("button", { name: READER_MORE }));
    const more = page.getByRole("menu").or(page.getByRole("dialog"));
    await expect(more.getByText(/Page 1 of 30/)).toHaveCount(0);
    await settle(more.first());
    await page
      .getByRole("menuitem", { name: "Jump to page" })
      .or(page.getByRole("button", { name: "Jump to page" }))
      .click();
    const dialog = page.getByRole("dialog", { name: "Jump to page" });
    const input = dialog.getByRole("textbox", { name: "Page number" });
    await input.fill("9");
    await input.press("Enter");
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 9 of 30");
    await pressControl(page.getByRole("button", { name: "Return to page 1" }));
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 1 of 30");

    await openSettings(page);
    await expect(pageCountSwitch(page)).not.toBeChecked();
    await pageCountSwitch(page).click();
    await closeSettings(page);
    await expect(dockCount).toHaveText("1 / 30");
  });

  test("shows the aimed page during a scrub with previews and idle counts off", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ showsPageCount: false, layout: "one" }),
      );
      localStorage.setItem(
        "omnileaf.smartFeatures",
        JSON.stringify({ showsPagePreviews: false }),
      );
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);

    await expectHorizontalScrub(page);
  });

  test("inherits the Reader default and can override it for this series", async ({
    page,
  }) => {
    await page.goto("/settings/reading");
    await expect(pageCountSwitch(page)).toBeChecked();
    await pageCountSwitch(page).click();

    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const dockCount = page.locator("[data-reader-count]");
    await expect(page.getByRole("slider", { name: "Page" })).toBeVisible();
    await expect(dockCount).toHaveCount(0);
    await openSettings(page);
    await new ReaderChoice(page.locator("[data-reader-settings]"), {
      field: "Apply to",
    }).choose("This series");
    await expect(pageCountSwitch(page)).not.toBeChecked();
    await pageCountSwitch(page).click();
    await closeSettings(page);
    await expect(dockCount).toHaveText("1 / 30");

    await page.goto("/settings/reading");
    await expect(pageCountSwitch(page)).not.toBeChecked();
    await page.goto(`/read/${BOOK_ID}`);
    await expect(dockCount).toHaveText("1 / 30");
  });
});

test.describe("the long strip page count", { tag: "@native" }, () => {
  test.use({
    backend: { ...DEFAULT_BACKEND, openBook: () => tallStripBook(null) },
    reducedMotion: "reduce",
  });

  test("hides the idle count and keeps the slider's page value", async ({
    page,
    platform,
  }) => {
    await openLongStrip(page, {
      "omnileaf.smartFeatures": JSON.stringify({ showsPagePreviews: false }),
    });
    const slidesDown = platform === "android" || platform === "ios";
    const slider = page.getByRole("slider", { name: "Page" });
    const count = page.locator(
      slidesDown ? "[data-scrubber-count]" : "[data-reader-count]",
    );
    await expect(count).toBeVisible();

    await openSettings(page);
    await expect(pageCountSwitch(page)).toBeChecked();
    await pageCountSwitch(page).click();
    await closeSettings(page);

    await expect(count).toHaveCount(0);
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 1 of 30");
    await slider.press(slidesDown ? "ArrowDown" : "ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 2 of 30");

    if (slidesDown) {
      const { x, y, width, height } = await boxOf(
        page.locator("[data-scrubber]"),
      );
      const middle = x + width / 2;
      await page.mouse.move(middle, y + height / 2);
      await page.mouse.down();
      try {
        await page.mouse.move(middle, y + height * 0.75);
        await expect(count).toHaveText(/\d+ \/ 30/);
      } finally {
        await page.mouse.up();
      }
      await expect(count).toHaveCount(0);
    } else {
      await expectHorizontalScrub(page);
    }
  });
});
