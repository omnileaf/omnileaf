import { expect, test, tokenColour } from "./fixtures.ts";
import { NOT_STARTED, readerBook, servePages } from "./reader-book.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const SERIES_PATH = `/series/${SERIES_ID}`;
const VOLUME = "Volume 3";
const SPECIAL = "Summer Short";
const PAGES = 190;
const LAST_PAGE = PAGES - 1;

function sectionShelf(): SectionShelf {
  return new SectionShelf([...volumes(3), { kind: "special", title: SPECIAL }]);
}

let shelf = sectionShelf();

test.describe("Just read on the Android cover grid", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...shelf.backend(),
      seriesOverview: (id) => shelf.backend().seriesOverview(id),
      seriesBooks: (id, listing, after) =>
        shelf.backend().seriesBooks(id, listing, after),
      openBook: (id) => ({
        ...readerBook(NOT_STARTED, PAGES),
        id,
        series: SERIES_ID,
        seriesTitle: SERIES_TITLE,
      }),
      pageShown: (id, page) => {
        if (page === LAST_PAGE) {
          shelf.finishReading(id);
        }
        return null;
      },
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android’s Series return state");
    shelf = sectionShelf();
  });

  for (const { section, title } of [
    { section: "Volumes", title: VOLUME },
    { section: "Specials", title: SPECIAL },
  ]) {
    test(`marks the just-finished cover on the ${section} tab`, async ({
      page,
    }) => {
      await servePages(page);
      await page.goto(SERIES_PATH);
      await page.getByRole("tab", { name: new RegExp(section) }).click();
      const book = page
        .getByRole("list", { name: section, exact: true })
        .getByRole("link", { name: new RegExp(title) });
      await book.click();
      await expect(
        page.getByRole("img", { name: "Page 1", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("End");
      await expect(
        page.getByRole("img", { name: `Page ${String(PAGES)}`, exact: true }),
      ).toBeVisible();

      await page.goBack();

      await expect(book.getByText("Just read", { exact: true })).toBeVisible();
      await expect(book).toHaveAccessibleName(
        new RegExp(`${title}.*Read just now`),
      );
      await expect(book).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-row-current"),
      );
      await expect(page.getByText("Just read", { exact: true })).toHaveCount(1);
    });
  }
});
