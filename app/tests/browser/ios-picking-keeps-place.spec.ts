import type { Locator, Page } from "@playwright/test";

import type { LibraryCategory } from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import { defaultLibraryView } from "../../src/lib/library/library-view.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  isUncovered,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(45);
const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
] as LibraryCategory[];
const TOUCH = { pointerType: "touch", pointerId: 3, isPrimary: true };
const DIMMED = 0.38;
const WHOLE_PX = 0;
const SMALLEST_MOVE_PX = 0.5;
const FARTHEST_BELOW_BAR_PX = 24;
const PHONE = { width: 390, height: 844 };
const ON_ITS_SIDE = { width: 844, height: 390 };
const HELD_ON_MS = 500;
const NARROW_PHONE = { width: 320, height: 640 };

const TOP = (): number => 0;
const PLACES = {
  "in the middle": (room: number) => Math.round(room / 2),
  "at the end": (room: number) => room,
} as const satisfies Record<string, (room: number) => number>;

const BACKEND = {
  ...DEFAULT_BACKEND,
  ...onPlatform("ios").backend,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
  libraryCategories: () => [...CATEGORIES],
  librarySeries: () => ({ series: LIBRARY, next: null }),
  librarySeriesCount: () => LIBRARY.length,
};

declare global {
  interface Window {
    __coverTops?: number[];
  }
}

function tiles(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

async function openLibrary(
  page: Page,
  place: (room: number) => number,
): Promise<void> {
  await page.goto("/");
  await expect(tiles(page).first()).toBeVisible();
  await expect(page.getByRole("tab", { name: "Manga" })).toBeAttached();
  const main = page.getByRole("main");
  await expect
    .poll(() =>
      main.evaluate((screen) => screen.scrollHeight - screen.clientHeight),
    )
    .toBeGreaterThan(PHONE.height);
  const room = await main.evaluate(
    (screen) => screen.scrollHeight - screen.clientHeight,
  );
  await main.evaluate((screen, top) => {
    screen.scrollTop = top;
  }, place(room));
  await expect
    .poll(() => main.evaluate((screen) => screen.scrollTop))
    .toBeCloseTo(place(room), WHOLE_PX);
}

/** The title of the series drawn nearest the middle of the screen, once the list has drawn what is scrolled to. */
async function titleInView(page: Page): Promise<string> {
  const found = await page.waitForFunction(() => {
    const middle = window.innerHeight / 2;
    const [nearest] = [
      ...document.querySelectorAll<HTMLElement>("[data-series-id]"),
    ]
      .filter((tile) => {
        const { top, bottom, left, right } = tile.getBoundingClientRect();
        return (
          top < middle * 1.5 &&
          bottom > middle / 2 &&
          left >= 0 &&
          right <= window.innerWidth &&
          bottom > top
        );
      })
      .map((tile) => {
        const { top, bottom } = tile.getBoundingClientRect();
        return { tile, away: Math.abs((top + bottom) / 2 - middle) };
      })
      .toSorted((one, other) => one.away - other.away);
    return /Sample Series \d+/.exec(nearest?.tile.textContent ?? "")?.[0];
  });
  return (await found.jsonValue()) ?? "";
}

/** Notes where a series' cover is on every frame, so a move put right a frame later still shows. */
async function watchCover(page: Page, title: string): Promise<void> {
  await page.evaluate((shown) => {
    const tops: number[] = [];
    window.__coverTops = tops;
    const note = (): void => {
      const tile = [
        ...document.querySelectorAll<HTMLElement>("[data-series-id]"),
      ].find(
        (one) =>
          one.getClientRects().length > 0 && one.textContent.includes(shown),
      );
      if (tile !== undefined) {
        tops.push(tile.getBoundingClientRect().top);
      }
      if (window.__coverTops === tops) {
        requestAnimationFrame(note);
      }
    };
    note();
  }, title);
}

async function farthestMove(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const seen = window.__coverTops ?? [];
    const settled = seen.length + 5;
    while (seen.length < settled) {
      await new Promise(requestAnimationFrame);
    }
    delete window.__coverTops;
    const [start = Number.NaN] = seen;
    return Math.max(...seen.map((top) => Math.abs(top - start)));
  });
}

