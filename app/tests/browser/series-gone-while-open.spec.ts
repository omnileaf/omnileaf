import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const LIBRARY_CHANGED = "library-changed";

/** Answers as the core does for a series it doesn't have once it has left: no overview, and an empty list of books. */
function untilItLeaves(
  shelf: FakeBackend,
  hasLeft: () => boolean,
): FakeBackend {
  return {
    ...shelf,
    seriesOverview: (id) => {
      if (hasLeft()) {
        throw new CommandFailure({
          code: "seriesNotFound",
          message: "that series isn't in the library",
        });
      }
      return shelf.seriesOverview(id);
    },
    seriesBooks: (id, listing, after) =>
      hasLeft()
        ? { books: [], next: null }
        : shelf.seriesBooks(id, listing, after),
  };
}

test.describe("a series of volumes", { tag: "@native" }, () => {
  let hasLeft = false;
  test.use({
    backend: untilItLeaves(
      new SectionShelf(volumes(1, 2, 3)).backend(),
      () => hasLeft,
    ),
  });

  test.beforeEach(() => {
    hasLeft = false;
  });

  test("says it isn't in the library once it leaves while its page is open", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").locator("a[href^='/read/']").first(),
    ).toBeVisible();

    hasLeft = true;
    await emitFakeEvent(page, LIBRARY_CHANGED);

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "This series isn’t in your library",
      }),
    ).toBeVisible();
  });
});
