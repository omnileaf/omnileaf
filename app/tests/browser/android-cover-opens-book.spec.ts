import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { sampleArt } from "../../src/lib/sample-library/sample-art.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  framesPassed,
  hasPhoneForm,
  screenSizeOf,
  test,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import {
  ANDROID_EFFECTS_MS,
  finishHeldMotions,
  notePlayedMotions,
  playedMotions,
} from "./played-motion.ts";
import { waitForTheOpeningScreen } from "./reader-book.ts";
import { freshSampleLibraryOn, SAMPLE_SERIES } from "./screens.ts";
import { serveCovers } from "./served-covers.ts";

const SERIES = `/series/${SAMPLE_SERIES}`;
const SERIES_NUMBER = 4;
const LONG_SERIES_NUMBER = 12;
const VOLUME_FAR_DOWN = 20;
const FIRST_VOLUME = `/read/${sampleBookId(SERIES_NUMBER, 1)}`;
const VOLUME_BEING_READ = `/read/${sampleBookId(SERIES_NUMBER, 3)}`;
const VOLUME_OUT_OF_SIGHT = `/read/${sampleBookId(SERIES_NUMBER, 8)}`;
const COVERS = "covers/";
const COVER_LIFTS = "book-cover-lifts";
const COVER_LETS_GO = "book-cover-lets-go";
const PAGE_RETURNS = "book-page-returns";
const PAGE_FADES = "book-page-fades";
const PAGES_ARRIVE = "reader-pages-arrive";
const VEIL_LIFTS = "reader-veil-lifts";
const SPATIAL_MS = 450;
const SAME_PLACE_PX = 1.5;

let opening: Promise<unknown> = Promise.resolve();
let areCoversHeld = false;

const startAfresh = new Set<() => void>();

function backendOn(platform: Platform): FakeBackend {
  const library = freshSampleLibraryOn(platform);
  startAfresh.add(library.startAfresh);
  return {
    ...library.backend,
    openBook: async (...asked) => {
      await opening;
      return library.backend.openBook(...asked);
    },
  };
}

function holdTheOpening(): () => void {
  const held = Promise.withResolvers<undefined>();
  opening = held.promise;
  return () => {
    held.resolve(undefined);
  };
}

test.use({ platform: "android", backend: backendOn("android") });

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "covers served by DevTools");
  test.skip(!hasPhoneForm(page, "android"), "a phone's covers");
  opening = Promise.resolve();
  for (const start of startAfresh) {
    start();
  }
  areCoversHeld = false;
  await serveCovers(page, (path) =>
    areCoversHeld && path.startsWith(COVERS)
      ? new Promise(() => undefined)
      : sampleArt(path),
  );
  await keep(page, {
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerGuide.rightToLeft": "seen",
  });
});

async function keep(
  page: Page,
  stored: Readonly<Record<string, string>>,
): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, value);
    }
  }, stored);
}

const lifted = (page: Page) => page.locator("[data-lifted-cover]");
const returning = (page: Page) => page.locator("[data-returning-page]");

async function drawn(cover: Locator): Promise<Locator> {
  await expect(cover).toBeVisible();
  await expect
    .poll(() =>
      cover.evaluate((image) => Number(getComputedStyle(image).opacity)),
    )
    .toBe(1);
  return cover;
}

const volumeCover = (page: Page, book: string) =>
  page.locator(`main li a[href="${book}"] .aspect-cover`).first();

/** A tablet's series page has no cover beside Continue, so there the volume's own cover is the one that moves. */
function continueCover(page: Page): Locator {
  return screenSizeOf(page) === "phone"
    ? page.locator("[data-continue-cover]")
    : volumeCover(page, VOLUME_BEING_READ);
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(SERIES);
  await drawn(continueCover(page).locator("img[data-cover-art]"));
}

async function expectSeries(page: Page): Promise<void> {
  await expect(page).toHaveURL(SERIES);
  await expect(continueCover(page)).toBeVisible();
}

