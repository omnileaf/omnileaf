import type { Locator, Page } from "@playwright/test";

import type {
  Inclusion,
  LibraryFilter,
  LibraryListing,
} from "../../src/lib/ipc/bindings.ts";
import { pseudoText } from "../../src/lib/language/pseudo-locale.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  onPlatform,
  screenSizeOf,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  transitionsOf,
  viewportOf,
  watchTransitions,
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import type { WireSeries } from "./series-catalog.ts";
import { drawTestBracketsInOneWeight } from "./stand-in-font.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";

type Box = Awaited<ReturnType<typeof boxOf>>;

interface FakeSeries {
  readonly series: WireSeries;
  readonly addedAt: number;
  readonly isStarted: boolean;
}

const PANEL_WIDTH = 380;
const BADGE_ON_PHONES = 40;
const BADGE_ON_WIDER_SCREENS = 36;
const TOUCH_TARGET = 48;

function fakeSeries(
  number: number,
  {
    addedAt,
    unread,
    isStarted,
  }: { addedAt: number; unread: number; isStarted: boolean },
): FakeSeries {
  const name = String(number).padStart(2, "0");
  return {
    series: {
      id: `0190a3e4-0000-8000-8000-0000000000${name}`,
      localNumber: number,
      title: `Sample Series ${name}`,
      bookCount: 2,
      volumeCount: 0,
      chapterCount: 0,
      unreadCount: unread,
      cover: null,
      language: null,
      hasDownloads: false,
      isConnected: true,
      isAdult: false,
      continuesFrom: null,
    },
    addedAt,
    isStarted,
  };
}

const CATALOG: readonly FakeSeries[] = [
  fakeSeries(1, { addedAt: 3, unread: 2, isStarted: false }),
  fakeSeries(2, { addedAt: 6, unread: 2, isStarted: true }),
  fakeSeries(3, { addedAt: 1, unread: 1, isStarted: true }),
  fakeSeries(4, { addedAt: 5, unread: 0, isStarted: true }),
  fakeSeries(5, { addedAt: 2, unread: 2, isStarted: false }),
  fakeSeries(6, { addedAt: 4, unread: 0, isStarted: true }),
];

function meets(inclusion: Inclusion, condition: boolean): boolean {
  switch (inclusion) {
    case "any":
      return true;
    case "only":
      return condition;
    case "hide":
      return !condition;
  }
}

function letThrough(filter: LibraryFilter): readonly FakeSeries[] {
  return CATALOG.filter(
    ({ series, isStarted }) =>
      meets(filter.unread, series.unreadCount > 0) &&
      meets(filter.started, isStarted) &&
      meets(filter.finished, series.unreadCount === 0),
  );
}

function listed(listing: LibraryListing): WireSeries[] {
  const sign = listing.sort.direction === "ascending" ? 1 : -1;
  return letThrough(listing.filter)
    .toSorted((one, other) =>
      listing.sort.by === "title"
        ? sign * one.series.title.localeCompare(other.series.title)
        : sign * (one.addedAt - other.addedAt),
    )
    .map(({ series }) => series);
}

function titles(numbers: readonly number[]): string[] {
  return numbers.map(
    (number) => `Sample Series ${String(number).padStart(2, "0")}`,
  );
}

let storedListing: LibraryListing = NEW_LIBRARY_LISTING;

const FILTERING_BACKEND = {
  ...DEFAULT_BACKEND,
  librarySeries: (_after, listing) => ({
    series: listed(listing),
    next: null,
  }),
  librarySeriesCount: (filter) => letThrough(filter).length,
  libraryListing: () => storedListing,
  setLibraryListing: (listing) => {
    storedListing = listing;
    return null;
  },
} satisfies FakeBackend;

test.use({ backend: FILTERING_BACKEND });

