import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const SERIES_PER_LETTER = 100;
const LETTERS = 26;
const THOUSANDS = sampleSeries(SERIES_PER_LETTER * LETTERS).map(
  (series, index) => ({
    ...series,
    title: `${String.fromCharCode(65 + Math.floor(index / SERIES_PER_LETTER))} ${series.title}`,
  }),
);
const LAST = THOUSANDS.at(-1)?.title ?? "";

function backendWith(catalog: typeof THOUSANDS): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => catalog),
    librarySeriesCount: () => catalog.length,
  };
}

function handle(page: Page): Locator {
  return page.locator("[data-fast-scroll-handle]");
}

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

const WHEEL_X = 195;
const WHEEL_Y = 500;
const WHEEL_DOWN = 600;
const ANDROID_REST_MS = 1500;
const CLOCK_STEP_MS = 100;
const MOST_CLOCK_STEPS = 40;
const PAUSED_AFTER_MS = 1000;
const SETTLE_POLL_MS = 100;

async function pauseTheClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.clock.pauseAt(
    (await page.evaluate(() => Date.now())) + PAUSED_AFTER_MS,
  );
}

async function untilTheListRests(page: Page): Promise<void> {
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        const now = await page
          .getByRole("main")
          .evaluate((main) => main.scrollTop);
        const isResting = now === last;
        last = now;
        return isResting;
      },
      { intervals: [SETTLE_POLL_MS] },
    )
    .toBe(true);
}

async function scrollByWheel(page: Page): Promise<void> {
  await page.mouse.move(WHEEL_X, WHEEL_Y);
  await page.mouse.wheel(0, WHEEL_DOWN);
}

async function showThumb(page: Page): Promise<void> {
  await expect(handle(page)).toBeAttached();
  await pauseTheClock(page);
  await scrollByWheel(page);
  await expect(handle(page)).toBeVisible();
}

test.describe("with thousands of series", () => {
  test.use({ backend: backendWith(THOUSANDS) });

  test("offers a fast-scroll handle beside the covers", async ({ page }) => {
    await page.goto("/");
    await expect(seriesList(page)).toContainText(THOUSANDS[0]?.title ?? "");

    await expect(handle(page)).toBeVisible();
  });

  test("drags to the end of the library, showing the letter on the way", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(handle(page)).toBeVisible();
    const box = await handle(page).boundingBox();
    if (box === null) {
      throw new Error("the handle is not on screen");
    }
    const viewport = page.viewportSize();

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      box.x + box.width / 2,
      (viewport?.height ?? 800) - 2,
      {
        steps: 12,
      },
    );

    await expect(page.locator("[data-fast-scroll-letter]")).toHaveText("Z");
    await page.mouse.up();
    await expect(seriesList(page)).toContainText(LAST, { timeout: 15_000 });
  });
});

test.describe("with a few series", () => {
  test.use({ backend: backendWith(THOUSANDS.slice(0, 12)) });

  test("offers no fast-scroll handle", async ({ page }) => {
    await page.goto("/");
    await expect(seriesList(page)).toContainText(THOUSANDS[0]?.title ?? "");

    await expect(handle(page)).toHaveCount(0);
  });
});

test.describe(
  "the fast-scroll handle on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: backendWith(THOUSANDS) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's fast scroller");
    });

    test("draws an 8px wide, 48px tall accent thumb that widens to 12px while held", async ({
      page,
    }) => {
      await page.goto("/");
      await showThumb(page);
      const thumb = handle(page).locator("span");
      const accent = await tokenColour(page, "--primary");

      await expect(thumb).toHaveCSS("background-color", accent);
      expect(await boxOf(thumb)).toMatchObject({ width: 8, height: 48 });

      const box = await boxOf(handle(page));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + 200, { steps: 4 });

      expect((await boxOf(thumb)).width).toBe(12);
      await page.mouse.up();
    });

    test("draws no thumb until a person scrolls the library, then lets it go once the library rests", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(handle(page)).toBeAttached();
      await expect(handle(page)).toBeHidden();
      await pauseTheClock(page);

      await scrollByWheel(page);
      await untilTheListRests(page);
      await expect(handle(page)).toBeVisible();
      let waited = 0;
      while (
        (await handle(page).isVisible()) &&
        waited < CLOCK_STEP_MS * MOST_CLOCK_STEPS
      ) {
        await page.clock.runFor(CLOCK_STEP_MS);
        waited += CLOCK_STEP_MS;
      }

      expect(waited).toBeGreaterThanOrEqual(ANDROID_REST_MS);
      await expect(handle(page)).toBeHidden();
    });

    test("shows the letter in a 64px accent bubble with a square corner at its foot, lifted above the thumb", async ({
      page,
    }) => {
      await page.goto("/");
      await showThumb(page);
      const box = await boxOf(handle(page));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + 300, { steps: 6 });
      const letter = page.locator("[data-fast-scroll-letter]");
      await expect(letter).toBeVisible();

      const bubble = await boxOf(letter);
      const thumb = await boxOf(handle(page).locator("span"));
      expect(bubble).toMatchObject({ width: 64, height: 64 });
      expect(bubble.y + bubble.height).toBeCloseTo(
        thumb.y + thumb.height / 2,
        0,
      );
      await expect(letter).toHaveCSS(
        "background-color",
        await tokenColour(page, "--primary"),
      );
      await expect(letter).toHaveCSS("border-bottom-right-radius", "0px");
      await expect(letter).toHaveCSS("border-top-left-radius", "32px");
      await expect(letter).toHaveCSS("font-size", "28px");
      await expect(letter).toHaveCSS("line-height", "36px");
      await page.mouse.up();
    });
  },
);