async function holdDown(
  page: Page,
  title: string,
): Promise<{ readonly lift: () => Promise<void> }> {
  const link = tiles(page).filter({ hasText: title }).getByRole("link").first();
  const finger = await link.elementHandle();
  await finger.dispatchEvent("touchstart");
  await finger.dispatchEvent("pointerdown", TOUCH);
  await expect(page.getByText("1 selected").first()).toBeVisible();
  return {
    lift: async () => {
      await finger.dispatchEvent("pointerup", TOUCH);
      await finger.dispatchEvent("touchend");
    },
  };
}

async function hold(page: Page, title: string): Promise<void> {
  const tile = tiles(page).filter({ hasText: title });
  await tile.getByRole("link").first().dispatchEvent("pointerdown", TOUCH);
  const picked = tile.getByRole("checkbox");
  await expect(picked).toBeVisible();
  await picked.dispatchEvent("pointerup", TOUCH);
  await picked.dispatchEvent("click", { detail: 1 });
  await expect(page.getByText("1 selected").first()).toBeVisible();
}

/** The count under the title, drawn as long as the room above the covers is. */
function headCount(page: Page): Locator {
  return page.getByText(`${String(LIBRARY.length)} series`);
}

/** How strongly a part shows, with every ancestor that dims it counted. */
function shownOpacity(part: Locator): Promise<number> {
  return part.evaluate((element) => {
    let opacity = 1;
    for (let at: Element | null = element; at !== null; at = at.parentElement) {
      opacity *= Number(getComputedStyle(at).opacity);
    }
    return opacity;
  });
}

async function chooseSelect(page: Page): Promise<void> {
  await page.getByRole("button", { name: "More for the library" }).click();
  await page.getByRole("menuitem", { name: "Select series" }).click();
  await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
}

async function expectNoMoveWhilePicking(
  page: Page,
  start: (title: string) => Promise<void>,
): Promise<void> {
  const title = await titleInView(page);
  expect(title).not.toBe("");

  await watchCover(page, title);
  await start(title);
  await expect(headCount(page)).toHaveCount(0);
  expect(await farthestMove(page), "starting").toBeLessThan(SMALLEST_MOVE_PX);

  const done = page.getByRole("button", { name: "Done" });
  await expect.poll(() => isUncovered(done)).toBe(true);
  await watchCover(page, title);
  await done.click();
  await expect(done).toHaveCount(0);
  expect(await farthestMove(page), "leaving").toBeLessThan(SMALLEST_MOVE_PX);
}