test.beforeEach(() => {
  storedListing = NEW_LIBRARY_LISTING;
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function filterButton(page: Page): Locator {
  return page
    .getByRole("main")
    .getByRole("button", { name: /^Sort and filter/ });
}

function isDocked(page: Page): boolean {
  return screenSizeOf(page) === "desktop";
}

function panelRole(page: Page): "complementary" | "dialog" {
  return isDocked(page) ? "complementary" : "dialog";
}

function filterAndSort(page: Page): Locator {
  return page.getByRole(panelRole(page), { name: "Sort and filter" });
}

function isBesideTitle(box: Box, title: Box): boolean {
  const middle = box.y + box.height / 2;
  return middle > title.y && middle < title.y + title.height;
}

function isPhone(page: Page): boolean {
  return screenSizeOf(page) === "phone";
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesList(page).getByRole("listitem").first()).toBeVisible();
}

async function listedTitles(page: Page): Promise<string[]> {
  return seriesList(page).getByRole("listitem").allInnerTexts();
}

async function expectTitles(page: Page, numbers: readonly number[]) {
  await expect(seriesList(page).getByRole("listitem")).toHaveText(
    titles(numbers).map((title) => new RegExp(title)),
  );
}

async function openFilterAndSort(page: Page): Promise<Locator> {
  await filterButton(page).click();
  await expect(filterAndSort(page)).toBeVisible();
  await settle(filterAndSort(page));
  return filterAndSort(page);
}

function readStates(page: Page): Locator {
  return filterAndSort(page).getByRole("group", { name: "Read state" });
}

async function chooseReadState(
  page: Page,
  state: "Any" | "Unread" | "In progress" | "Read",
): Promise<void> {
  await readStates(page)
    .getByRole("radio", { name: state, exact: true })
    .click();
}

async function sortBy(
  page: Page,
  sort:
    | "Title"
    | "Recently read"
    | "Recently added"
    | "Last updated"
    | "Unread count"
    | "Time left to finish",
) {
  await filterAndSort(page)
    .getByRole("combobox", { name: "Sort by" })
    .selectOption(sort);
}

function directionButton(page: Page, name: string): Locator {
  return filterAndSort(page).getByRole("button", { name });
}

test("opens filter and sort from the library's header", async ({ page }) => {
  await openLibrary(page);

  const panel = await openFilterAndSort(page);

  await expect(
    panel.getByRole("heading", { name: "Sort and filter" }),
  ).toBeVisible();
  await expect(panel.getByRole("combobox", { name: "Sort by" })).toHaveValue(
    "title",
  );
  await expect(
    readStates(page).getByRole("radio", { name: "Any" }),
  ).toBeChecked();
});

test("heads filter and sort with a round accent badge beside its title, with Reset on the same line", async ({
  page,
}) => {
  await openLibrary(page);
  const panel = await openFilterAndSort(page);
  const title = panel.getByRole("heading", { name: "Sort and filter" });
  const badge = title.locator("xpath=preceding-sibling::*[1]");
  const size = isPhone(page) ? BADGE_ON_PHONES : BADGE_ON_WIDER_SCREENS;

  const titleBox = await boxOf(title);
  const badgeBox = await boxOf(badge);

  expect([badgeBox.width, badgeBox.height]).toEqual([size, size]);
  expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(titleBox.x);
  expect(isBesideTitle(badgeBox, titleBox)).toBe(true);
  await expect(badge).toHaveAttribute("aria-hidden", "true");
  await expect(badge.locator("svg, [data-icon]")).toHaveCount(1);
  expect(
    await badge.evaluate((element) => {
      const style = getComputedStyle(element);
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--color-accent-soft)";
      document.body.append(probe);
      const accentSoft = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return [
        style.backgroundColor === accentSoft,
        Number.parseFloat(style.borderRadius) >= element.clientWidth / 2,
      ];
    }),
  ).toEqual([true, true]);
  const onTheTitleLine = isDocked(page)
    ? [panel.getByRole("button", { name: "Close sort and filter" })]
    : [panel.getByRole("button", { name: "Reset" })];
  if (screenSizeOf(page) === "tablet") {
    onTheTitleLine.push(panel.getByRole("button", { name: "Close" }));
  }
  for (const button of onTheTitleLine) {
    expect(isBesideTitle(await boxOf(button), titleBox)).toBe(true);
  }
});

test("lists only the series never opened once Unread is chosen, and stores it", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await chooseReadState(page, "Unread");

  await expectTitles(page, [1, 5]);
  await expect
    .poll(() => storedListing.filter)
    .toEqual({
      ...NEW_LIBRARY_LISTING.filter,
      unread: "any",
      started: "hide",
      finished: "any",
    });
});