function actionBar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

async function setNavigationInset(page: Page, inset: number): Promise<void> {
  await page.evaluate((bottom) => {
    document.documentElement.style.setProperty(
      "--system-inset-bottom",
      `${String(bottom)}px`,
    );
  }, inset);
}

async function startSelecting(page: Page): Promise<void> {
  await page.getByRole("button", { name: "More for the library" }).click();
  await page.getByRole("menuitem", { name: "Select series" }).click();
  await seriesList(page).getByRole("checkbox").first().click();
  await expect(page.getByText("1 selected").first()).toBeVisible();
}

async function holdAtTheEnd(page: Page): Promise<void> {
  await showThumb(page);
  const box = await boxOf(handle(page));
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.clock.resume();
  await page.mouse.move(
    box.x + box.width / 2,
    (page.viewportSize()?.height ?? 800) - 1,
    { steps: 12 },
  );
  await expect(page.locator("[data-fast-scroll-letter]")).toHaveText("Z");
}

async function bottomOf(locator: Locator): Promise<number> {
  const box = await boxOf(locator);
  return box.y + box.height;
}

const GESTURE_INSET = 24;
const THREE_BUTTON_INSET = 48;

test.describe(
  "the fast-scroll handle beside Android's docked bars",
  { tag: "@native" },
  () => {
    test.use({ backend: backendWith(THOUSANDS) });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's docked bars");
      await page.goto("/");
      await expect(handle(page)).toBeAttached();
    });

    for (const inset of [GESTURE_INSET, THREE_BUTTON_INSET]) {
      test(`keeps the thumb and its letter above the selection bar, held at the end, over a ${String(inset)}px system bar`, async ({
        page,
      }) => {
        await setNavigationInset(page, inset);
        await startSelecting(page);

        await holdAtTheEnd(page);

        const barTop = (await boxOf(actionBar(page))).y;
        expect(await bottomOf(handle(page))).toBeLessThanOrEqual(barTop);
        expect(
          await bottomOf(page.locator("[data-fast-scroll-letter]")),
        ).toBeLessThanOrEqual(barTop);
        await page.mouse.up();
        await expect(seriesList(page)).toContainText(LAST, { timeout: 15_000 });
        expect(await bottomOf(handle(page))).toBeLessThanOrEqual(
          (await boxOf(actionBar(page))).y,
        );
      });
    }

    test("keeps the thumb and its letter above the navigation bar, held at the end", async ({
      page,
    }) => {
      await setNavigationInset(page, GESTURE_INSET);

      await holdAtTheEnd(page);

      const navigation = page.getByRole("navigation", { name: "Main" });
      const barTop = (await boxOf(navigation)).y;
      expect(await bottomOf(handle(page))).toBeLessThanOrEqual(barTop);
      expect(
        await bottomOf(page.locator("[data-fast-scroll-letter]")),
      ).toBeLessThanOrEqual(barTop);
      await page.mouse.up();
    });

    test("docks the selection bar to the screen's bottom edge at the end of the library", async ({
      page,
    }) => {
      await setNavigationInset(page, GESTURE_INSET);
      await startSelecting(page);

      await holdAtTheEnd(page);
      await page.mouse.up();
      await expect(seriesList(page)).toContainText(LAST, { timeout: 15_000 });

      const height = page.viewportSize()?.height ?? 0;
      await expect(async () => {
        expect(await bottomOf(actionBar(page))).toBeCloseTo(height, 0);
      }).toPass({ timeout: 5_000 });
      expect(
        await page.evaluate(
          (bottom) =>
            document
              .elementFromPoint(window.innerWidth / 2, bottom - 1)
              ?.closest('[role="group"]')
              ?.getAttribute("aria-label") ?? null,
          height,
        ),
      ).toBe("Selected series");
    });

    test("docks the selection bar to the screen's bottom edge at the top of the library", async ({
      page,
    }) => {
      await setNavigationInset(page, GESTURE_INSET);
      await startSelecting(page);

      const height = page.viewportSize()?.height ?? 0;
      expect(await bottomOf(actionBar(page))).toBeCloseTo(height, 0);
    });
  },
);
