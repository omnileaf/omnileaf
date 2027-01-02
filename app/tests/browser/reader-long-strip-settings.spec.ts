import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  openLongStrip,
  pressControl,
  tallStripBackend,
} from "./reader-book.ts";

const LOOK_KEY = "omnileaf.readerSettings.all";

test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

async function openSettings(page: Page): Promise<Locator> {
  await openLongStrip(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  return page.getByRole("region", { name: "Reading" });
}

test("sets a long strip's reading, screen and end of a book in its own sections", async ({
  page,
}) => {
  const reading = await openSettings(page);

  await expect(reading.getByRole("group", { name: "Apply to" })).toBeVisible();
  await expect(
    reading.getByRole("combobox", { name: "Reading mode" }),
  ).toHaveValue("automatic");
  await expect(
    reading.getByRole("group", { name: "Tap to scroll" }),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "Page layout" })).toHaveCount(0);
  const screen = page.getByRole("region", { name: "Screen" });
  await expect(
    screen.getByRole("switch", { name: "Keep the screen on" }),
  ).toBeVisible();
  await expect(
    screen.getByRole("slider", { name: "Brightness" }),
  ).toBeVisible();
  const endOfBook = page.getByRole("region", { name: "End of a book" });
  await expect(
    endOfBook.getByRole("switch", { name: "Book summary" }),
  ).toBeVisible();
  await expect(
    endOfBook.getByRole("switch", { name: "Skip Up next" }),
  ).toBeVisible();
});

test("says the middle always shows the controls, and keeps only it once Tap to scroll is off", async ({
  page,
}) => {
  const reading = await openSettings(page);
  await expect(
    reading.getByText("The middle always shows the controls."),
  ).toBeVisible();

  await reading
    .getByRole("group", { name: "Tap to scroll" })
    .getByRole("radio", { name: "Off" })
    .click();

  await expect(page.getByRole("button", { name: "Scroll down" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Scroll up" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Hide the controls" }),
  ).toHaveCount(1);
  const stored = await page.evaluate(
    (key) => localStorage.getItem(key),
    LOOK_KEY,
  );
  expect(JSON.parse(stored ?? "{}")).toMatchObject({ tapToScroll: "off" });
});

test("keeps the strip on the current page while its height changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 760 });
  await openLongStrip(page);
  const strip = page.locator("[data-strip]");
  const artwork = strip.getByRole("img", { name: "Page 2", exact: true });
  await artwork.locator("..").evaluate((element) => {
    const strip = element.closest("[data-strip]");
    if (strip !== null && element instanceof HTMLElement) {
      strip.scrollTop = element.offsetTop + element.offsetHeight / 5;
    }
  });
  const position = page.getByRole("slider", { name: "Page", exact: true });
  await expect(position).toHaveValue("2");
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  const rotate = page.getByRole("button", { name: "Rotate", exact: true });
  const preview = strip.locator('img[alt="Page 2"]');
  const centreInPage = () =>
    preview.evaluate((element) => {
      const surface = element.closest("[data-strip]");
      const page = element.parentElement;
      if (surface === null || page === null) {
        throw new Error("Missing strip page");
      }
      const viewport = surface.getBoundingClientRect();
      const artwork = page.getBoundingClientRect();
      return (
        (viewport.top + viewport.height / 2 - artwork.top) / artwork.height
      );
    });
  const share = await centreInPage();

  await rotate.click();
  await expect(preview).toHaveCSS("rotate", "90deg");
  await expect.poll(centreInPage).toBeCloseTo(share, 1);
  await page.keyboard.press("Escape");

  const bounds = await boxOf(artwork);
  expect(bounds.width / bounds.height).toBeCloseTo(3);
  await expect(position).toHaveValue("2");
  await expect.poll(centreInPage).toBeCloseTo(share, 1);

  for (const width of [540, 900]) {
    await page.setViewportSize({ width, height: 760 });
    await expect.poll(centreInPage).toBeCloseTo(share, 1);
    await expect(position).toHaveValue("2");
    await expect(preview).toHaveCSS("rotate", "90deg");
  }

  await strip
    .locator('img[alt="Page 3"]')
    .locator("..")
    .evaluate((element) => {
      element.scrollIntoView({ block: "start" });
    });
  await expect(position).toHaveValue("3");
  await expect(preview).toHaveCSS("rotate", "none");
});