test("lists the series opened and not finished once In progress is chosen, and the finished ones once Read is", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await chooseReadState(page, "In progress");
  await expectTitles(page, [2, 3]);
  await chooseReadState(page, "Read");

  await expectTitles(page, [4, 6]);
  await expect
    .poll(() => storedListing.filter)
    .toEqual({
      ...NEW_LIBRARY_LISTING.filter,
      unread: "any",
      started: "any",
      finished: "only",
    });
});

test("lists the series added last first once recently added is chosen, and reverses them on asking", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await sortBy(page, "Recently added");

  await expectTitles(page, [2, 4, 6, 1, 5, 3]);
  await directionButton(
    page,
    "Order: newest first. Change to oldest first",
  ).click();
  await expectTitles(page, [3, 5, 1, 6, 4, 2]);
  await expect
    .poll(() => storedListing.sort)
    .toEqual({ by: "dateAdded", direction: "ascending" });
});

test("asks for the series read last first once recently read is chosen", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await sortBy(page, "Recently read");

  await expect(
    directionButton(page, "Order: newest first. Change to oldest first"),
  ).toBeVisible();
  await expect
    .poll(() => storedListing.sort)
    .toEqual({ by: "lastRead", direction: "descending" });
});

test("asks for the series updated last first once last updated is chosen", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await sortBy(page, "Last updated");

  await expect(
    directionButton(page, "Order: newest first. Change to oldest first"),
  ).toBeVisible();
  await expect
    .poll(() => storedListing.sort)
    .toEqual({ by: "lastUpdated", direction: "descending" });
});

test("asks for the series with the most unread books first once unread count is chosen, and the fewest on asking", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await sortBy(page, "Unread count");
  await directionButton(
    page,
    "Order: most unread first. Change to fewest unread first",
  ).click();

  await expect(
    directionButton(
      page,
      "Order: fewest unread first. Change to most unread first",
    ),
  ).toBeVisible();
  await expect
    .poll(() => storedListing.sort)
    .toEqual({ by: "unreadCount", direction: "ascending" });
});

test("asks for the series quickest to finish first once time left is chosen, noting it uses the reading speed", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await sortBy(page, "Time left to finish");

  await expect(
    directionButton(page, "Order: shortest first. Change to longest first"),
  ).toBeVisible();
  await expect(
    filterAndSort(page).getByRole("combobox", { name: "Sort by" }),
  ).toHaveAccessibleDescription("Time left uses your reading speed.");
  await expect
    .poll(() => storedListing.sort)
    .toEqual({ by: "timeLeft", direction: "ascending" });
});

test("lists the titles from Z to A on asking", async ({ page }) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  await directionButton(page, "Order: A to Z. Change to Z to A").click();

  await expectTitles(page, [6, 5, 4, 3, 2, 1]);
  await expect(
    directionButton(page, "Order: Z to A. Change to A to Z"),
  ).toBeVisible();
});

test.describe("in large text on Linux", () => {
  testOnlyInItsWebview("linux");
  test.use({ platform: "linux", viewport: { width: 1280, height: 800 } });

  test("gives the sort field room for its words", async ({ page }) => {
    await setTextScale(page, 2);
    await openLibrary(page);
    await openFilterAndSort(page);
    const field = page.getByRole("combobox", { name: "Sort by", exact: true });
    const spare = await field.evaluate((element) => {
      const { lineHeight, paddingTop, paddingBottom } =
        getComputedStyle(element);
      return (
        element.clientHeight -
        Number.parseFloat(paddingTop) -
        Number.parseFloat(paddingBottom) -
        Number.parseFloat(lineHeight)
      );
    });
    expect(spare).toBeGreaterThanOrEqual(0);
  });

  test("keeps the sort order level with the field beside it", async ({
    page,
  }) => {
    await setTextScale(page, 2);
    await openLibrary(page);
    await openFilterAndSort(page);
    const field = await boxOf(
      page.getByRole("combobox", { name: "Sort by", exact: true }),
    );
    const order = await boxOf(
      directionButton(page, "Order: A to Z. Change to Z to A"),
    );
    expect(order.y + order.height / 2).toBeCloseTo(
      field.y + field.height / 2,
      0,
    );
  });
});

test("says how many series the filter lets through", async ({ page }) => {
  await openLibrary(page);
  const panel = await openFilterAndSort(page);

  await chooseReadState(page, "Read");

  if (isPhone(page)) {
    await panel.getByRole("button", { name: "Show 2 series" }).click();
    await expect(panel).toBeHidden();
  } else {
    await expect(panel.getByText("2 series match")).toBeVisible();
  }
});

