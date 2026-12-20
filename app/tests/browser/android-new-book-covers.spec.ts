import { expect, test } from "./fixtures.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const PHONE = { width: 390, height: 844 };
const VOLUME_COUNT = 120;
const FIRST_NEW_VOLUME = 49;
const SCROLL_INTO_GRID_PX = 4600;
const SETTLING_FRAMES = 6;
const OBSERVED_FRAMES = 16;

const shelf = new SectionShelf(
  volumes(...Array.from({ length: VOLUME_COUNT }, (_, index) => index + 1)),
);
const backend = shelf.backend();

test.use({
  backend: {
    ...backend,
    seriesBooks: async (id, listing, after) => {
      const page = await backend.seriesBooks(id, listing, after);
      return {
        ...page,
        books: page.books.map((book) => ({
          ...book,
          isNew: book.position >= FIRST_NEW_VOLUME,
        })),
      };
    },
  },
});

test(
  "keeps the same volumes in view when an Android cover grid has mixed New badges",
  { tag: "@native" },
  async ({ page, platform }, testInfo) => {
    test.skip(platform !== "android", "Android phone cover badges");
    await page.setViewportSize(PHONE);
    await page.goto(`/series/${SERIES_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
    ).toBeVisible();
    const grid = page.getByRole("list", { name: "Volumes" });
    await expect(
      grid.getByRole("link", { name: "Volume 1 Unread", exact: true }),
    ).toBeVisible();
    await grid.scrollIntoViewIfNeeded();

    const { heightBefore, samples } = await grid.evaluate(
      async (list, { offset, settling, observed }) => {
        const scroller = list.closest("main");
        const gridFrame = list.parentElement;
        if (scroller === null || gridFrame === null) {
          throw new Error("the volumes have no scrolling grid");
        }

        const nextFrame = () => new Promise(requestAnimationFrame);
        const heightBefore = gridFrame.getBoundingClientRect().height;
        const gridTop = gridFrame.getBoundingClientRect().top;
        scroller.scrollTo({
          top: scroller.scrollTop + gridTop + offset,
          behavior: "instant",
        });
        for (let frame = 0; frame < settling; frame += 1) {
          await nextFrame();
        }

        const samples = [];
        for (let frame = 0; frame < observed; frame += 1) {
          await nextFrame();
          const viewport = scroller.getBoundingClientRect();
          const titles = [...list.querySelectorAll("[data-book-link]")]
            .filter((link) => {
              const box = link.getBoundingClientRect();
              return box.top < viewport.bottom && box.bottom > viewport.top;
            })
            .map((link) =>
              link.lastElementChild?.firstElementChild?.textContent.trim(),
            );
          samples.push({
            offset: -gridFrame.getBoundingClientRect().top,
            height: gridFrame.getBoundingClientRect().height,
            firstDrawn: list.firstElementChild?.getAttribute("aria-posinset"),
            titles,
          });
        }
        return { heightBefore, samples };
      },
      {
        offset: SCROLL_INTO_GRID_PX,
        settling: SETTLING_FRAMES,
        observed: OBSERVED_FRAMES,
      },
    );

    await testInfo.attach("grid readings", {
      body: JSON.stringify({ heightBefore, samples }),
      contentType: "application/json",
    });
    expect(samples[0]?.titles.length).toBeGreaterThan(0);
    expect
      .soft([...new Set(samples.map(({ offset }) => offset))])
      .toEqual([SCROLL_INTO_GRID_PX]);
    expect
      .soft([...new Set(samples.map(({ height }) => height))])
      .toEqual([heightBefore]);
    expect
      .soft([...new Set(samples.map(({ titles }) => titles.join(", ")))])
      .toHaveLength(1);
  },
);
