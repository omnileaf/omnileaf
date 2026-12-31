import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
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
const A_LITTLE_PX = 2;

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

type Leave = (
  series: readonly WireSeries[],
  goes: ReadonlySet<string>,
) => readonly WireSeries[];

function split(
  series: readonly WireSeries[],
  goes: ReadonlySet<string>,
): readonly [readonly WireSeries[], readonly WireSeries[]] {
  return [
    series.filter(({ id }) => goes.has(id)),
    series.filter(({ id }) => !goes.has(id)),
  ];
}

const toTheFront: Leave = (series, goes) => {
  const [gone, stay] = split(series, goes);
  return [...gone, ...stay];
};

const LEAVES: Readonly<
  Record<string, { readonly to: Leave; readonly half?: boolean }>
> = {
  "the first goes to the front": { to: toTheFront },
  "the first goes to the end": {
    to: (series, goes) => {
      const [gone, stay] = split(series, goes);
      return [...stay, ...gone];
    },
  },
  "the first is removed": { to: (series, goes) => split(series, goes)[1] },
  "the first half goes to the front": { to: toTheFront, half: true },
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
async function movedBy(
  page: Page,
  by: Change,
  looked?: readonly CoverSeen[],
): Promise<Moved> {
  const before = looked ?? (await middleCovers(page));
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

/** How far the covers that stay in the list have moved, as the first cover on the screen or every one in the upper half goes elsewhere. */
async function movedAsSomeLeave(
  page: Page,
  { to, half = false }: (typeof LEAVES)[string],
): Promise<Moved> {
  const middles = await middleCovers(page);
  const leaving = half ? Math.ceil(middles.length / 2) : 1;
  const goes = half
    ? await coversAbove(page, middles[leaving]?.top)
    : middles.slice(0, 1).map(({ id }) => id);
  return movedBy(
    page,
    (series) => to(series, new Set(goes)),
    middles.slice(leaving),
  );
}

/** Every cover on the screen in a row above the place. */
function coversAbove(
  page: Page,
  place = Number.POSITIVE_INFINITY,
): Promise<readonly string[]> {
  return page.getByRole("main").evaluate((main, below) => {
    const view = main.getBoundingClientRect();
    return [...main.querySelectorAll<HTMLElement>("li [data-series-id]")]
      .filter((cell) => {
        const { top, bottom } = cell.getBoundingClientRect();
        return bottom > view.top && Math.round(top) < below;
      })
      .map((cell) => cell.dataset.seriesId ?? "");
  }, place);
}

/** Makes the window a little lower than one row of the height rows have now. */
async function lowerToOneRow(page: Page): Promise<void> {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const lowerBy = await page.getByRole("main").evaluate((main, less) => {
    const row = main.querySelector("li[aria-posinset]");
    return main.clientHeight - (row?.clientHeight ?? 0) + 2 * less;
  }, A_LITTLE_PX);
  await page.setViewportSize({ width, height: height - lowerBy });
  await framesOrAMomentPassed(page);
}

/** Scrolls one row over all of a window made that low, twice since an upright tablet draws its rows at another height once its window is low. */
async function showOneRow(page: Page): Promise<readonly CoverSeen[]> {
  await lowerToOneRow(page);
  await lowerToOneRow(page);
  await page.getByRole("main").evaluate((main, less) => {
    const view = main.getBoundingClientRect();
    const row = [...main.querySelectorAll("li[aria-posinset]")].find(
      (cell) => cell.getBoundingClientRect().bottom > view.top + 2 * less,
    );
    main.scrollBy(0, (row?.getBoundingClientRect().top ?? 0) - view.top + less);
  }, A_LITTLE_PX);
  await page.waitForTimeout(SETTLES_WITHIN_MS);
  return middleCovers(page);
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

/** Scrolls past the long titles to covers that all have short ones, and has a scan's series come after their count. */
async function openPartway(page: Page, view: LibraryView): Promise<void> {
  library.view = view;
  await page.goto("/");
  await expect(
    page.getByRole("main").locator("li [data-series-id]").first(),
  ).toBeVisible();
  await framesOrAMomentPassed(page);
  await jumpPartway(page, AMONG_THE_LONG);
  await strayCovers(page, { px: -300, count: 4 });
  await strayCovers(page, { px: 600, count: 6 });
  library.readsTakeMs = COUNTED_FIRST_BY_MS;
}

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
        await openPartway(page, view);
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
        expect(await strayCovers(page, { px: -300, count: 4 })).toEqual([]);
      });

      test(`${name} stay in place as series among them go elsewhere`, async ({
        page,
      }) => {
        await openPartway(page, view);

        const moved: Record<string, Moved> = {};
        for (const [leave, how] of Object.entries(LEAVES)) {
          moved[leave] = await movedAsSomeLeave(page, how);
        }

        expect(moved).toEqual({
          "the first goes to the front": [],
          "the first goes to the end": [],
          "the first is removed": [],
          "the first half goes to the front": [],
        });
      });
    }

    for (const name of ["covers", "a list"] as const) {
      test(`${name} stay in place as the only one on the screen goes to the front`, async ({
        page,
      }) => {
        await openPartway(page, VIEWS[name]);
        const [only, ...others] = await showOneRow(page);
        expect(only).toBeDefined();
        expect(others).toEqual([]);
        const { series } = library.holds;
        const before =
          series[series.findIndex(({ id }) => id === only?.id) - 1];

        await scanChanges(page, (all) =>
          toTheFront(all, new Set([only?.id ?? ""])),
        );

        expect(await middleCovers(page)).toEqual([
          { id: before?.id, top: only?.top },
        ]);
      });
    }
  });
}
