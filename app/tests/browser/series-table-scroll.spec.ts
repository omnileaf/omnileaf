import {
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const shelf = new FakeShelf(
  Array.from({ length: 60 }, () => ({ state: "read" }) as const),
);
const SLACK_PX = 1;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
  },
});

test("a long scroll down a series' table of books stops where it was sent", async ({
  page,
  viewport,
}) => {
  test.skip(
    (viewport?.width ?? 0) < EXPANDED_MIN_WIDTH,
    "a narrow window lists the books without a table",
  );
  await page.goto(`/series/${SERIES_ID}`);
  const table = page.getByRole("table", { name: "Books" });
  await expect(table).toBeVisible();
  await framesPassed(page);
  const main = page.getByRole("main");

  const sent = await main.evaluate((screen) => {
    const body = screen.querySelector("tbody")?.getBoundingClientRect();
    screen.scrollBy({ top: (body?.top ?? 0) + (body?.height ?? 0) / 2 });
    return screen.scrollTop;
  });
  await framesPassed(page);
  await framesPassed(page);

  expect(sent).toBeGreaterThan(0);
  expect(
    Math.abs((await main.evaluate((screen) => screen.scrollTop)) - sent),
  ).toBeLessThanOrEqual(SLACK_PX);
});
