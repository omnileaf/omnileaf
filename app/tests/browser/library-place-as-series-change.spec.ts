import type { Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import {
  expect,
  fakeAppInfo,
  framesOrAMomentPassed,
  test,
} from "./fixtures.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";
import { jumpPartway, strayCovers } from "./steady-scroll.ts";
import { TWO_LINES, UnevenLibrary } from "./uneven-library.ts";

const FIRST_LONG = 60;
const LAST_LONG = 150;
const LONG_AGAIN = 320;
const LONG_ONES_IN_A_ROW = 12;
const TITLES_COME_EVERY = 20;
const SETTLES_WITHIN_MS = 500;
const AMONG_THE_LONG = 0.3;
const COUNTED_FIRST_BY_MS = 100;

function isLong(number: number): boolean {
  return (
    (number > FIRST_LONG && number < LAST_LONG && !isShortRun(number)) ||
    number > LONG_AGAIN
  );
}

function isShortRun(number: number): boolean {
  return number % TITLES_COME_EVERY >= LONG_ONES_IN_A_ROW;
}

/** Long titles only well above and below the covers looked at, so no row on the screen changes height as covers move along. */
const LIBRARY = sampleSeries(440).map((series) => ({
  ...series,
  title: `${isLong(series.localNumber) ? `${TWO_LINES} ` : "Tale "}${String(series.localNumber)}`,
}));
const HOLDS = {
  series: LIBRARY,
  written: {
    "Author A": LIBRARY.slice(0, 70),
    "Author B": LIBRARY.slice(70, 320),
    "Author C": LIBRARY.slice(320),
  },
};
const library = new UnevenLibrary(HOLDS);

test.beforeEach(() => {
  library.reset(HOLDS);
});

type Moved = readonly (number | string)[];
type Change = (series: readonly WireSeries[]) => readonly WireSeries[];

const CHANGES: Readonly<Record<string, Change>> = {
  "one is added": (series) => series.toSpliced(2, 0, ...sampleSeries(1, 9001)),
  "one is removed": (series) => series.toSpliced(4, 1),
  "one moves up from below": (series) => [
    ...series.slice(-1),
    ...series.slice(0, -1),
  ],
};

interface CoverSeen {
  readonly id: string;
  readonly top: number;
}

/** The covers in the middle of each row on the screen, which stay in that row as one more or one fewer comes before them. */
function middleCovers(page: Page): Promise<readonly CoverSeen[]> {
  return page.getByRole("main").evaluate((main) => {
    const view = main.getBoundingClientRect();
    const rows = Map.groupBy(
      [...main.querySelectorAll<HTMLElement>("li [data-series-id]")]
        .map((cell) => ({
          id: cell.dataset.seriesId ?? "",
          top: Math.round(cell.getBoundingClientRect().top),
          bottom: cell.getBoundingClientRect().bottom,
        }))
        .filter(({ top, bottom }) => bottom > view.top && top < view.bottom),
      ({ top }) => top,
    );
    return [...rows.values()].flatMap((row) => {
      const middle = row[Math.floor(row.length / 2)];
      return middle === undefined ? [] : [{ id: middle.id, top: middle.top }];
    });
  });
}

function topsOf(
  page: Page,
  ids: readonly string[],
): Promise<readonly (number | undefined)[]> {
  return page
    .getByRole("main")
    .evaluate(
      (main, series) =>
        series.map(
          (id) =>
            main
              .querySelector(`[data-series-id="${id}"]`)
              ?.getBoundingClientRect().top,
        ),
      ids,
    );
}

async function scanChanges(page: Page, by: Change): Promise<void> {
  const counted = library.timesCounted;
  library.change(by);
  await emitFakeEvent(page, "library-changed", null);
  await expect.poll(() => library.timesCounted).toBeGreaterThan(counted);
  await page.waitForTimeout(SETTLES_WITHIN_MS);
  await framesOrAMomentPassed(page);
}

/** How far each cover looked at has moved, the ones that stayed left out. */
async function movedBy(page: Page, by: Change): Promise<Moved> {
  const before = await middleCovers(page);
  if (before.length === 0) {
    return ["no cover on the screen"];
  }
  await scanChanges(page, by);
  const after = await topsOf(
    page,
    before.map(({ id }) => id),
  );
  return before
    .map(({ top }, index) => {
      const now = after[index];
      return now === undefined ? "gone from the screen" : Math.round(now - top);
    })
    .filter((far) => typeof far === "string" || Math.abs(far) > 1);
}

const VIEWS = {
  covers: DEFAULT_LIBRARY_VIEW,
  "a list": { ...DEFAULT_LIBRARY_VIEW, display: "list" },
  "covers by creator": { ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" },
  "a list by creator": {
    ...DEFAULT_LIBRARY_VIEW,
    display: "list",
    groupBy: "creator",
  },
} as const;

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`on ${platform}`, () => {
    test.use({
      platform,
      backend: { ...library.backend(), appInfo: () => fakeAppInfo(platform) },
    });

    for (const [name, view] of Object.entries(VIEWS)) {
      test(`${name} stay in place as series above them change`, async ({
        page,
      }) => {
        library.view = view;
        await page.goto("/");
        await expect(
          page.getByRole("main").locator("li [data-series-id]").first(),
        ).toBeVisible();
        await framesOrAMomentPassed(page);
        await jumpPartway(page, AMONG_THE_LONG);
        await strayCovers(page, { px: -300, count: 8 });
        await strayCovers(page, { px: 300, count: 16 });

        library.readsTakeMs = COUNTED_FIRST_BY_MS;
        const moved: Record<string, Moved> = {};
        for (const [change, by] of Object.entries(CHANGES)) {
          moved[change] = await movedBy(page, by);
        }

        expect(moved).toEqual({
          "one is added": [],
          "one is removed": [],
          "one moves up from below": [],
        });
        library.readsTakeMs = 0;
        expect(await strayCovers(page, { px: -300, count: 8 })).toEqual([]);
      });
    }
  });
}
