import type { Locator, Page } from "@playwright/test";

import {
  emitFakeEvent,
  fakeProtocolPath,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const BOOK = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1";
const ORIGINAL = `${BOOK}/1`;
const REPLACEMENT = `${BOOK}/2`;
const BROKEN = `${BOOK}/3`;
const COLOURS = new Map([
  [ORIGINAL, "#d32148"],
  [REPLACEMENT, "#109563"],
]);

let catalog: WireSeries[];
let shelf: FakeShelf;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: catalog, next: null }),
    librarySeriesCount: () => catalog.length,
    seriesOverview: async (id) => ({
      ...(await shelf.backend().seriesOverview(id)),
      cover: catalog[0]?.cover ?? null,
    }),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
  },
});

test.beforeEach(async ({ page }) => {
  shelf = new FakeShelf([{ state: "notStarted" }]);
  catalog = sampleSeries(1).map((series) => ({
    ...series,
    id: SERIES_ID,
    title: SERIES_TITLE,
    cover: ORIGINAL,
  }));
  await page.route(fakeProtocolRoute("omni"), (route) => {
    const colour = COLOURS.get(fakeProtocolPath(route.request().url(), "omni"));
    return colour === undefined
      ? route.fulfill({ status: 404 })
      : route.fulfill({
          contentType: "image/svg+xml",
          headers: { "cache-control": "public, max-age=31536000, immutable" },
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="${colour}"/></svg>`,
        });
  });
});

async function changeCover(page: Page, cover: string): Promise<void> {
  catalog = catalog.map((series) => ({ ...series, cover }));
  await emitFakeEvent(page, "library-changed");
}

async function holdReplacement(
  page: Page,
): Promise<{ asked: Promise<void>; release: () => void }> {
  const asked = Promise.withResolvers<undefined>();
  const delivery = Promise.withResolvers<undefined>();
  await page.route(`**/${REPLACEMENT}`, async (route) => {
    asked.resolve(undefined);
    await delivery.promise;
    await route.fallback();
  });
  return {
    asked: asked.promise,
    release: () => {
      delivery.resolve(undefined);
    },
  };
}

/** Notes each drawn frame that shows a cover beside a hidden title, or a title without one whole cover. */
async function watchFrames(shown: Locator): Promise<() => Promise<string[]>> {
  const watch = await shown.evaluateHandle((element, title) => {
    const faults: string[] = [];
    const look = (): void => {
      const images = [...element.querySelectorAll("img")];
      const names = document.querySelector("main")?.textContent ?? "";
      const isWhole = images.some(
        (image) =>
          image.complete &&
          image.naturalWidth > 0 &&
          getComputedStyle(image).opacity === "1",
      );
      if (
        names.includes(title) !== isWhole ||
        (!isWhole && images.length > 0)
      ) {
        faults.push(
          `${names.includes(title) ? "named" : "hidden"}: ${images
            .map((image) => `${image.src} ${getComputedStyle(image).opacity}`)
            .join(", ")}`,
        );
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    return faults;
  }, SERIES_TITLE);
  return () => watch.evaluate((faults) => faults);
}

async function openLibrary(page: Page): Promise<Locator> {
  await page.goto("/");
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .first();
}

const PLACES: readonly {
  readonly place: string;
  readonly open: (page: Page) => Promise<Locator>;
}[] = [
  { place: "Library", open: openLibrary },
  {
    place: "series page",
    open: async (page) => {
      await page.goto(`/series/${SERIES_ID}`);
      return page.getByRole("img", { name: /^Cover of / }).first();
    },
  },
];

function coverIn(shown: Locator, cover: string): Locator {
  return shown.locator(`img[src$="/${cover}"]`);
}

/** Waits for the page to draw first, since a lazy cover is only asked for with the first frame drawn after it joins the page. */
async function expectDrawn(cover: Locator): Promise<void> {
  await cover.waitFor({ state: "attached" });
  await framesPassed(cover.page());
  await expect
    .poll(() =>
      cover.evaluate(
        (image) => image instanceof HTMLImageElement && image.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await expect(cover).toHaveCSS("opacity", "1");
}

for (const { place, open } of PLACES) {
  test.describe(`a changed cover on the ${place}`, { tag: "@native" }, () => {
    test("stays the old one until the new one arrives, then only the new one is left", async ({
      page,
    }) => {
      const shown = await open(page);
      await expectDrawn(coverIn(shown, ORIGINAL));
      const replacement = await holdReplacement(page);
      const faults = await watchFrames(shown);

      await changeCover(page, REPLACEMENT);
      await replacement.asked;
      await framesPassed(page);
      await expect(coverIn(shown, ORIGINAL)).toHaveCSS("opacity", "1");
      await expect(coverIn(shown, REPLACEMENT)).toHaveCSS("opacity", "0");
      replacement.release();

      await expect(coverIn(shown, ORIGINAL)).toHaveCount(0);
      await expect(shown.locator("img")).toHaveCount(1);
      await expectDrawn(coverIn(shown, REPLACEMENT));
      expect(await faults()).toEqual([]);
    });

    test("stays the old one when the new one can't be loaded", async ({
      page,
    }) => {
      const shown = await open(page);
      await expectDrawn(coverIn(shown, ORIGINAL));
      const faults = await watchFrames(shown);

      await changeCover(page, BROKEN);

      await expect(coverIn(shown, BROKEN)).toHaveAttribute(
        "data-failed",
        "true",
      );
      await framesPassed(page);
      await expectDrawn(coverIn(shown, ORIGINAL));
      expect(await faults()).toEqual([]);
    });

    test("is on no frame once Screenshot mode hides the series", async ({
      page,
      platform,
    }) => {
      const shown = await open(page);
      await expectDrawn(coverIn(shown, ORIGINAL));
      const replacement = await holdReplacement(page);
      const faults = await watchFrames(shown);
      await changeCover(page, REPLACEMENT);
      await replacement.asked;

      await page.keyboard.press(
        platform === "ios" ? "Meta+Shift+H" : "Control+Shift+H",
      );
      await expect(shown.locator("img")).toHaveCount(0);
      replacement.release();
      await framesPassed(page);

      await expect(shown.locator("img")).toHaveCount(0);
      expect(await faults()).toEqual([]);
    });
  });
}

test(
  "gives a series that takes over a tile none of the last one's cover",
  { tag: "@native" },
  async ({ page }) => {
    const shown = await openLibrary(page);
    await expectDrawn(coverIn(shown, ORIGINAL));
    const replacement = await holdReplacement(page);

    catalog = sampleSeries(1, 2).map((series) => ({
      ...series,
      cover: REPLACEMENT,
    }));
    await emitFakeEvent(page, "library-changed");
    await replacement.asked;

    await expect(coverIn(shown, ORIGINAL)).toHaveCount(0);
    replacement.release();
    await expectDrawn(coverIn(shown, REPLACEMENT));
  },
);
