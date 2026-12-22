import type { Locator, Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  pauseTheClock,
  readerBackend,
  servePages,
} from "./reader-book.ts";

const SECOND = 1000;
const FIVE_MINUTES = 300 * SECOND;
const WIDE = { width: 1280, height: 800 };
const COMPACT = { width: 390, height: 844 };

test.use({ backend: readerBackend(DEFAULT_BACKEND), reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
});

async function openSession(page: Page): Promise<Locator> {
  const show = page.getByRole("button", { name: "Show the controls" });
  if (await show.isVisible()) {
    await show.click();
  }
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  return page.getByRole("region", { name: "Session", exact: true });
}

async function closeSettings(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: /^(Close reading settings|Done)$/ })
    .click();
}

function remaining(session: Locator): Locator {
  return session.getByRole("progressbar", { name: "Time remaining" });
}

async function startFiveMinutes(page: Page, session: Locator): Promise<void> {
  await session.getByRole("combobox", { name: "Duration" }).click();
  await page.getByRole("option", { name: "5 minutes", exact: true }).click();
  await session.getByRole("button", { name: "Start", exact: true }).click();
}

test(
  "keeps an exact timer across settings close, resize, pause and resume",
  { tag: "@native" },
  async ({ page }) => {
    let session = await openSession(page);
    const duration = session.getByRole("combobox", { name: "Duration" });
    await expect(duration).toHaveText("15 minutes");
    await expect(remaining(session)).toHaveAttribute("aria-valuenow", "900");
    await pauseTheClock(page);
    await startFiveMinutes(page, session);

    await expect(duration).toBeDisabled();
    await closeSettings(page);
    await page.clock.fastForward(12 * SECOND);
    session = await openSession(page);
    await expect(remaining(session)).toHaveAttribute("aria-valuenow", "288");
    await session.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(duration).toBeEnabled();

    const original = page.viewportSize();
    await page.clock.resume();
    await page.setViewportSize(original?.width === WIDE.width ? COMPACT : WIDE);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SECOND);
    await page.clock.fastForward(50 * SECOND);
    await expect(remaining(session)).toHaveAttribute("aria-valuenow", "288");
    await session.getByRole("button", { name: "Resume", exact: true }).click();
    await page.clock.fastForward(SECOND);
    await expect(remaining(session)).toHaveAttribute("aria-valuenow", "287");
    await session.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(remaining(session)).toHaveAttribute("aria-valuenow", "300");
    await expect(
      session.getByRole("button", { name: "Start", exact: true }),
    ).toBeVisible();
  },
);

test(
  "reminds once after returning to the book without taking focus or moving the page",
  { tag: "@native" },
  async ({ page }) => {
    const session = await openSession(page);
    await pauseTheClock(page);
    await startFiveMinutes(page, session);
    await closeSettings(page);
    const heading = page.getByRole("heading", { level: 1 });
    await heading.focus();
    const reminder = page.getByText(
      "Time’s up. Keep reading or take a break.",
      { exact: true },
    );

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.fastForward(FIVE_MINUTES + SECOND);
    await expect(reminder).toHaveCount(0);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await expect(reminder).toHaveCount(1);
    await expect(reminder).toBeVisible();
    await expect(heading).toBeFocused();
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    const reopened = await openSession(page);
    await expect(remaining(reopened)).toHaveAttribute("aria-valuenow", "0");
  },
);

test("clears a running timer when leaving and reopening a book", async ({
  page,
}) => {
  const session = await openSession(page);
  await pauseTheClock(page);
  await startFiveMinutes(page, session);
  await closeSettings(page);

  await page.clock.runFor(SECOND);
  await page.getByRole("link", { name: /^Back/ }).click();
  await expect(page).not.toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
  await page.clock.fastForward(FIVE_MINUTES);
  await expect(
    page.getByText("Time’s up. Keep reading or take a break."),
  ).toHaveCount(0);

  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  const reopened = await openSession(page);
  await expect(remaining(reopened)).toHaveAttribute("aria-valuenow", "900");
});