async function expectOpen(page: Page): Promise<void> {
  await expect(page.locator('main [data-turns="0"] img').first()).toBeVisible();
}

async function counts(page: Page, ids: readonly string[]): Promise<number[]> {
  return Promise.all(
    ids.map(async (id) => (await playedMotions(page, id)).length),
  );
}

interface Way {
  readonly name: string;
  readonly from: string;
  readonly link: (page: Page) => Locator;
  readonly cover: (page: Page) => Locator;
}

const CONTINUE: Way = {
  name: "Continue",
  from: SERIES,
  link: (page) => page.getByRole("link", { name: /^Continue / }),
  cover: continueCover,
};

const WAYS: readonly Way[] = [
  {
    name: "a volume",
    from: SERIES,
    link: (page) => page.locator(`main li a[href="${FIRST_VOLUME}"]`).first(),
    cover: (page) => volumeCover(page, FIRST_VOLUME),
  },
  CONTINUE,
  {
    name: "a row of History",
    from: "/history",
    link: (page) => page.locator('main li a[href^="/read/"]').first(),
    cover: (page) =>
      page.locator('main li a[href^="/read/"] .aspect-cover').first(),
  },
];

test.describe("a book opened from its cover", { tag: "@native" }, () => {
  for (const { name, from, link, cover } of WAYS) {
    test(`grows the cover of ${name} until the page is there`, async ({
      page,
    }) => {
      await notePlayedMotions(page, { held: true });
      await page.goto(from);
      await drawn(cover(page).locator("img[data-cover-art]"));
      await link(page).scrollIntoViewIfNeeded();
      const stood = await boxOf(cover(page));

      await link(page).click();
      await expectOpen(page);

      expect(await playedMotions(page, COVER_LIFTS)).toMatchObject([
        { ms: SPATIAL_MS, to: { transform: "translate(0px, 0px) scale(1)" } },
      ]);
      const begins = await boxOf(lifted(page));
      for (const side of ["x", "y", "width", "height"] as const) {
        expect(Math.abs(begins[side] - stood[side])).toBeLessThan(
          SAME_PLACE_PX,
        );
      }
      await expect
        .poll(() => playedMotions(page, COVER_LETS_GO))
        .toMatchObject([
          {
            ms: ANDROID_EFFECTS_MS,
            from: { opacity: "1" },
            to: { opacity: "0" },
          },
        ]);
      expect(await counts(page, [PAGES_ARRIVE])).toEqual([0]);

      await finishHeldMotions(page, COVER_LETS_GO);
      await expect(lifted(page)).toHaveCount(0);
    });
  }

  test("grows its cover until a long strip is there", async ({ page }) => {
    await keep(page, {
      [`omnileaf.readingDirection.${SAMPLE_SERIES}`]: "longStrip",
    });
    await notePlayedMotions(page);
    await openSeries(page);

    await CONTINUE.link(page).click();

    await expect(page.locator("[data-strip] img").first()).toBeVisible();
    await expect(lifted(page)).toHaveCount(0);
    expect(await counts(page, [COVER_LIFTS, COVER_LETS_GO])).toEqual([1, 1]);
  });

  test("lets go of the cover once a book is slow to open", async ({ page }) => {
    const open = holdTheOpening();
    await notePlayedMotions(page);
    await openSeries(page);
    await CONTINUE.link(page).click();
    await waitForTheOpeningScreen(page);
    await expect(lifted(page)).toHaveCount(1);

    await expect(lifted(page)).toHaveCount(0);
    open();
    await expectOpen(page);

    await expect.poll(() => counts(page, [PAGES_ARRIVE])).toEqual([1]);
  });

  test("goes back at once while the cover still grows", async ({ page }) => {
    holdTheOpening();
    await notePlayedMotions(page, { held: true });
    await openSeries(page);
    await CONTINUE.link(page).click();
    await waitForTheOpeningScreen(page);
    await expect(lifted(page)).toHaveCount(1);

    await page.getByRole("main").locator("a, button").first().click();

    await expectSeries(page);
    await expect(lifted(page)).toHaveCount(0);
  });

  test("takes the cover away at once when Screenshot mode turns on", async ({
    page,
  }) => {
    holdTheOpening();
    await notePlayedMotions(page, { held: true });
    await openSeries(page);
    await CONTINUE.link(page).click();
    await waitForTheOpeningScreen(page);
    await expect(lifted(page)).toHaveCount(1);

    await page.keyboard.press("Control+Shift+H");

    await expect(lifted(page)).toHaveCount(0);
  });

  test("grows no cover once Screenshot mode is on", async ({ page }) => {
    await notePlayedMotions(page);
    await openSeries(page);
    await page.keyboard.press("Control+Shift+H");
    await expect(page.locator("img[data-cover-art]")).toHaveCount(0);

    await CONTINUE.link(page).click();
    await expect(page.getByRole("slider", { name: "Page" })).toBeAttached();

    await expect.poll(() => counts(page, [PAGES_ARRIVE])).toEqual([1]);
    expect(await counts(page, [COVER_LIFTS])).toEqual([0]);
  });

  test("fades the page in where the cover is out of sight", async ({
    page,
  }) => {
    await notePlayedMotions(page);
    await openSeries(page);

    await followInApp(page, VOLUME_OUT_OF_SIGHT);
    await expectOpen(page);

    await expect.poll(() => counts(page, [PAGES_ARRIVE])).toEqual([1]);
    expect(await counts(page, [COVER_LIFTS])).toEqual([0]);
  });

  test("keeps the reader usable while the cover grows", async ({ page }) => {
    await notePlayedMotions(page, { held: true });
    await openSeries(page);
    await CONTINUE.link(page).click();
    await expectOpen(page);
    await expect(lifted(page)).toHaveCount(1);

    await expect(lifted(page)).toHaveAttribute("aria-hidden", "true");
    await page.getByRole("button", { name: "Hide the controls" }).click();

    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
  });
});

