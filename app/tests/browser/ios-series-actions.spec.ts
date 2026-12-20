import {
  boxOf,
  expect,
  MEDIUM_MIN_WIDTH,
  fakeAppInfo,
  test,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const ICON_SIZE = 17;

const shelf = new FakeShelf(
  [{ state: "read" }, { state: "notStarted" }],
  { format: "Manga", creators: [], summary: null, tags: [] },
  100,
);

test.use({
  backend: { ...shelf.backend(), appInfo: () => fakeAppInfo("ios") },
});

test(
  "draws the tags and mark icons 17px on an iPhone",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(platform !== "ios", "iOS's phone actions");
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the phone's actions",
    );
    await page.goto(`/series/${SERIES_ID}`);
    await expect(page.getByRole("button", { name: /^Tags for/ })).toBeVisible();

    for (const name of [/^Tags for/, /^Mark .* read$/]) {
      const icon = await boxOf(
        page.getByRole("button", { name }).locator("[data-icon]").first(),
      );
      expect(icon.width).toBeCloseTo(ICON_SIZE, 0);
    }
  },
);
