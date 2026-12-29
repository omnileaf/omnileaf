import type { Locator, Page } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { boxOf, expect, framesPassed, test } from "./fixtures.ts";
import {
  entry,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";
import { groupToggle } from "./history-group.ts";
import { waitForTheBook } from "./reader-book.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const GROUPED = 4;
const OTHER_GROUPED = 11;
const SLACK_PX = 2;
const SHORT_SCREEN = 600;
const FIRST_OF_FILLERS = 20;
const FILLERS = 10;

function readIn(series: number, book: number, startedAt: string): WireEntry {
  return {
    ...entry(series, startedAt, { state: "end" }),
    book: sampleBookId(series, book),
    bookTitle: `Volume ${String(book)}`,
    series: sampleSeriesId(series),
  };
}

const BOOKS: readonly WireEntry[] = [
  ...Array.from({ length: FILLERS }, (_, at) =>
    readIn(FIRST_OF_FILLERS + at, 1, `2026-10-08T21:${String(50 - at)}:00Z`),
  ),
  readIn(GROUPED, 3, "2026-10-08T12:00:00Z"),
  readIn(GROUPED, 2, "2026-10-08T11:00:00Z"),
  readIn(OTHER_GROUPED, 2, "2026-10-08T10:00:00Z"),
  readIn(OTHER_GROUPED, 1, "2026-10-08T09:00:00Z"),
  ...Array.from({ length: FILLERS }, (_, at) =>
    readIn(
      FIRST_OF_FILLERS + FILLERS + at,
      1,
      `2026-10-07T21:${String(50 - at)}:00Z`,
    ),
  ),
];

const OPENED = `a[href="/read/${sampleBookId(GROUPED, 2)}"]`;

function group(page: Page, series: number): Locator {
  return groupToggle(page, series, 2);
}

function historyOn(platform: Platform) {
  return {
    ...sampleLibraryOn(platform),
    readingHistory: () => ({ entries: [...BOOKS], next: null }),
  };
}

async function leaveForTheBook(page: Page): Promise<number> {
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.setViewportSize({
    width: page.viewportSize()?.width ?? 0,
    height: SHORT_SCREEN,
  });
  await page.goto("/history");
  await group(page, GROUPED).click();
  await expect(group(page, GROUPED)).toHaveAttribute("aria-expanded", "true");
  const opened = page.locator(OPENED);
  await opened.evaluate((link) => {
    link.scrollIntoView({ block: "center" });
  });
  await framesPassed(page);
  const { y } = await boxOf(opened);
  expect(
    await page.getByRole("main").evaluate(({ scrollTop }) => scrollTop),
  ).toBeGreaterThan(0);

  await opened.evaluate((link) => {
    if (link instanceof HTMLElement) {
      link.click();
    }
  });

  await expect(page).toHaveURL(/\/read\//);
  await waitForTheBook(page);
  return y;
}

async function expectAsLeft(page: Page, y: number): Promise<void> {
  await expect(page).toHaveURL(/\/history$/);
  await expect(group(page, GROUPED)).toHaveAttribute("aria-expanded", "true");
  await expect(group(page, OTHER_GROUPED)).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect
    .poll(async () => Math.abs((await boxOf(page.locator(OPENED))).y - y))
    .toBeLessThanOrEqual(SLACK_PX);
}

const WAYS_BACK = [
  { way: "the system's Back", goBack: (page: Page) => page.goBack() },
  {
    way: "the reader's own Back",
    goBack: (page: Page) =>
      page
        .getByRole("link", { name: "Back to History", exact: true })
        .press("Enter"),
  },
] as const;

function comesBackAsLeft(): void {
  for (const { way, goBack } of WAYS_BACK) {
    test(`shows History as it was left, by ${way}`, async ({ page }) => {
      await serveSampleArt(page);
      const y = await leaveForTheBook(page);

      await goBack(page);

      await expectAsLeft(page, y);
    });
  }
}

test.describe("on an Android phone", { tag: "@native" }, () => {
  test.use({ backend: historyOn("android") });
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's ways back");
  });

  comesBackAsLeft();

  test("draws the group open from the first frame of the list", async ({
    page,
  }) => {
    await serveSampleArt(page);
    await leaveForTheBook(page);
    await page.evaluate((name) => {
      const seen: string[] = [];
      Reflect.set(window, "groupFrames", seen);
      const eachFrame = (): void => {
        for (const button of document.querySelectorAll<HTMLElement>(
          "main [data-history-series]",
        )) {
          if (button.closest("li")?.textContent.trim().startsWith(name)) {
            const panel = document.getElementById(
              button.getAttribute("aria-controls") ?? "",
            );
            seen.push(
              `${button.ariaExpanded ?? ""} ${String(panel?.offsetHeight)}`,
            );
          }
        }
        requestAnimationFrame(eachFrame);
      };
      requestAnimationFrame(eachFrame);
    }, seriesTitle(GROUPED));

    await page.goBack();

    const frames = () =>
      page.evaluate(() => Reflect.get(window, "groupFrames") as string[]);
    await expect.poll(async () => (await frames()).length).toBeGreaterThan(12);
    const drawn = new Set(await frames());
    expect(drawn.size).toBe(1);
    expect([...drawn][0]).toMatch(/^true [1-9]/);
  });

  test("opens History afresh, its groups closed, from its tab", async ({
    page,
  }) => {
    await serveSampleArt(page);
    await leaveForTheBook(page);
    await page.goBack();
    const tabs = page.getByRole("navigation", { name: "Main" });
    await tabs.getByRole("link", { name: "Library" }).click();
    await expect(page).toHaveURL(/\/$/);

    await tabs.getByRole("link", { name: "History" }).click();

    await expect(group(page, GROUPED)).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});

for (const [held, viewport] of [
  ["upright", { width: 820, height: 1180 }],
  ["sideways", { width: 1280, height: 800 }],
] as const) {
  test.describe(`on an Android tablet held ${held}`, { tag: "@native" }, () => {
    test.use({ backend: historyOn("android"), viewport });
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's ways back");
    });

    comesBackAsLeft();
  });
}

test.describe("on an iPhone", { tag: "@native" }, () => {
  test.use({ backend: historyOn("ios") });
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone's ways back");
  });

  comesBackAsLeft();
});

test.describe("on a desktop", () => {
  test.use({ backend: historyOn("linux") });
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "a desktop window");
  });

  comesBackAsLeft();
});
