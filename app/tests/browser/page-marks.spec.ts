import type { Page } from "@playwright/test";

import type { BackSwipe } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const SERIES = `/series/${sampleSeriesId(21)}`;
const SERIES_TITLE = "Sample Series 21";
const VOLUME_PAGE = `${SERIES}/volume/2`;
const CHAPTER_SEVEN = "Volume 2 · Chapter 7";
const HISTORY = "/history";
const LIBRARY = "/";
const SCREEN_CORNER_PX = 32;
const HALFWAY = 0.5;
const PAUSED_AFTER_MS = 1000;

interface PageMarks {
  readonly heroBar: boolean;
  readonly picking: boolean;
  readonly pickingBar: boolean;
  readonly strayMarks: number;
}

const NO_MARKS: PageMarks = {
  heroBar: false,
  picking: false,
  pickingBar: false,
  strayMarks: 0,
};
const HERO_BAR_ONLY: PageMarks = { ...NO_MARKS, heroBar: true };
const PICKING_UNDER_A_HERO_BAR: PageMarks = {
  heroBar: true,
  picking: true,
  pickingBar: true,
  strayMarks: 0,
};

let gestures: FakeChannel<BackSwipe> | undefined;

test.use({
  backend: {
    ...sampleLibraryOn("android"),
    watchBackSwipes: (channel) => {
      gestures = channel;
      return null;
    },
  },
});

test.beforeEach(({ platform }) => {
  test.skip(platform !== "android", "Android phones pick in place");
  gestures = undefined;
});

function marksOf(page: Page): Promise<PageMarks> {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    const pageMarks = "[data-holds-hero-bar], [data-holds-picking]";
    return {
      heroBar: main?.hasAttribute("data-holds-hero-bar") ?? false,
      picking: main?.hasAttribute("data-holds-picking") ?? false,
      pickingBar: document.documentElement.hasAttribute(
        "data-holds-picking-bar",
      ),
      strayMarks: [...document.querySelectorAll(pageMarks)].filter(
        (marked) => marked !== main,
      ).length,
    };
  });
}

async function expectMarks(page: Page, marks: PageMarks): Promise<void> {
  await expect.poll(() => marksOf(page)).toEqual(marks);
}

async function openInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page).toHaveURL(path);
}

async function openVolumePage(page: Page): Promise<void> {
  await page.goto(VOLUME_PAGE);
  await expect(
    page.getByRole("button", { name: `More for ${CHAPTER_SEVEN}` }),
  ).toBeVisible();
}

async function openBookSheet(page: Page): Promise<void> {
  await page.getByRole("button", { name: `More for ${CHAPTER_SEVEN}` }).click();
  await expect(page.getByRole("dialog", { name: CHAPTER_SEVEN })).toBeVisible();
}

async function startPicking(page: Page): Promise<void> {
  await openBookSheet(page);
  await page
    .getByRole("dialog", { name: CHAPTER_SEVEN })
    .getByRole("button", { name: "Select", exact: true })
    .click();
  await expect(page.locator("[data-picking-bar]")).toBeVisible();
}

async function pauseTheClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.clock.pauseAt(
    (await page.evaluate(() => Date.now())) + PAUSED_AFTER_MS,
  );
}

async function gesture(step: BackSwipe): Promise<void> {
  await expect.poll(() => gestures).toBeDefined();
  await gestures?.send(step);
}

function started(): BackSwipe {
  return {
    kind: "started",
    progress: 0,
    edge: "left",
    touchY: HALFWAY,
    corner: SCREEN_CORNER_PX,
  };
}

function moved(progress: number): BackSwipe {
  return {
    kind: "moved",
    progress,
    edge: "left",
    touchY: HALFWAY,
    corner: SCREEN_CORNER_PX,
  };
}

test.describe("the marks a page sets for its looks", { tag: "@native" }, () => {
  test("marks the page while it holds a hero bar, and only then", async ({
    page,
  }) => {
    await openVolumePage(page);
    await expectMarks(page, HERO_BAR_ONLY);

    await openInApp(page, HISTORY);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("History");
    await expectMarks(page, NO_MARKS);

    await openInApp(page, VOLUME_PAGE);
    await expectMarks(page, HERO_BAR_ONLY);
  });

  test("keeps the hero bar's mark when one series page opens another", async ({
    page,
  }) => {
    await openVolumePage(page);

    await openInApp(page, SERIES);

    await expect(
      page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
    ).toBeVisible();
    await expectMarks(page, HERO_BAR_ONLY);
  });

  test("keeps the hero bar's mark while a sheet is open over the page", async ({
    page,
  }) => {
    await openVolumePage(page);

    await openBookSheet(page);

    await expectMarks(page, HERO_BAR_ONLY);
  });

  test("marks the page and the root while picking, and clears both once picking ends", async ({
    page,
  }) => {
    await openVolumePage(page);

    await startPicking(page);
    await expectMarks(page, PICKING_UNDER_A_HERO_BAR);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();

    await page.getByRole("button", { name: "Clear the selection" }).click();
    await expectMarks(page, HERO_BAR_ONLY);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("leaves no picking mark behind once the page is left while picking", async ({
    page,
  }) => {
    await openVolumePage(page);
    await startPicking(page);

    await openInApp(page, HISTORY);
    await expectMarks(page, NO_MARKS);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

    await openInApp(page, VOLUME_PAGE);
    await expectMarks(page, HERO_BAR_ONLY);
  });

  test("keeps the page's own mark while a back gesture shows the page behind, and marks no copy", async ({
    page,
  }) => {
    await page.goto(LIBRARY);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await openInApp(page, SERIES);
    await expect(
      page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
    ).toBeVisible();

    await gesture(started());
    await gesture(moved(HALFWAY));
    await expect(page.locator("[data-previous-screen]")).toBeAttached();
    await expectMarks(page, HERO_BAR_ONLY);

    await gesture({ kind: "cancelled" });
    await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
    await expectMarks(page, HERO_BAR_ONLY);
  });

  test("clears the hero bar's mark once back goes through, while the page that left still shows", async ({
    page,
  }) => {
    await page.goto(LIBRARY);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await openInApp(page, SERIES);
    await expect(
      page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
    ).toBeVisible();
    await pauseTheClock(page);
    await gesture(started());
    await gesture(moved(1));

    await page.goBack();

    await expect(page).toHaveURL(LIBRARY);
    await expect(page.locator("[data-leaving-screen]")).toBeAttached();
    await expectMarks(page, NO_MARKS);
  });
});