test.describe("picking series on an iPhone", { tag: "@native" }, () => {
  testOnlyInItsWebview("ios");
  test.skip(({ hasTouch }) => !hasTouch, "an iPhone has a touch screen");
  test.use({ backend: BACKEND, viewport: PHONE });

  for (const [name, place] of Object.entries(PLACES)) {
    test(`leaves the held cover where it is ${name}, starting and leaving`, async ({
      page,
    }) => {
      await openLibrary(page, place);

      await expectNoMoveWhilePicking(page, (title) => hold(page, title));
    });

    test(`leaves the covers where they are ${name} when Select starts it`, async ({
      page,
    }) => {
      await openLibrary(page, place);

      await expectNoMoveWhilePicking(page, () => chooseSelect(page));
    });

    test(`leaves the covers where they are ${name} at the largest text on a narrow phone`, async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_PHONE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openLibrary(page, place);

      await expectNoMoveWhilePicking(page, async (title) => {
        await hold(page, title);
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    });
  }

  test("keeps the picking bar at the top of the screen, over the covers", async ({
    page,
  }) => {
    await openLibrary(page, PLACES["in the middle"]);
    await hold(page, await titleInView(page));

    const done = await boxOf(page.getByRole("button", { name: "Done" }));
    const all = await boxOf(page.getByRole("button", { name: "Select all" }));

    expect(done.y).toBe(all.y);
    expect(done.y + done.height).toBeLessThan(PHONE.height / 4);
    expect(
      await page.getByRole("button", { name: "Done" }).evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(x + width / 2, y + height / 2),
        );
      }),
    ).toBe(true);
  });

  test("dims the title and the tabs in their place while the finger is down, and takes them away once it lifts", async ({
    page,
  }) => {
    await openLibrary(page, TOP);
    const title = page
      .getByRole("main")
      .getByText("Library", { exact: true })
      .filter({ visible: true })
      .last();
    const count = headCount(page);
    const tab = page.locator('[data-tab="manga"]');
    const held = await titleInView(page);
    const before = await Promise.all([title, count, tab].map(boxOf));

    await watchCover(page, held);
    const { lift } = await holdDown(page, held);
    await page.waitForTimeout(HELD_ON_MS);

    expect(await farthestMove(page), "held").toBeLessThan(SMALLEST_MOVE_PX);
    expect(await Promise.all([title, count, tab].map(boxOf))).toEqual(before);
    for (const part of [title, count, tab]) {
      await expect(part).toBeVisible();
      expect(await shownOpacity(part)).toBeCloseTo(DIMMED, 2);
    }

    await lift();
    await expect(count).toHaveCount(0);
    await expect(tab).toHaveCount(0);
    await expect(page.getByText("1 selected").first()).toBeVisible();
  });

  for (const { name, size, scale } of [
    { name: "", size: PHONE, scale: 1 },
    {
      name: " at the largest text on a narrow phone",
      size: NARROW_PHONE,
      scale: LARGEST_TEXT_SCALE,
    },
    { name: " on its side", size: ON_ITS_SIDE, scale: 1 },
  ]) {
    test(`draws the covers right under the bar from the top of the list${name}, and puts the title back`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await setTextScale(page, scale);
      await openLibrary(page, TOP);
      const first = tiles(page).first();
      const before = await boxOf(first);

      await chooseSelect(page);
      await expect(headCount(page)).toHaveCount(0);
      const bar = page.getByRole("main").locator("[data-page-toolbar]");
      const belowBar = async (): Promise<number> => {
        const { y, height } = await boxOf(bar);
        return (await boxOf(first)).y - y - height;
      };
      await expect.poll(belowBar).toBeLessThan(FARTHEST_BELOW_BAR_PX);
      expect(await belowBar()).toBeGreaterThanOrEqual(0);

      const done = page.getByRole("button", { name: "Done" });
      await done.click();
      await expect(headCount(page)).toBeVisible();
      await expect.poll(() => boxOf(first)).toEqual(before);
    });
  }

  test("offers one heading and none of the library's own buttons while picking", async ({
    page,
  }) => {
    await openLibrary(page, TOP);
    await hold(page, await titleInView(page));

    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("tab")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "More for the library" }),
    ).toHaveCount(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility fault while picking in ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openLibrary(page, TOP);
      await chooseSelect(page);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }

  test.describe("in a filtered list", () => {
    test.use({
      backend: {
        ...BACKEND,
        libraryListing: () => ({
          ...NEW_LIBRARY_LISTING,
          filter: {
            ...NEW_LIBRARY_LISTING.filter,
            formats: ["manga" as const],
          },
        }),
      },
    });

    test("takes the filters in use away while picking, and puts them back", async ({
      page,
    }) => {
      await openLibrary(page, TOP);
      const filters = page.getByRole("list", { name: "Filters in use" });
      await expect(filters).toBeVisible();

      await hold(page, await titleInView(page));
      await expect(page.locator('ul[aria-label="Filters in use"]')).toHaveCount(
        0,
      );

      await page.getByRole("button", { name: "Done" }).click();
      await expect(filters).toBeVisible();
    });
  });

  test.describe("in a list of rows", () => {
    test.use({
      backend: {
        ...BACKEND,
        libraryView: () => ({
          ...defaultLibraryView("ios"),
          display: "list" as const,
        }),
      },
    });

    test("leaves the held row where it is", async ({ page }) => {
      await openLibrary(page, PLACES["in the middle"]);

      await expectNoMoveWhilePicking(page, (title) => hold(page, title));
    });
  });
});
