import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  framesPassed,
  pixelAt,
  screenshotPixels,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { devToolsFinger } from "./touch-finger.ts";

const STATUS_BAR = 24;
const SIZES = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 820, height: 1180 },
] as const;
const THEMES = ["light", "dark"] as const;
/** How far inside the tabs' start edge the colours are read, clear of the titles, the tabs' names and a banner's side. */
const INSIDE_EDGE = 2;
const TABS_RULE = 1;
const HOLD_EVERY = 14;
/** How far a finger moves before the page follows it, short of which a rest is a long press. */
const TOUCH_SLOP = 16;
const SERIES_TO_SCROLL = 120;

function tallLibrary(asked: Readonly<Record<string, string>>): FakeBackend {
  return {
    ...sampleLibraryOn("android", asked),
    librarySeries: pagedSeries(() => sampleSeries(SERIES_TO_SCROLL)),
    librarySeriesCount: () => SERIES_TO_SCROLL,
  };
}

interface Held {
  readonly travel: number;
  readonly colours: readonly string[];
}

function tabs(page: Page): Locator {
  return page.locator("[data-library-head]");
}

function bar(page: Page): Locator {
  return page.locator("main [data-title-bar]");
}

async function openLibrary(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.addInitScript((top) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-top",
        `${String(top)}px`,
      );
    });
  }, STATUS_BAR);
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("link").first(),
  ).toBeVisible();
}

/** Every colour drawn down the start edge from the top of the screen to the foot of the tabs. */
async function coloursDownTheEdge(page: Page): Promise<string[]> {
  const { x, y, height } = await boxOf(tabs(page));
  const column = await screenshotPixels(page, {
    x: Math.ceil(x) + INSIDE_EDGE,
    width: 1,
    y: 0,
    height: Math.floor(y + height) - TABS_RULE,
  });
  return [
    ...new Set(
      Array.from({ length: column.height }, (_, at) =>
        pixelAt(column, 0, at).join(),
      ),
    ),
  ];
}

/** Waits out a change of colour under way on the bar or the tabs, and nothing inside them. */
async function colourSettled(part: Locator): Promise<void> {
  await part.evaluate(async (element) => {
    await Promise.allSettled(
      element.getAnimations().map(({ finished }) => finished),
    );
  });
}

async function gapUnderBar(page: Page): Promise<number> {
  const above = await boxOf(bar(page));
  const row = await boxOf(tabs(page));
  return row.y - above.y - above.height;
}

/** Drags the covers up until the tabs meet the bar and back down, and reads the edge each time the finger rests. */
async function dragAndHold(
  page: Page,
  { width, height }: (typeof SIZES)[number],
): Promise<{ readonly folding: Held[]; readonly unfolding: Held[] }> {
  const farthest = (await gapUnderBar(page)) + HOLD_EVERY * 3;
  const finger = await devToolsFinger(
    page,
    { x: width / 2, y: height * 0.75 },
    { steps: 2, afterEachMove: () => framesPassed(page) },
  );
  const holdAt = async (travel: number): Promise<Held> => {
    await finger.to(0, -TOUCH_SLOP - travel);
    await framesPassed(page);
    await colourSettled(bar(page));
    await colourSettled(tabs(page));
    return { travel, colours: await coloursDownTheEdge(page) };
  };
  const folding: Held[] = [];
  for (let travel = 0; travel < farthest; travel += HOLD_EVERY) {
    folding.push(await holdAt(travel));
  }
  const unfolding: Held[] = [];
  for (const { travel } of folding.toReversed()) {
    unfolding.push(await holdAt(travel));
  }
  await finger.release();
  return { folding, unfolding };
}

test.describe(
  "an Android phone's title bar and the tabs under it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android phones' library");
    });

    for (const [name, asked] of [
      ["", {}],
      [" with an update to offer", { updates: "available" }],
    ] as const) {
      test.describe(`in the Library${name}`, () => {
        test.use({ backend: tallLibrary(asked) });

        for (const size of SIZES) {
          for (const colorScheme of THEMES) {
            test.describe(`${String(size.width)}px wide, ${colorScheme}`, () => {
              test.use({ viewport: size, colorScheme });

              test("are one colour wherever a finger rests", async ({
                page,
              }) => {
                await openLibrary(page);
                const atRest = await coloursDownTheEdge(page);

                const { folding, unfolding } = await dragAndHold(page, size);

                expect(
                  [...folding, ...unfolding].filter(
                    ({ colours }) => colours.length > 1,
                  ),
                ).toEqual([]);
                expect(folding.at(-1)?.colours).not.toEqual(atRest);
                expect(unfolding.at(-1)?.colours).toEqual(atRest);
              });
            });
          }
        }
      });
    }
  },
);
