import type { Page } from "@playwright/test";

import {
  boxOf,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const BOOKS = [
  { state: "read" },
  { state: "started", page: 14 },
  { state: "notStarted" },
] as const;
const SUMMARY =
  "A harbour town keeps its lighthouse lit through a winter of storms, while the keeper's daughter learns the old signals, maps the reefs her father never charted and finds a ship that should not be there.";
const CHIP_HEIGHT = 28;
const TOUCH_TARGET = 44;
const TWO_HOURS_36 = 9360;

test.use({
  backend: {
    ...new FakeShelf(
      BOOKS,
      {
        summary: SUMMARY,
        tags: ["Adventure", "Sea", "Slice of life", "Seinen", "Letters"],
        secondsLeft: TWO_HOURS_36,
      },
      192,
    ).backend(),
    appInfo: () => fakeAppInfo("ios"),
  },
});

test.beforeEach(({ page }) => {
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "the iPhone's series page",
  );
});

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test("puts Continue right under the series' circles, before its summary", async ({
  page,
}) => {
  await openSeries(page);

  const circles = await boxOf(page.getByRole("button", { name: /^Mark/ }));
  const card = await boxOf(
    page.locator("[data-slot=card]").filter({
      has: page.getByRole("link", { name: /^Continue/ }),
    }),
  );
  const summary = await boxOf(page.getByText(SUMMARY));

  expect(card.y).toBeGreaterThan(circles.y + circles.height);
  expect(card.y + card.height).toBeLessThan(summary.y);
});

test("fills each tag as a 28-point capsule in the subhead type", async ({
  page,
}) => {
  await openSeries(page);

  const chip = page
    .getByRole("list", { name: "Tags" })
    .getByRole("link", { name: "Adventure" })
    .locator("[data-slot=badge]");

  await expect(chip).toHaveCSS(
    "background-color",
    await tokenColour(page, "--color-native-button-secondary"),
  );
  await expect(chip).toHaveCSS("font-size", "15px");
  expect((await boxOf(chip)).height).toBe(CHIP_HEIGHT);
});

test("offers each tag a 44-point target that leaves its neighbours' capsules alone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openSeries(page);
  const tags = page.getByRole("list", { name: "Tags" }).getByRole("link");
  await tags.first().scrollIntoViewIfNeeded();

  const found = await tags.evaluateAll((links) =>
    links.map((link) => {
      const chip = link.getBoundingClientRect();
      const middle = chip.left + chip.width / 2;
      const isHitAt = (top: number): boolean =>
        link.contains(document.elementFromPoint(middle, top));
      return {
        target: Number.parseFloat(getComputedStyle(link, "::before").height),
        keepsItsOwnEdges: isHitAt(chip.top + 1) && isHitAt(chip.bottom - 1),
        top: chip.top,
      };
    }),
  );

  expect(new Set(found.map(({ top }) => top)).size).toBeGreaterThan(1);
  expect(
    found.map(({ target, keepsItsOwnEdges }) => ({
      target,
      keepsItsOwnEdges,
    })),
  ).toEqual(
    found.map(() => ({ target: TOUCH_TARGET, keepsItsOwnEdges: true })),
  );
});

test("writes More under the summary in the accent, without a chevron", async ({
  page,
}) => {
  await openSeries(page);

  const more = page.getByRole("button", { name: "More", exact: true });

  await expect(more).toHaveCSS(
    "color",
    await tokenColour(page, "--color-native-on-button-plain"),
  );
  await expect(more.locator("svg, [data-icon]")).toHaveCount(0);
});

test("leads Continue with the platform's filled play glyph", async ({
  page,
}) => {
  await openSeries(page);

  const glyph = page
    .getByRole("link", { name: /^Continue/ })
    .locator("[data-icon]");

  expect(
    await glyph.evaluate((icon) =>
      getComputedStyle(icon).getPropertyValue("--icon"),
    ),
  ).toContain("play_fill");
});

test("joins the time left in the series with spaces that never break, in Continue", async ({
  page,
}) => {
  await openSeries(page);
  const where = page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("link", { name: /^Continue/ }) })
    .getByText(/left in the series/);

  expect(await where.evaluate((line) => line.textContent)).toContain(
    "2\u00a0h\u00a036\u00a0min",
  );
});