test("tells screen readers how many series match as the filter changes", async ({
  page,
}) => {
  await openLibrary(page);
  const panel = await openFilterAndSort(page);

  await chooseReadState(page, "Read");

  await expect(panel.getByRole("status")).toHaveText("2 series match");
});

test("marks the filter button with how many filters are on", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);
  await chooseReadState(page, "In progress");

  await page.keyboard.press("Escape");

  await expect(filterButton(page)).toHaveAccessibleName(
    "Sort and filter, 1 filter on",
  );
  await expect(filterButton(page)).toContainText("1");
});

test("puts the sort and every filter back as a new library has them on Reset", async ({
  page,
}) => {
  storedListing = {
    sort: { by: "dateAdded", direction: "ascending" },
    filter: {
      ...NEW_LIBRARY_LISTING.filter,
      unread: "only",
      started: "any",
      finished: "any",
    },
  };
  await openLibrary(page);
  const panel = await openFilterAndSort(page);

  await panel.getByRole("button", { name: "Reset" }).click();

  await expectTitles(page, [1, 2, 3, 4, 5, 6]);
  await expect.poll(() => storedListing).toEqual(NEW_LIBRARY_LISTING);
});

for (const { platform, weight, token, isTouch } of [
  {
    platform: "linux",
    weight: "500",
    token: "--color-foreground",
    isTouch: false,
  },
  {
    platform: "android",
    weight: "500",
    token: "--color-accent",
    isTouch: true,
  },
  {
    platform: "ios",
    weight: "510",
    token: "--native-color-on-bar-button",
    isTouch: true,
  },
] as const) {
  test.describe(`on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      backend: {
        ...FILTERING_BACKEND,
        appInfo: onPlatform(platform).backend.appInfo,
      },
    });

    test(`sets Reset in ${platform}'s own weight and colour`, async ({
      page,
    }) => {
      await openLibrary(page);
      await openSortAndFilter(page);
      const panel = isTouch
        ? page.getByRole("dialog", { name: "Sort and filter" })
        : filterAndSort(page);
      await expect(panel).toBeVisible();
      await settle(panel);

      const reset = panel.getByRole("button", { name: "Reset" });

      const look =
        platform === "ios" && !isPhone(page)
          ? ({
              weight: "400",
              token: "--native-color-on-button-plain",
            } as const)
          : platform === "android" && isPhone(page)
            ? ({ weight, token: "--native-color-on-button-plain" } as const)
            : { weight, token };

      await expect(reset).toHaveCSS("font-weight", look.weight);
      await expect(reset).toHaveCSS(
        "color",
        await tokenColour(page, look.token),
      );
    });
  });
}

test("lists the library by the sort and filter stored on this device", async ({
  page,
}) => {
  storedListing = {
    sort: { by: "dateAdded", direction: "descending" },
    filter: {
      ...NEW_LIBRARY_LISTING.filter,
      unread: "only",
      started: "any",
      finished: "any",
    },
  };

  await openLibrary(page);

  await expectTitles(page, [2, 1, 5, 3]);
  await expect(filterButton(page)).toHaveAccessibleName(
    "Sort and filter, 1 filter on",
  );
});

test("says when no series meet the filter and clears it on asking", async ({
  page,
}) => {
  storedListing = {
    sort: NEW_LIBRARY_LISTING.sort,
    filter: {
      ...NEW_LIBRARY_LISTING.filter,
      unread: "only",
      started: "any",
      finished: "only",
    },
  };
  await page.goto("/");
  const noMatches = page.getByRole("region", {
    name: "No series match these filters",
  });
  await expect(noMatches).toContainText("Your library hasn’t changed.");
  await expect(filterButton(page)).toBeVisible();

  await noMatches.getByRole("button", { name: "Clear all filters" }).click();

  await expectTitles(page, [1, 2, 3, 4, 5, 6]);
  await expect.poll(() => storedListing).toEqual(NEW_LIBRARY_LISTING);
});

test("closes on Escape and hands focus back to the button that opened it", async ({
  page,
}) => {
  await openLibrary(page);
  await filterButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(filterAndSort(page)).toBeVisible();

  await page.keyboard.press("Escape");

  await expect(filterAndSort(page)).toBeHidden();
  await expect(filterButton(page)).toBeFocused();
});