test.describe("a book left for its cover", { tag: "@native" }, () => {
  async function leave(page: Page, { link, from }: Way): Promise<void> {
    await page.goto(from);
    await drawn(link(page));
    await drawn(CONTINUE.cover(page).locator("img[data-cover-art]"));
    await link(page).click();
    await expectOpen(page);
    await finishHeldMotions(page, COVER_LIFTS);
    await expect.poll(() => counts(page, [COVER_LETS_GO])).toEqual([1]);
    await finishHeldMotions(page, COVER_LETS_GO);
    await page.goBack();
    await expectSeries(page);
  }

  test("shrinks its page into the cover", async ({ page }) => {
    await notePlayedMotions(page, { held: true });

    await leave(page, CONTINUE);

    expect(await playedMotions(page, PAGE_RETURNS)).toMatchObject([
      { ms: SPATIAL_MS, from: { transform: "translate(0px, 0px) scale(1)" } },
    ]);
    expect(await counts(page, [PAGE_FADES, VEIL_LIFTS])).toEqual([1, 1]);
    await expect(returning(page)).toHaveAttribute("aria-hidden", "true");
    await finishHeldMotions(page, PAGE_RETURNS);
    const [landed, cover] = [
      await boxOf(returning(page)),
      await boxOf(CONTINUE.cover(page)),
    ];
    expect(
      Math.abs(landed.x + landed.width / 2 - cover.x - cover.width / 2),
    ).toBeLessThan(SAME_PLACE_PX);
    expect(
      Math.abs(landed.y + landed.height / 2 - cover.y - cover.height / 2),
    ).toBeLessThan(SAME_PLACE_PX);

    await finishHeldMotions(page, PAGE_FADES);
    await expect(returning(page)).toHaveCount(0);
  });

  test("shrinks its page into a cover that still has to load again", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await openSeries(page);
    await CONTINUE.link(page).click();
    await expectOpen(page);
    const session = await page.context().newCDPSession(page);
    await session.send("Network.enable");
    await session.send("Network.setCacheDisabled", { cacheDisabled: true });
    areCoversHeld = true;

    await page.goBack();
    await expectSeries(page);

    await expect(returning(page).locator("img")).toHaveJSProperty(
      "complete",
      true,
    );
    expect(await counts(page, [PAGE_RETURNS])).toEqual([1]);
  });

  test("shrinks its page into a cover far down a long series", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await page.goto(`/series/${sampleSeriesId(LONG_SERIES_NUMBER)}`);
    const volume = volumeCover(
      page,
      `/read/${sampleBookId(LONG_SERIES_NUMBER, VOLUME_FAR_DOWN)}`,
    );
    await expect(async () => {
      await page.getByRole("main").evaluate((main) => {
        main.scrollBy(0, main.clientHeight / 2);
      });
      await expect(volume).toBeInViewport({ timeout: 100 });
    }).toPass();
    await volume.evaluate((link) => {
      link.scrollIntoView({ block: "center" });
    });
    await drawn(volume.locator("img[data-cover-art]"));
    await volume.click();
    await expectOpen(page);

    await page.goBack();
    await expect(volume).toBeInViewport();

    expect(await counts(page, [PAGE_RETURNS])).toEqual([1]);
    await finishHeldMotions(page, PAGE_RETURNS);
    const [landed, cover] = [await boxOf(returning(page)), await boxOf(volume)];
    expect(
      Math.abs(landed.y + landed.height / 2 - cover.y - cover.height / 2),
    ).toBeLessThan(SAME_PLACE_PX);
  });

  test("takes a tap at once while the page still shrinks", async ({ page }) => {
    await notePlayedMotions(page, { held: true });
    await leave(page, CONTINUE);
    await expect(returning(page)).toHaveCount(1);

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click();

    await expect(page).toHaveURL("/settings");
    await expect(returning(page)).toHaveCount(0);
  });

  test("takes the page away at once when Screenshot mode turns on", async ({
    page,
  }) => {
    await notePlayedMotions(page, { held: true });
    await leave(page, CONTINUE);
    await expect(returning(page)).toHaveCount(1);

    await page.keyboard.press("Control+Shift+H");

    await expect(returning(page)).toHaveCount(0);
  });

  test("only fades away where the cover is out of sight", async ({ page }) => {
    await notePlayedMotions(page);
    await openSeries(page);
    await followInApp(page, VOLUME_OUT_OF_SIGHT);
    await expectOpen(page);

    await page.goBack();
    await expectSeries(page);

    await expect.poll(() => counts(page, [VEIL_LIFTS])).toEqual([1]);
    expect(await counts(page, [PAGE_RETURNS])).toEqual([0]);
  });
});

