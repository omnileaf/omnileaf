import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { compositedContrast } from "../../../tests/components/contrast-ratio";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import {
  commands,
  type FoundSeries,
  type LibrarySeries,
  type Platform,
} from "#lib/ipc/bindings.ts";
import type { CoverPath } from "#lib/library/cover-url.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import SearchResults from "./SearchResults.svelte";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";

const REAL_TITLE = "Hidden Story";
const REAL_ID = "0190a3e4-0000-8000-8000-0000000000a1" as LibrarySeries["id"];
const STAND_IN = "Series 04";

beforeEach(() => {
  keepStandIns({
    series: [{ name: "0190a3e4-0000-8000-8000-0000000000a1", number: 4 }],
  });
});

afterEach(() => {
  clearMocks();
  forgetStandIns();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

async function foundSeries(): Promise<readonly FoundSeries[]> {
  mockIPC(() => ({
    series: [
      {
        matched: [{ field: "title" }],
        place: null,
        series: {
          id: "0190a3e4-0000-8000-8000-0000000000a1",
          localNumber: 1,
          title: REAL_TITLE,
          bookCount: 3,
          unreadCount: 3,
          isConnected: true,
          cover: "thumb/v1/0190a3e4-0000-8000-8000-0000000000a1/1/1",
        },
      },
    ],
    next: null,
  }));
  const page = await commands.librarySearch(
    null,
    {
      text: "hidden",
      filter: NEW_LIBRARY_LISTING.filter,
    },
    "reasons",
  );
  if (page.status === "error") {
    throw new Error("the backend found no series");
  }
  return page.data.series;
}

const fakeCoverUrl = (path: CoverPath): string => `omni://localhost/${path}`;

test("shows a stand-in for each title and no cover while Screenshot mode is on", async () => {
  const screen = await render(SearchResults, {
    found: await foundSeries(),
    count: 1,
    isComplete: true,
    onNearEnd: () => undefined,
    coverUrl: fakeCoverUrl,
    usesStandIns: true,
    listId: "results",
    activeKey: undefined,
    onOpen: () => undefined,
    onSelect: () => undefined,
    onFind: () => undefined,
    words: "",
    view: undefined,
    adultTreatment: "show",
  });

  const found = screen.getByRole("option").nth(0);
  await expect.element(found.getByText(STAND_IN)).toBeVisible();
  expect(found.getByText(REAL_TITLE).elements()).toHaveLength(0);
  expect(found.getByRole("presentation").elements()).toHaveLength(0);
});

test("shows each real title and cover while Screenshot mode is off", async () => {
  const screen = await render(SearchResults, {
    found: await foundSeries(),
    count: 1,
    isComplete: true,
    onNearEnd: () => undefined,
    coverUrl: fakeCoverUrl,
    usesStandIns: false,
    listId: "results",
    activeKey: undefined,
    onOpen: () => undefined,
    onSelect: () => undefined,
    onFind: () => undefined,
    words: "",
    view: undefined,
    adultTreatment: "show",
  });

  const found = screen.getByRole("option").nth(0);
  await expect.element(found.getByText(REAL_TITLE)).toBeVisible();
  await expect.element(found.getByRole("presentation")).toBeInTheDocument();
});

test("marks the matched word on the accent-soft fill on an iPhone", async () => {
  await page.viewport(390, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const screen = await render(SearchResults, {
    found: await foundSeries(),
    count: 1,
    isComplete: true,
    onNearEnd: () => undefined,
    coverUrl: fakeCoverUrl,
    usesStandIns: false,
    listId: "results",
    activeKey: undefined,
    onOpen: () => undefined,
    onSelect: () => undefined,
    onFind: () => undefined,
    words: "hidden",
    view: undefined,
    adultTreatment: "show",
  });

  const mark = screen.getByText("Hidden", { exact: true }).element();

  expect(getComputedStyle(mark).backgroundColor).toBe(
    resolvedColour("--color-native-accent-soft", "backgroundColor"),
  );
});

test("sets a result in 17 point regular type over two 15 point muted lines, under a semibold heading, on an iPhone", async () => {
  await page.viewport(390, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const screen = await render(SearchResults, {
    found: await foundSeries(),
    count: 1,
    isComplete: true,
    onNearEnd: () => undefined,
    coverUrl: fakeCoverUrl,
    usesStandIns: false,
    listId: "results",
    activeKey: undefined,
    onOpen: () => undefined,
    onSelect: () => undefined,
    onFind: () => undefined,
    words: "hidden",
    view: undefined,
    adultTreatment: "show",
  });

  const found = screen.getByRole("link").nth(0);
  const title = getComputedStyle(
    found.getByText("Hidden", { exact: true }).element().parentElement ??
      document.body,
  );
  const reason = getComputedStyle(
    found.getByText("Title", { exact: true }).element(),
  );
  const books = getComputedStyle(found.getByText("3 books").element());
  const heading = getComputedStyle(
    screen.getByRole("heading", { level: 2 }).element(),
  );

  expect({
    titleSize: title.fontSize,
    titleWeight: title.fontWeight,
    reasonSize: reason.fontSize,
    booksSize: books.fontSize,
    headingSize: heading.fontSize,
    headingWeight: heading.fontWeight,
    headingInk: heading.color,
    lineInk: reason.color,
  }).toEqual({
    titleSize: "17px",
    titleWeight: "400",
    reasonSize: "15px",
    booksSize: "15px",
    headingSize: "17px",
    headingWeight: "590",
    headingInk: resolvedColour("--color-muted", "color"),
    lineInk: resolvedColour("--color-muted", "color"),
  });
});

const WIDE_WINDOW = 1280;
const NARROW_WINDOW = 800;

async function renderOn(
  platform: Platform,
  options: {
    onOpen?: (series: LibrarySeries) => void;
    onSelect?: (series: LibrarySeries) => void;
    activeKey?: string;
    theme?: "light" | "dark";
  } = {},
) {
  await page.viewport(WIDE_WINDOW, 800);
  document.documentElement.dataset.theme = options.theme ?? "light";
  followCorePlatform(platform);
  const found = await foundSeries();
  return render(SearchResults, {
    found,
    count: 1,
    isComplete: true,
    onNearEnd: () => undefined,
    coverUrl: fakeCoverUrl,
    usesStandIns: false,
    listId: "results",
    activeKey: options.activeKey,
    onOpen: options.onOpen ?? (() => undefined),
    onSelect: options.onSelect ?? (() => undefined),
    onFind: () => undefined,
    words: "hidden",
    view: undefined,
    adultTreatment: "show",
  });
}

test("selects a result with a click and opens it with a double click on a Mac", async () => {
  const onOpen = vi.fn();
  const onSelect = vi.fn();
  const screen = await renderOn("macos", { onOpen, onSelect });
  const option = screen.getByRole("option").nth(0);

  await option.click();

  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onOpen).not.toHaveBeenCalled();

  await option.dblClick();

  expect(onOpen).toHaveBeenCalledTimes(1);
});

test.each(["windows", "linux"] as const)(
  "opens a result with one click and selects nothing on %s",
  async (platform) => {
    const onOpen = vi.fn();
    const onSelect = vi.fn();
    const screen = await renderOn(platform, { onOpen, onSelect });

    await screen.getByRole("option").nth(0).click();

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  },
);

test.each(["light", "dark"] as const)(
  "marks the matched word in the warning colours in a %s Mac window",
  async (theme) => {
    const screen = await renderOn("macos", { theme });

    const mark = getComputedStyle(
      screen.getByText("Hidden", { exact: true }).element(),
    );

    expect({
      fill: mark.backgroundColor,
      ink: mark.color,
      radius: mark.borderRadius,
    }).toEqual({
      fill: resolvedColour("--color-warning-soft", "backgroundColor"),
      ink: resolvedColour("--color-on-warning", "color"),
      radius: "3px",
    });
  },
);

test("keeps the chip fill behind the matched word on Windows", async () => {
  const screen = await renderOn("windows");

  const mark = getComputedStyle(
    screen.getByText("Hidden", { exact: true }).element(),
  );

  expect(mark.backgroundColor).toBe(
    resolvedColour("--color-chip", "backgroundColor"),
  );
});

test("puts the title of the selected result on the accent, with no fill behind the result, on a Mac", async () => {
  const series = await foundSeries();
  const screen = await renderOn("macos", {
    activeKey: series[0]?.series.id ?? "",
  });
  const option = screen.getByRole("option").nth(0);

  const title = getComputedStyle(
    option.getByText("Hidden", { exact: true }).element().parentElement ??
      document.body,
  );
  const result = getComputedStyle(option.element());

  expect({
    titleFill: title.backgroundColor,
    titleRadius: title.borderRadius,
    resultFill: result.backgroundColor,
  }).toEqual({
    titleFill: resolvedColour("--color-accent", "backgroundColor"),
    titleRadius: "4px",
    resultFill: "rgba(0, 0, 0, 0)",
  });
});

test("sets the title in 13 point medium type and the reason in 11 point type, under a bold 13 point heading, on a Mac", async () => {
  const screen = await renderOn("macos");
  const option = screen.getByRole("option").nth(0);

  const title = getComputedStyle(
    option.getByText("Hidden", { exact: true }).element().parentElement ??
      document.body,
  );
  const reason = getComputedStyle(
    option.getByText("Title", { exact: true }).element(),
  );
  const heading = getComputedStyle(
    screen.getByRole("heading", { level: 2 }).element(),
  );

  expect({
    titleSize: title.fontSize,
    titleWeight: title.fontWeight,
    titleTracking: title.letterSpacing,
    reasonSize: reason.fontSize,
    reasonTracking: reason.letterSpacing,
    headingSize: heading.fontSize,
    headingWeight: heading.fontWeight,
  }).toEqual({
    titleSize: "13px",
    titleWeight: "510",
    titleTracking: "-0.08px",
    reasonSize: "11px",
    reasonTracking: "0.06px",
    headingSize: "13px",
    headingWeight: "700",
  });
});

test.each([{ width: WIDE_WINDOW }, { width: NARROW_WINDOW }])(
  "spaces the covers 20px across and 24px down at $width px on a Mac",
  async ({ width }) => {
    const screen = await renderOn("macos");
    await page.viewport(width, 800);

    const grid = getComputedStyle(screen.getByRole("listbox").element());

    expect({ across: grid.columnGap, down: grid.rowGap }).toEqual({
      across: "20px",
      down: "24px",
    });
  },
);

const AWAY: LibrarySeries = {
  id: "0190a3e4-0000-8000-8000-0000000000a2" as LibrarySeries["id"],
  localNumber: 162,
  title: "The Harbour Letters",
  bookCount: 3,
  volumeCount: 0,
  chapterCount: 0,
  unreadCount: 3,
  cover: null,
  language: null,
  hasDownloads: false,
  continuesFrom: null,
  isAdult: false,
  isConnected: false,
};

function byTitle(series: readonly LibrarySeries[]): FoundSeries[] {
  return series.map((one) => ({
    series: one,
    matched: [{ field: "title" }],
    place: null,
  }));
}

async function renderAway(
  platform: Platform,
  handlers: {
    onOpen?: (series: LibrarySeries) => void;
    onFind?: (series: LibrarySeries) => void;
  } = {},
  width = 390,
  options: { activeKey?: string; theme?: "light" | "dark" } = {},
) {
  await page.viewport(width, 800);
  document.documentElement.dataset.theme = options.theme ?? "light";
  followCorePlatform(platform);
  return render(SearchResults, {
    found: byTitle([
      AWAY,
      { ...AWAY, id: REAL_ID, title: REAL_TITLE, isConnected: true },
    ]),
    count: 2,
    isComplete: true,
    onNearEnd: () => undefined,
    coverUrl: fakeCoverUrl,
    usesStandIns: false,
    listId: "results",
    activeKey: options.activeKey,
    onOpen: handlers.onOpen ?? (() => undefined),
    onSelect: () => undefined,
    onFind: handlers.onFind ?? (() => undefined),
    words: "",
    view: undefined,
    adultTreatment: "show",
  });
}

test("dims, mutes and tags a series that isn't connected on an Android phone", async () => {
  const screen = await renderAway("android");

  const away = screen.getByRole("button", { name: /^The Harbour Letters/ });
  const cover = away.element().querySelector('[data-slot="list-cover"]');

  await expect.element(away.getByText("Not connected")).toBeVisible();
  expect(cover === null ? undefined : getComputedStyle(cover).opacity).toBe(
    "0.45",
  );
});

test.each(["light", "dark"] as const)(
  "dims the cover of, tags and keeps in full ink a series that isn't connected on the iPhone's group, its folder button ending the row, in the %s theme",
  async (theme) => {
    const screen = await renderAway("ios", {}, 390, { theme });

    const away = screen.getByRole("button", { name: /^The Harbour Letters/ });
    const row = screen.getByRole("listitem").nth(0).element();
    const cover = away.element().querySelector('[data-slot="list-cover"]');
    const tag = getComputedStyle(
      away.element().querySelector('[data-slot="not-connected-tag"]') ??
        document.body,
    );
    const opens = away.element().getBoundingClientRect();
    const find = screen
      .getByRole("button", { name: "Find the folder for The Harbour Letters" })
      .element()
      .getBoundingClientRect();
    const box = row.getBoundingClientRect();

    expect({
      cover: cover === null ? undefined : getComputedStyle(cover).opacity,
      title: getComputedStyle(away.getByText("The Harbour Letters").element())
        .color,
      tagGround: tag.backgroundColor,
      tagInk: tag.color,
      startsRow: opens.left === box.left && opens.height === box.height,
      findBesideIt: find.left >= opens.right && find.right <= box.right,
      findTarget: find.width >= 44 && find.height >= 44,
    }).toEqual({
      cover: "0.45",
      title: resolvedColour("--color-foreground", "color"),
      tagGround: resolvedColour(
        "color-mix(in oklab, var(--color-danger) 10%, var(--native-color-group))",
        "backgroundColor",
      ),
      tagInk: resolvedColour("--native-color-on-button-destructive", "color"),
      startsRow: true,
      findBesideIt: true,
      findTarget: true,
    });
  },
);

test.each([
  ["iPhone", 390, 17],
  ["iPad", 900, 22],
] as const)(
  "ends an away result on an %s with a green 17 point folder icon in a 44 point button",
  async (_device, width, iconFromEnd) => {
    const screen = await renderAway("ios", {}, width);

    const find = screen
      .getByRole("button", { name: "Find the folder for The Harbour Letters" })
      .element();
    const button = find.getBoundingClientRect();
    const icon = find.querySelector("[data-icon]")?.getBoundingClientRect();

    expect({
      ink: getComputedStyle(find).color,
      button: [button.width, button.height],
      icon: [icon?.width, icon?.height],
      iconFromEnd: button.right - (icon?.x ?? 0) - (icon?.width ?? 0) / 2,
    }).toEqual({
      ink: resolvedColour("var(--text-color-accent, var(--primary))", "color"),
      button: [44, 44],
      icon: [17, 17],
      iconFromEnd,
    });
  },
);

test("opens an iPhone's result from anywhere in its row", async () => {
  const screen = await renderAway("ios");

  const row = screen.getByRole("listitem").nth(1).element();
  const link = screen
    .getByRole("link", { name: new RegExp(REAL_TITLE) })
    .element();

  expect(link.getBoundingClientRect().toJSON()).toEqual(
    row.getBoundingClientRect().toJSON(),
  );
});

test.each(["light", "dark"] as const)(
  "fills an iPhone's whole picked row, its folder button included, and keeps every word and the icon readable on it, in the %s theme",
  async (theme) => {
    const screen = await renderAway("ios", {}, 390, {
      activeKey: AWAY.id,
      theme,
    });

    const [picked, other] = screen
      .getByRole("listitem")
      .elements()
      .map((row) => getComputedStyle(row).backgroundColor);
    const away = screen.getByRole("button", { name: /^The Harbour Letters/ });
    const find = screen.getByRole("button", {
      name: "Find the folder for The Harbour Letters",
    });
    const contrasts = [
      away.getByText("The Harbour Letters"),
      away.getByText("Title", { exact: true }),
      away.getByText("Not connected"),
      find,
    ].map((part) =>
      compositedContrast(part.element(), [
        picked ?? "",
        getComputedStyle(part.element()).backgroundColor,
      ]),
    );

    expect({
      picked,
      isOtherPlain: other !== picked,
      isReadable: contrasts.map((contrast) => contrast >= 4.5),
      findInk: getComputedStyle(find.element()).color,
      isFindInkInstant:
        getComputedStyle(find.element()).transitionProperty === "none",
    }).toEqual({
      picked: resolvedColour("--native-color-row-selected", "backgroundColor"),
      isOtherPlain: true,
      isReadable: [true, true, true, true],
      isFindInkInstant: true,
      findInk: resolvedColour(
        "color-mix(in oklab, var(--native-color-cover-accent) 75%, var(--foreground))",
        "color",
      ),
    });
  },
);

test("leaves a connected series untagged on an Android phone", async () => {
  const screen = await renderAway("android");

  const connected = screen.getByRole("link", {
    name: new RegExp(REAL_TITLE),
  });

  expect(connected.getByText("Not connected").elements()).toHaveLength(0);
});

test("finds the folder from the icon that ends a series that isn't connected, without opening it", async () => {
  const found: string[] = [];
  const opened: string[] = [];
  const screen = await renderAway("android", {
    onFind: ({ title }) => found.push(title),
    onOpen: ({ title }) => opened.push(title),
  });

  await screen
    .getByRole("button", { name: "Find the folder for The Harbour Letters" })
    .click();

  expect({ found, opened }).toEqual({
    found: ["The Harbour Letters"],
    opened: [],
  });
});

test("tags no series on Windows", async () => {
  const screen = await renderAway("windows");

  expect(screen.getByText("Not connected").elements()).toHaveLength(0);
});

test("dims and tags a series that isn't connected on an Android tablet", async () => {
  const found: string[] = [];
  const screen = await renderAway(
    "android",
    { onFind: ({ title }) => found.push(title) },
    900,
  );

  const away = screen.getByRole("button", { name: /^The Harbour Letters/ });
  const cover = away.element().querySelector('[data-slot="list-cover"]');
  await screen
    .getByRole("button", { name: "Find the folder for The Harbour Letters" })
    .click();

  await expect.element(away.getByText("Not connected")).toBeVisible();
  expect({
    opacity: cover === null ? undefined : getComputedStyle(cover).opacity,
    found,
  }).toEqual({ opacity: "0.45", found: ["The Harbour Letters"] });
});

function typeOf(element: Element | null | undefined) {
  if (element === null || element === undefined) {
    throw new Error("the result drew no words");
  }
  const { fontSize, lineHeight, fontWeight, letterSpacing } =
    getComputedStyle(element);
  return [fontSize, lineHeight, fontWeight, letterSpacing];
}

test.each([
  ["under a cover", 1280, "tile"],
  ["beside a cover", 900, "row"],
] as const)(
  "draws a series' words %s on an Android tablet at %s px in the type of a %s",
  async (_, width, part) => {
    const screen = await renderAway("android", {}, width);
    const found = screen.getByRole("link", { name: new RegExp(REAL_TITLE) });

    expect({
      title: typeOf(found.getByText(REAL_TITLE).element()),
      line: typeOf(found.element().querySelector("[data-count-line]")),
    }).toEqual(
      part === "tile"
        ? {
            title: ["14px", "20px", "400", "0.25px"],
            line: ["12px", "16px", "400", "0.4px"],
          }
        : {
            title: ["16px", "24px", "400", "0.5px"],
            line: ["14px", "20px", "400", "0.25px"],
          },
    );
  },
);

test("lists an upright Android tablet's results in the phone's rows of 88px without a gap", async () => {
  const screen = await renderAway("android", {}, 800);
  const [first, second] = [
    ...screen
      .getByRole("list", { name: "Series found" })
      .element()
      .querySelectorAll("[role='listitem'], li"),
  ].map((row) => row.getBoundingClientRect());

  expect(first?.height).toBe(88);
  expect(second?.top).toBe(first?.bottom);
});

const LONG_TITLE =
  "The Lighthouse Keeper and the Long Winter of the Northern Harbour";

test.each(["ltr", "rtl"] as const)(
  "wraps a long series title onto two lines on an Android phone, %s, its link named in full",
  async (direction) => {
    await page.viewport(390, 800);
    document.documentElement.dir = direction;
    document.documentElement.dataset.theme = "light";
    followCorePlatform("android");
    const screen = await render(SearchResults, {
      found: byTitle([{ ...AWAY, title: LONG_TITLE, isConnected: true }]),
      count: 1,
      isComplete: true,
      onNearEnd: () => undefined,
      coverUrl: fakeCoverUrl,
      usesStandIns: false,
      listId: "results",
      activeKey: undefined,
      onOpen: () => undefined,
      onSelect: () => undefined,
      onFind: () => undefined,
      words: "",
      view: undefined,
      adultTreatment: "show",
    });

    const found = screen.getByRole("link").nth(0);
    const title = found.getByText(LONG_TITLE).element();
    const lines = Math.round(
      title.getBoundingClientRect().height /
        Number.parseFloat(getComputedStyle(title).lineHeight),
    );
    document.documentElement.removeAttribute("dir");

    expect([lines, title.scrollHeight <= title.clientHeight]).toEqual([
      2,
      true,
    ]);
    await expect
      .element(found)
      .toHaveAccessibleName(new RegExp(`^${LONG_TITLE}`));
  },
);

test.each([
  { direction: "ltr", scale: "1", lines: 1 },
  { direction: "rtl", scale: "1", lines: 1 },
  { direction: "ltr", scale: "2", lines: 2 },
  { direction: "rtl", scale: "2", lines: 2 },
] as const)(
  "fits a long matched line in $lines line(s) ending with an ellipsis on an Android phone, $direction, at text scale $scale",
  async ({ direction, scale, lines }) => {
    await page.viewport(390, 800);
    document.documentElement.dir = direction;
    document.documentElement.style.setProperty("--text-scale", scale);
    document.documentElement.dataset.theme = "light";
    followCorePlatform("android");
    const screen = await render(SearchResults, {
      found: [
        {
          series: { ...AWAY, isConnected: true, volumeCount: 8 },
          matched: [
            { field: "tag", name: `${LONG_TITLE} ${LONG_TITLE}` },
            { field: "person", name: "Author Harbour", role: "writer" },
          ],
          place: null,
        },
      ],
      count: 1,
      isComplete: true,
      onNearEnd: () => undefined,
      coverUrl: fakeCoverUrl,
      usesStandIns: false,
      listId: "results",
      activeKey: undefined,
      onOpen: () => undefined,
      onSelect: () => undefined,
      onFind: () => undefined,
      words: "harbour",
      view: undefined,
      adultTreatment: "show",
    });

    const line = screen.container.querySelector("[data-matched-in]");
    if (!(line instanceof HTMLElement)) {
      throw new Error("the result names no matched field");
    }
    await expect
      .poll(() =>
        Math.round(
          line.clientHeight /
            Number.parseFloat(getComputedStyle(line).lineHeight),
        ),
      )
      .toBe(lines);
    const isCut =
      line.scrollWidth > line.clientWidth ||
      line.scrollHeight > line.clientHeight;
    document.documentElement.removeAttribute("dir");
    document.documentElement.style.removeProperty("--text-scale");

    expect(isCut).toBe(true);
  },
);

test("lists an Android phone's series results as links and buttons, not a listbox", async () => {
  const opened: string[] = [];
  const screen = await renderAway("android", {
    onOpen: ({ title }) => opened.push(title),
  });

  await screen.getByRole("link", { name: new RegExp(REAL_TITLE) }).click();
  await screen.getByRole("button", { name: /^The Harbour Letters/ }).click();

  expect({
    listbox: screen.getByRole("listbox").elements().length,
    options: screen.getByRole("option").elements().length,
    items: screen.getByRole("listitem").elements().length,
    opened,
  }).toEqual({
    listbox: 0,
    options: 0,
    items: 2,
    opened: [REAL_TITLE, "The Harbour Letters"],
  });
});

test("reaches an Android phone's Find the folder by keyboard right after its row, a 40px button with a 48px target the row's tap never covers", async () => {
  const screen = await renderAway("android");
  const row = screen
    .getByRole("button", { name: /^The Harbour Letters/ })
    .element();
  const find = screen
    .getByRole("button", { name: "Find the folder for The Harbour Letters" })
    .element();
  row.focus();

  await userEvent.tab();
  const box = find.getBoundingClientRect();
  const target = getComputedStyle(find, "::before");
  const hit = document.elementFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  );

  expect({
    focused: document.activeElement === find,
    isExposed: find.closest("[aria-hidden=true]") === null,
    size: [box.width, box.height],
    target: [target.width, target.height],
    hitsFind: hit !== null && find.contains(hit),
    insideRow: row.contains(find),
  }).toEqual({
    focused: true,
    isExposed: true,
    size: [40, 40],
    target: ["48px", "48px"],
    hitsFind: true,
    insideRow: false,
  });
});

test.each<[string, Platform, number]>([
  ["Windows", "windows", 1280],
  ["Linux", "linux", 1280],
  ["a Mac", "macos", 1280],
])(
  "keeps the results a listbox of options on %s",
  async (_, platform, width) => {
    const screen = await renderAway(platform, {}, width);

    expect({
      listbox: screen.getByRole("listbox").elements().length,
      options: screen.getByRole("option").elements().length,
    }).toEqual({ listbox: 1, options: 2 });
  },
);

test.each([
  ["an iPhone", 390],
  ["an iPad", 820],
  ["an iPad on its side", 1366],
] as const)(
  "lists results as links on %s, and an away one as a dimmed, tagged button beside Find the folder",
  async (_, width) => {
    const opened: string[] = [];
    const found: string[] = [];
    const screen = await renderAway(
      "ios",
      {
        onOpen: ({ title }) => opened.push(title),
        onFind: ({ title }) => found.push(title),
      },
      width,
    );
    const away = screen.getByRole("button", {
      name: "The Harbour Letters, Title, 3 books, Not connected",
      exact: true,
    });
    const find = screen.getByRole("button", {
      name: "Find the folder for The Harbour Letters",
      exact: true,
    });
    const cover = away.element().querySelector('[data-slot="list-cover"]');

    await screen.getByRole("link", { name: new RegExp(REAL_TITLE) }).click();
    await away.click();
    await find.click();

    await expect.element(away.getByText("Not connected")).toBeVisible();
    expect({
      options: screen.getByRole("option").elements().length,
      opacity: cover === null ? undefined : getComputedStyle(cover).opacity,
      ink: getComputedStyle(
        away.getByText("The Harbour Letters", { exact: true }).element(),
      ).color,
      opened,
      found,
    }).toEqual({
      options: 0,
      opacity: "0.45",
      ink: resolvedColour("--color-foreground", "color"),
      opened: [REAL_TITLE, "The Harbour Letters"],
      found: ["The Harbour Letters"],
    });
  },
);

async function renderReason(
  platform: Platform,
  {
    width = 390,
    theme = "light",
    scale = "1",
    isConnected = true,
  }: {
    width?: number;
    theme?: "light" | "dark";
    scale?: "1" | "2";
    isConnected?: boolean;
  } = {},
) {
  await page.viewport(width, 800);
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.setProperty("--text-scale", scale);
  followCorePlatform(platform);
  const screen = await render(SearchResults, {
    found: [
      {
        series: { ...AWAY, title: "Night Letters", isConnected },
        matched: [{ field: "tag", name: "Harbour gate" }],
        place: null,
      },
    ],
    count: 1,
    isComplete: true,
    onNearEnd: () => undefined,
    coverUrl: fakeCoverUrl,
    usesStandIns: false,
    listId: "results",
    activeKey: undefined,
    onOpen: () => undefined,
    onSelect: () => undefined,
    onFind: () => undefined,
    words: "harbour",
    view: undefined,
    adultTreatment: "show",
  });
  const line = screen.container.querySelector("[data-matched-in]");
  const mark = line?.querySelector("mark");
  if (!(line instanceof HTMLElement) || !(mark instanceof HTMLElement)) {
    throw new Error("the result marks no word in its reason line");
  }
  document.documentElement.style.removeProperty("--text-scale");
  return {
    line: getComputedStyle(line).color,
    mark: getComputedStyle(mark).color,
  };
}

test.each([
  { theme: "light", scale: "1", isConnected: true },
  { theme: "dark", scale: "1", isConnected: true },
  { theme: "light", scale: "2", isConnected: true },
  { theme: "light", scale: "1", isConnected: false },
  { theme: "dark", scale: "1", isConnected: false },
] as const)(
  "draws the reason line's matched word in ink on its muted line on an Android phone, $theme, text scale $scale, connected $isConnected",
  async (options) => {
    const colours = await renderReason("android", options);

    expect(colours).toEqual({
      line: resolvedColour("--color-muted", "color"),
      mark: resolvedColour("--color-foreground", "color"),
    });
  },
);

test.each<[string, Platform, number, "inherits" | "ink" | "warning"]>([
  ["an iPhone", "ios", 390, "inherits"],
  ["an Android tablet", "android", 900, "ink"],
  ["Windows", "windows", 1280, "ink"],
  ["Linux", "linux", 1280, "ink"],
  ["a Mac", "macos", 1280, "warning"],
])(
  "keeps the reason line's matched word in its own platform's colour on %s",
  async (_, platform, width, ink) => {
    const colours = await renderReason(platform, { width });

    expect(colours.mark).toBe(
      ink === "inherits"
        ? colours.line
        : resolvedColour(
            ink === "ink" ? "--color-foreground" : "--color-on-warning",
            "color",
          ),
    );
  },
);