test("moves between the read states with the arrow keys and picks one with Space", async ({
  page,
}) => {
  await openLibrary(page);
  await openFilterAndSort(page);
  await readStates(page).getByRole("radio", { name: "Any" }).focus();

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");

  await expect(
    readStates(page).getByRole("radio", { name: "Unread" }),
  ).toBeChecked();
  await expectTitles(page, [1, 5]);
});

test("slides up from the foot of a phone, and stands against the end of wider screens", async ({
  page,
}) => {
  test.skip(isDocked(page), "a desktop docks the panel beside the grid");
  await openLibrary(page);
  const panel = await openFilterAndSort(page);

  const box = await boxOf(panel);

  const { width, height } = viewportOf(page);
  expect(box.y + box.height).toBeCloseTo(height, 0);
  if (isPhone(page)) {
    expect(box.width).toBe(width);
  } else {
    expect(box.y).toBe(0);
    expect(box.width).toBe(PANEL_WIDTH);
    expect(box.x + box.width).toBeCloseTo(width, 0);
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(panel).toBeHidden();
  }
});

test("stands against the left of wider screens in a right-to-left layout", async ({
  page,
}) => {
  await openLibrary(page);
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
  });

  const box = await boxOf(await openFilterAndSort(page));

  expect(box.x).toBe(0);
});

test("keeps filter and sort inside the screen in a longer language", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("omnileaf.language", "en-XA");
  });
  await page.goto("/");
  await expect(
    page.getByRole("main").getByRole("listitem").first(),
  ).toBeVisible();
  await page
    .locator("main header")
    .getByRole("button", { name: pseudoText("Sort and filter") })
    .click();

  const panel = page.getByRole(panelRole(page));
  await expect(panel).toBeVisible();
  const overflows = await panel.evaluate(
    (element) => element.scrollWidth > element.clientWidth,
  );

  expect(overflows).toBe(false);
});