test.describe("a cover that stays where it is", { tag: "@native" }, () => {
  async function expectNoCoverMoves(page: Page): Promise<void> {
    await page.goto(SERIES);
    await drawn(page.locator("img[data-cover-art]").first());
    await CONTINUE.link(page).click();
    await expectOpen(page);
    await framesPassed(page);
    await page.goBack();
    await expect(page).toHaveURL(SERIES);
    await expect(CONTINUE.link(page)).toBeVisible();
    await framesPassed(page);
    expect(await counts(page, [COVER_LIFTS, PAGE_RETURNS])).toEqual([0, 0]);
    await expect(lifted(page)).toHaveCount(0);
    await expect(returning(page)).toHaveCount(0);
  }

  test("under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await notePlayedMotions(page);

    await expectNoCoverMoves(page);
  });

  test("with Navigation animations off", async ({ page }) => {
    await keep(page, { [ANIMATIONS_PREFERENCE_KEY]: "navigation" });
    await notePlayedMotions(page);

    await expectNoCoverMoves(page);
  });

  for (const platform of ["ios", "linux"] as const) {
    test.describe(`on ${platform}`, () => {
      test.use({ platform, backend: backendOn(platform) });

      test("always", async ({ page }) => {
        await notePlayedMotions(page);

        await expectNoCoverMoves(page);
      });
    });
  }
});
