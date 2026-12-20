import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { entry, seriesTitle, THURSDAY_EVENING } from "./history-entries.ts";

const EARLIER_BOOK = 2;
const TODAYS_BOOK = 4;
const REPORT_MADE_AT = Date.UTC(2026, 9, 15, 18, 5);

const BRITISH_REPORT = /^15 October 2026.* 18:05$/;
const DATE_ORDERS = [
  { locale: "en-GB", day: "1 Oct", report: BRITISH_REPORT },
  { locale: "en-US", day: "Oct 1", report: /^October 15, 2026.* 6:05\s?PM$/ },
  { locale: "de-DE", day: "1 Oct", report: BRITISH_REPORT },
  { locale: "de", day: "1 Oct", report: BRITISH_REPORT },
] as const;

test.use({
  timezoneId: "UTC",
  backend: {
    ...DEFAULT_BACKEND,
    readingHistory: () => ({
      entries: [
        entry(TODAYS_BOOK, "2026-10-08T18:05:00.000Z", {
          state: "page",
          page: 5,
          pageCount: 24,
        }),
        entry(EARLIER_BOOK, "2026-10-01T20:00:00.000Z", {
          state: "page",
          page: 3,
          pageCount: 24,
        }),
      ],
      next: null,
    }),
  },
});

async function earlierLine(page: Page): Promise<string> {
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  const row = page
    .getByRole("listitem")
    .filter({ hasText: seriesTitle(EARLIER_BOOK) });
  await expect(row).toBeVisible();
  return (await row.getByText(/page 3 of 24/).textContent()) ?? "";
}

for (const order of DATE_ORDERS) {
  test.describe(`dates on a device set to ${order.locale}`, () => {
    test.use({ locale: order.locale });

    test("writes History's dates in English, in the order of the device's region", async ({
      page,
    }) => {
      const line = await earlierLine(page);

      expect(line).toContain(order.day);
      expect(line).toContain("page 3 of 24");
    });

    test("writes a report's date in English in the device's order, its time on the device's clock", async ({
      page,
    }) => {
      await page.addInitScript(
        (kept) => {
          window.localStorage.setItem("omnileaf.yourReports", kept);
        },
        JSON.stringify([{ code: "R-2QX9", madeAtMs: REPORT_MADE_AT }]),
      );
      await page.goto("/settings/about/reports");
      const made = page
        .getByRole("list", { name: "Your reports" })
        .getByRole("listitem")
        .first()
        .locator("span")
        .first();

      await expect(made).toHaveText(order.report);
    });
  });
}

test.describe("dates in the pseudo-locale on a British device", () => {
  test.use({ locale: "en-GB" });

  test("writes History's dates as a British device does", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.clock.setFixedTime(THURSDAY_EVENING);
    await page.goto("/history");
    const row = page
      .getByRole("listitem")
      .filter({ hasText: seriesTitle(EARLIER_BOOK) });

    await expect(row).toContainText("1 Oct");
  });
});

test.describe("times on a British device", () => {
  test.use({ locale: "en-GB" });

  test("writes History's times on the clock a report's time uses", async ({
    page,
  }) => {
    await page.clock.setFixedTime(THURSDAY_EVENING);
    await page.goto("/history");
    const row = page
      .getByRole("listitem")
      .filter({ hasText: seriesTitle(TODAYS_BOOK) });

    await expect(row).toContainText("page 5 of 24 · 18:05");
  });
});