for (const language of ["en", "en-XA"] as const) {
  const text = (english: string) =>
    language === "en" ? english : pseudoText(english);

  test(`keeps the read states' boxes still as the choice changes in ${language}`, async ({
    page,
  }) => {
    await page.addInitScript((language) => {
      window.localStorage.setItem("omnileaf.language", language);
    }, language);
    await page.goto("/");
    await expect(
      page.getByRole("main").getByRole("listitem").first(),
    ).toBeVisible();
    await page
      .locator("main header")
      .getByRole("button", { name: text("Sort and filter") })
      .click();
    const panel = page.getByRole(panelRole(page));
    await expect(panel).toBeVisible();
    await drawTestBracketsInOneWeight(page);
    await settle(panel);
    const segments = panel
      .getByRole("group", { name: text("Read state") })
      .getByRole("radio");
    const boxesOf = async (choices: Locator) => {
      const boxes = [];
      for (const choice of await choices.all()) {
        boxes.push(await boxOf(choice));
      }
      return boxes;
    };

    const segmentsBefore = await boxesOf(segments);
    for (const choice of [text("Read"), text("Unread")]) {
      await segments.filter({ hasText: new RegExp(`^${choice}$`) }).click();
      await expect(
        segments.filter({ hasText: new RegExp(`^${choice}$`) }),
      ).toBeChecked();
      expect(await boxesOf(segments)).toEqual(segmentsBefore);
    }
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`filter and sort have no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    storedListing = {
      sort: NEW_LIBRARY_LISTING.sort,
      filter: {
        ...NEW_LIBRARY_LISTING.filter,
        unread: "any",
        started: "hide",
        finished: "any",
      },
    };
    await openLibrary(page);
    await openFilterAndSort(page);
    await expect(
      readStates(page).getByRole("radio", { name: "Unread" }),
    ).toBeChecked();

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });
}

test("the sort list has no accessibility violations", async ({ page }) => {
  await openLibrary(page);
  await openFilterAndSort(page);

  const violations = await accessibilityViolations(page);

  expect(violations).toEqual([]);
  expect(await listedTitles(page)).toHaveLength(CATALOG.length);
});

test.describe("when a filter leaves no series", () => {
  test.use({
    backend: {
      ...FILTERING_BACKEND,
      librarySeries: (after, listing) =>
        listing.filter.started === "only"
          ? { series: [], next: null }
          : FILTERING_BACKEND.librarySeries(after, listing),
    },
  });

  test("keeps filter and sort open as the filter is set back to Any, and lists the series again", async ({
    page,
  }) => {
    await openLibrary(page);
    await openFilterAndSort(page);
    await chooseReadState(page, "In progress");
    await expect(
      page.getByRole("region", { name: "No series match these filters" }),
    ).toBeVisible();

    await chooseReadState(page, "Any");

    await expectTitles(page, [1, 2, 3, 4, 5, 6]);
    await expect(filterAndSort(page)).toBeVisible();
  });
});

test.describe("when the library holds no series and a filter is stored", () => {
  test.use({
    backend: {
      ...FILTERING_BACKEND,
      librarySeries: () => ({ series: [], next: null }),
      librarySeriesCount: () => 0,
      libraryListing: () => ({
        ...NEW_LIBRARY_LISTING,
        filter: { ...NEW_LIBRARY_LISTING.filter, unread: "only" },
      }),
    },
  });

  test("says the library is empty and offers adding a folder instead of blaming the filter", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByText("Your library is empty")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "No series match these filters" }),
    ).toBeHidden();
  });
});

test("slides in as it opens, which reduced motion turns into appearing at once", async ({
  page,
}) => {
  test.skip(isDocked(page), "a desktop docks the panel at once");
  await openLibrary(page);
  const transitions = await watchTransitions(page);

  await filterButton(page).click();

  await expect.poll(transitions).toContain("dialog translate");
  await page.keyboard.press("Escape");
  await expect(filterAndSort(page)).toBeHidden();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await filterButton(page).click();
  await expect(filterAndSort(page)).toBeVisible();
  expect(await transitionsOf(filterAndSort(page))).toEqual([]);
});

test("lists the filter in use as a chip under the library, and takes it off with its cross", async ({
  page,
}) => {
  storedListing = {
    ...NEW_LIBRARY_LISTING,
    filter: {
      ...NEW_LIBRARY_LISTING.filter,
      unread: "any",
      started: "hide",
      finished: "any",
    },
  };
  await openLibrary(page);
  const inUse = page.getByRole("list", { name: "Filters in use" });

  await expect(inUse.getByRole("listitem")).toHaveText(["Unread"]);
  await inUse.getByRole("button", { name: "Remove Unread" }).click();

  await expectTitles(page, [1, 2, 3, 4, 5, 6]);
  await expect(inUse).toHaveCount(0);
});

test("clears every filter in use with Clear all", async ({ page }) => {
  storedListing = {
    ...NEW_LIBRARY_LISTING,
    filter: {
      ...NEW_LIBRARY_LISTING.filter,
      unread: "any",
      started: "any",
      finished: "only",
    },
  };
  await openLibrary(page);

  await page.getByRole("button", { name: "Clear all" }).click();

  await expectTitles(page, [1, 2, 3, 4, 5, 6]);
  await expect
    .poll(() => storedListing.filter)
    .toEqual(NEW_LIBRARY_LISTING.filter);
});

for (const platform of ["android", "ios"] as const) {
  test.describe(`on ${platform}`, () => {
    test.use({
      backend: {
        ...FILTERING_BACKEND,
        appInfo: () => fakeAppInfo(platform),
      },
    });

    test("sizes Sort by and its direction for a finger", async ({ page }) => {
      await openLibrary(page);
      await openSortAndFilter(page);
      const panel = page.getByRole("dialog", { name: "Sort and filter" });
      await settle(panel);

      const select = await boxOf(
        panel.getByRole("combobox", { name: "Sort by" }),
      );
      expect(select.height).toBeGreaterThanOrEqual(TOUCH_TARGET);

      if (platform === "ios") {
        const order = await boxOf(
          panel.getByRole("combobox", { name: "Order" }),
        );
        expect(order.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
        return;
      }

      const order = panel.getByRole("button", {
        name: "Order: A to Z",
        exact: true,
      });
      const direction = await boxOf(order);
      const reach = (TOUCH_TARGET - direction.height) / 2 - 1;
      const edge = await order.evaluate((button, corner) => {
        const { left, top } = button.getBoundingClientRect();
        return (
          document.elementFromPoint(left - corner, top - corner) === button
        );
      }, reach);
      expect(edge).toBe(true);
    });
  });
}
