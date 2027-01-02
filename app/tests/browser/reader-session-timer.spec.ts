import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";
import {
  leaveBookmarkNotes,
  openBookmarkNotes,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";
import { stopTheClock } from "./stopped-clock.ts";

const SECOND = 1000;
const MENU_CLOSES_WITHIN = 500;
const FIVE_MINUTES = 300 * SECOND;
const WIDE = { width: 1280, height: 800 };
const COMPACT = { width: 390, height: 844 };

test.use({ backend: readerBackend(DEFAULT_BACKEND), reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  });
  await servePages(page);
  await page.clock.install();
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
});

/** Holds a clock installed before the book opened, as a timer set on the real clock would still run out and hide the controls. */
async function holdTheClock(page: Page): Promise<void> {
  await stopTheClock(page, SECOND);
}

async function openSession(page: Page): Promise<Locator> {
  const show = page.getByRole("button", { name: "Show the controls" });
  if (await show.isVisible()) {
    await show.click();
  }
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await showReadingSettingsTab(page, "Session");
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
  await page.clock.runFor(MENU_CLOSES_WITHIN);
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await session.getByRole("button", { name: "Start", exact: true }).click();
}

test(
  "keeps an exact timer across settings close, resize, pause and resume",
  { tag: "@native" },
  async ({ page }) => {
    await holdTheClock(page);
    let session = await openSession(page);
    const duration = session.getByRole("combobox", { name: "Duration" });
    await expect(duration).toHaveText("15 minutes");
    await expect(remaining(session)).toHaveAttribute("aria-valuenow", "900");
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
    await holdTheClock(page);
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

test.describe("a book in the library", () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [] }),
    },
  });

  test(
    "keeps the timer running while Bookmark notes takes the settings' place",
    { tag: "@native" },
    async ({ page }) => {
      await holdTheClock(page);
      const session = await openSession(page);
      await startFiveMinutes(page, session);

      await openBookmarkNotes(page);
      await expect(session).toHaveCount(0);
      await page.clock.fastForward(12 * SECOND);
      await leaveBookmarkNotes(page, "Session");

      await expect(remaining(session)).toHaveAttribute("aria-valuenow", "288");
    },
  );
});

test(
  "reminds once after returning to the book without taking focus or moving the page",
  { tag: "@native" },
  async ({ page }) => {
    await holdTheClock(page);
    const session = await openSession(page);
    await startFiveMinutes(page, session);
    await closeSettings(page);
    await page.clock.runFor(SECOND);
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
    await page.clock.setSystemTime(
      (await page.evaluate(() => Date.now())) + FIVE_MINUTES + SECOND,
    );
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
  await holdTheClock(page);
  const session = await openSession(page);
  await startFiveMinutes(page, session);
  await closeSettings(page);

  await page.clock.runFor(SECOND);
  await pressControl(page.getByRole("link", { name: /^Back/ }));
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

test("ignores forward and backward wall-clock corrections while reading", async ({
  page,
}) => {
  await holdTheClock(page);
  const session = await openSession(page);
  await startFiveMinutes(page, session);
  const start = await page.evaluate(() => Date.now());

  await page.clock.setSystemTime(start + FIVE_MINUTES);
  await page.clock.runFor(SECOND);
  await expect(remaining(session)).toHaveAttribute("aria-valuenow", "299");

  await page.clock.setSystemTime(start - FIVE_MINUTES);
  await page.clock.runFor(SECOND);
  await expect(remaining(session)).toHaveAttribute("aria-valuenow", "298");
});

test(
  "reading settings supports the timer by keyboard and passes axe",
  { tag: "@native" },
  async ({ page }) => {
    await holdTheClock(page);
    const session = await openSession(page);
    await page.clock.resume();
    const duration = session.getByRole("combobox", { name: "Duration" });
    await duration.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox", { name: "Duration" })).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");

    await expect(duration).toHaveText("30 minutes");
    await expect(duration).toBeFocused();
    expect(await accessibilityViolations(page)).toEqual([]);
  },
);

test.describe("with a persistent low-space warning", { tag: "@native" }, () => {
  test.skip(
    ({ platform }) => platform !== "android",
    "Android queues notices one at a time",
  );
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      checkStorage: () => ({
        omnileafBytes: 1_400_000_000,
        cachedPagesBytes: 1_200_000_000,
        coversBytes: 200_000_000,
        freeBytes: 1_100_000_000,
        totalBytes: 128_000_000_000,
        isLow: true,
      }),
    },
  });

  test("shows the reminder without covering or queuing behind the warning", async ({
    page,
  }) => {
    await page.goto("/");
    const warning = page
      .getByRole("listitem")
      .filter({ hasText: "Almost out of space" });
    await expect(
      warning.getByRole("button", { name: "Free up space" }),
    ).toBeVisible();
    await page.evaluate((path) => {
      const link = document.createElement("a");
      link.href = path;
      document.body.append(link);
      link.click();
      link.remove();
    }, `/read/${BOOK_ID}`);
    const image = page.getByRole("img", { name: "Page 1", exact: true });
    await expect(image).toBeVisible();
    await holdTheClock(page);
    const session = await openSession(page);
    await page
      .getByRole("dialog", { name: "Reading settings" })
      .getByRole("button", { name: "Expand", exact: true })
      .click();
    await startFiveMinutes(page, session);
    await closeSettings(page);
    await page.clock.runFor(SECOND);
    const heading = page.getByRole("heading", { level: 1 });
    await heading.focus();

    await page.clock.fastForward(FIVE_MINUTES);

    const reminder = page.getByText(
      "Time’s up. Keep reading or take a break.",
      { exact: true },
    );
    await expect(reminder).toHaveCount(1);
    await expect(
      page.getByRole("status").filter({ has: reminder }),
    ).toBeVisible();
    await expect(heading).toBeFocused();
    await expect(image).toBeVisible();
    const action = warning.getByRole("button", { name: "Free up space" });
    await action.click({ trial: true });
    const warningBox = await warning.boundingBox();
    const reminderBox = await reminder.boundingBox();
    expect(warningBox?.y ?? 0).toBeGreaterThan(
      (reminderBox?.y ?? 0) + (reminderBox?.height ?? 0),
    );

    await page.clock.fastForward(10 * SECOND);
    await expect(reminder).toHaveCount(0);
    await expect(action).toBeVisible();
    await warning.getByRole("button", { name: "Dismiss" }).click();
    await page.clock.runFor(SECOND);
    await expect(reminder).toHaveCount(0);
    await expect(image).toBeVisible();
  });
});
