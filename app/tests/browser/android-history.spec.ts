import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import {
  bookId,
  entry,
  seriesId,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";
import { groupToggle } from "./history-group.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const FIRST_BOOK = 4;
const SECOND_BOOK = 1;
const THIRD_BOOK = 3;
const FINISHED_BOOK = 5;
const FIRST_BOOK_PAGE = 14;
const FIRST_BOOK_PAGES = 192;
const TOP_BAR_HEIGHT = 64;
const STATUS_BAR_HEIGHT = 24;
const TITLE_START = 16;
const BAR_END_INSET = 8;
const MENU_REACH = 80;
const MENU_ICON = 20;
const MORE_BUTTON = 40;
const MORE_END_INSET = 12;
const CLEAR_END_INSET = 4;
const BAR_BUTTON_PAST_MORE = 4;
const TOUCH_TARGET = 48;
const EMPTY_INSET = 24;
const EMPTY_TITLE_GAP = 16;
const HEADING_START = 16;
const LIST_HEADER_GAP = 16;
const COVER_HEIGHT = 56;
const TRACK_THICKNESS = 4;
const TRACK_TO_MORE = 24;
const COVER_TO_WORDS = 16;
const LINE_TO_TRACK = 8;
const SKELETON_END = 24;
const SKELETON_COVER_TOP = 16;
const SEARCH_WORDS_START = 56;
const ACTION_ICON_SIZE = 20;
const TABLET_MENU_GAP = 8;
const FIRST_MORE = `More for ${seriesTitle(FIRST_BOOK)}, Volume 4`;
const CARD_RADIUS = "20px";
const NARROW_PHONE = { width: 320, height: 640 };
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const TABLETS = [TABLET, { width: 1280, height: 800 }] as const;
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const BOOK_ROW_ON_TABLET = 72;
const BOOK_ICON_ON_TABLET = 24;
const INSIDE_ROW_EDGE = 3;
const LONG_BOOK_TITLE =
  "Volume 4, the long way round the harbour and back again before the last ferry leaves for the winter, with every map, letter and note the crew kept along the way";

const BOOKS: readonly WireEntry[] = [
  entry(FIRST_BOOK, "2026-10-08T21:40:00.000Z", {
    state: "page",
    page: FIRST_BOOK_PAGE,
    pageCount: FIRST_BOOK_PAGES,
  }),
  entry(SECOND_BOOK, "2026-10-07T22:05:00.000Z", {
    state: "page",
    page: 3,
    pageCount: 24,
  }),
  entry(THIRD_BOOK, "2026-10-05T19:30:00.000Z", {
    state: "page",
    page: 18,
    pageCount: 40,
  }),
  entry(FINISHED_BOOK, "2026-10-05T18:30:00.000Z", { state: "end" }),
];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    readingHistory: () => ({ entries: [...BOOKS], next: null }),
  },
});

async function underStatusBar(page: Page): Promise<void> {
  await page.addInitScript((top) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-top",
        `${String(top)}px`,
      );
    });
  }, STATUS_BAR_HEIGHT);
}

async function openHistory(page: Page, screen = PHONE): Promise<void> {
  await page.setViewportSize(screen);
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  await expect(
    page.getByRole("heading", { level: 1, name: "History" }),
  ).toBeVisible();
}

async function expectTrackAcrossTheColumn(
  page: Page,
  screen: typeof PHONE,
): Promise<void> {
  await openHistory(page, screen);
  const row = page.getByRole("main").getByRole("listitem").first();
  const column = await boxOf(
    row.getByText(seriesTitle(FIRST_BOOK), { exact: true }).locator(".."),
  );
  const track = await boxOf(row.locator("[role='progressbar']"));

  expect(track.x).toBe(column.x);
  expect(track.width).toBe(column.width);
}

async function expectRowSpacing(
  page: Page,
  screen: typeof PHONE,
): Promise<void> {
  await openHistory(page, screen);
  const row = page.getByRole("main").getByRole("listitem").first();
  const cover = await boxOf(row.locator('[data-slot="list-cover"]'));
  const title = row.getByText(seriesTitle(FIRST_BOOK), { exact: true });
  const name = await boxOf(title);
  const line = await boxOf(title.locator("xpath=following-sibling::*[1]"));
  const track = await boxOf(row.locator("[role='progressbar']"));

  expect([
    Math.round(name.x - (cover.x + cover.width)),
    Math.round(line.y - (name.y + name.height)),
    Math.round(track.y - (line.y + line.height)),
  ]).toEqual([COVER_TO_WORDS, 0, LINE_TO_TRACK]);
}

async function pressedLook(
  page: Page,
  selector: string,
): Promise<{ fill: string; behind: string; target: [number, number] }> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("DOM.enable");
  await devtools.send("CSS.enable");
  const { root } = await devtools.send("DOM.getDocument");
  const { nodeId } = await devtools.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector,
  });
  await devtools.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: ["active"],
  });
  const look = await page.locator(selector).evaluate((element) => {
    const drawn = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const target = getComputedStyle(element, "::before");
    const start = drawn.left + Number.parseFloat(target.left);
    return {
      fill:
        style.backgroundImage === "none"
          ? style.backgroundColor
          : style.backgroundImage,
      behind: target.backgroundColor,
      target: [start, start + Number.parseFloat(target.width)] as [
        number,
        number,
      ],
    };
  });
  await devtools.detach();
  return look;
}

test.describe("History on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's top app bar");
  });

  test("draws a single 64px row with the title 16px from the start and the actions 8px from the end", async ({
    page,
  }) => {
    await openHistory(page);
    const title = page.getByRole("heading", { level: 1, name: "History" });
    const clear = page.getByRole("button", { name: "Clear History" });
    const titleBox = await title.boundingBox();
    const clearBox = await clear.boundingBox();

    expect(titleBox?.height).toBe(TOP_BAR_HEIGHT);
    expect(titleBox?.x).toBe(TITLE_START);
    expect(PHONE.width - ((clearBox?.x ?? 0) + (clearBox?.width ?? 0))).toBe(
      BAR_END_INSET,
    );
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openHistory(page);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }

  test("names each entry as continuing the book, saying the page once", async ({
    page,
  }) => {
    await openHistory(page);

    await expect(
      page
        .getByRole("main")
        .getByRole("link", { name: new RegExp(seriesTitle(FIRST_BOOK)) }),
    ).toHaveAccessibleName(
      new RegExp(
        `^Continue ${seriesTitle(FIRST_BOOK)}, Volume 4 · page 14 of 192 · 9:40\\sPM$`,
      ),
    );
    const row = page.getByRole("main").getByRole("listitem").first();
    await expect(row.locator("[role='progressbar']")).toHaveCount(1);
    await expect(row.getByRole("progressbar")).toHaveCount(0);
  });

  test("sets the day headings in medium-weight muted text with no reading time", async ({
    page,
  }) => {
    await openHistory(page);
    const today = page.getByRole("heading", { level: 2, name: "Today" });

    await expect(today).toHaveCSS("font-weight", "500");
    await expect(today).toHaveCSS(
      "color",
      await tokenColour(page, "--secondary-text"),
    );
    await expect(today).toHaveCSS("font-size", "14px");
    await expect(today).toHaveCSS("line-height", "20px");
    expect((await today.boundingBox())?.x).toBe(HEADING_START);
    await expect(page.getByTestId("group-total")).toHaveCount(0);
  });
  test("sets each series name at 16px in regular weight over a 14px line", async ({
    page,
  }) => {
    await openHistory(page);
    const row = page.getByRole("main").getByRole("listitem").first();
    const name = row.getByText("Sample Series 04", { exact: true });
    const line = row.getByText(/^Volume 4/);

    await expect(name).toHaveCSS("font-size", "16px");
    await expect(name).toHaveCSS("line-height", "24px");
    await expect(name).toHaveCSS("font-weight", "400");
    await expect(name).toHaveCSS("letter-spacing", "0.5px");
    await expect(line).toHaveCSS("font-size", "14px");
    await expect(line).toHaveCSS("line-height", "20px");
  });

  test("draws the more button as a 24px vertical-dots icon", async ({
    page,
  }) => {
    await openHistory(page);
    const more = page
      .getByRole("button", { name: FIRST_MORE })
      .locator('[data-icon="ellipsis"]');

    await expect(more).toHaveCSS("width", "24px");
    await expect(more).toHaveCSS("height", "24px");
  });

  test("opens an anchored menu of the entry's actions instead of a sheet", async ({
    page,
  }) => {
    await openHistory(page);
    const more = page.getByRole("button", { name: FIRST_MORE });
    await more.click();
    const menu = page.getByRole("menu");

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(menu.getByRole("menuitem")).toHaveText([
      /^\s*Continue reading\s*$/,
      /^\s*Open the series\s*$/,
      /^\s*Remove from History\s*$/,
    ]);
    const moreBox = await more.boundingBox();
    const menuBox = await menu.boundingBox();
    expect(menuBox?.y).toBeLessThan((moreBox?.y ?? 0) + MENU_REACH);
  });

  test("lists the entry's actions with 20px muted icons and no rule before Remove", async ({
    page,
  }) => {
    await openHistory(page);
    await page.getByRole("button", { name: FIRST_MORE }).click();
    const menu = page.getByRole("menu");
    const icons = menu.getByRole("menuitem").locator("[data-icon]");

    await expect(menu.getByRole("separator")).toHaveCount(0);
    await expect(icons).toHaveCount(3);
    for (const icon of await icons.all()) {
      await expect(icon).toHaveCSS("width", `${String(MENU_ICON)}px`);
      await expect(icon).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
    }
  });

  test("draws each entry's more button 40px wide, 12px from the edge, ending the menu at its edge", async ({
    page,
  }) => {
    await openHistory(page);
    const more = page.getByRole("button", { name: FIRST_MORE });
    const moreBox = await boxOf(more);
    await more.click();
    const menuBox = await boxOf(page.getByRole("menu"));

    expect(moreBox.width).toBe(MORE_BUTTON);
    expect(moreBox.height).toBe(MORE_BUTTON);
    expect(PHONE.width - (moreBox.x + moreBox.width)).toBe(MORE_END_INSET);
    expect(menuBox.x + menuBox.width).toBeCloseTo(moreBox.x + moreBox.width, 0);
  });

  test("opens an entry's menu right under its more button", async ({
    page,
  }) => {
    await openHistory(page);
    const more = page.getByRole("button", { name: FIRST_MORE });
    const moreBox = await boxOf(more);
    await more.click();
    const menu = page.getByRole("menu");

    await expect
      .poll(async () => (await boxOf(menu)).y)
      .toBe(moreBox.y + moreBox.height);
  });

  test("presses an entry's more button as a 40px circle with a 48px target", async ({
    page,
  }) => {
    await openHistory(page);
    const { fill, behind, target } = await pressedLook(
      page,
      `button[aria-label="${FIRST_MORE}"]`,
    );

    expect(fill).not.toBe("rgba(0, 0, 0, 0)");
    expect(behind).toBe("rgba(0, 0, 0, 0)");
    expect(target[1] - target[0]).toBe(TOUCH_TARGET);
    expect(target[1]).toBeLessThanOrEqual(PHONE.width);
  });

  test("spans each entry's progress track across the text column", async ({
    page,
  }) => {
    await expectTrackAcrossTheColumn(page, PHONE);
  });

  test("draws each entry's progress track 4px thick, ending 24px before its more button", async ({
    page,
  }) => {
    await openHistory(page);
    const row = page.getByRole("main").getByRole("listitem").first();
    const track = await boxOf(row.locator("[role='progressbar']"));
    const more = await boxOf(row.getByRole("button", { name: FIRST_MORE }));

    expect(track.height).toBe(TRACK_THICKNESS);
    expect(more.x - (track.x + track.width)).toBe(TRACK_TO_MORE);
  });

  test("ends every row's progress track at the same place, whatever its text", async ({
    page,
  }) => {
    await openHistory(page);
    const tracks = await page
      .getByRole("main")
      .locator("[role='progressbar']")
      .evaluateAll((bars) =>
        bars.map((bar) => Math.round(bar.getBoundingClientRect().right)),
      );

    expect(new Set(tracks).size).toBe(1);
  });

  test("puts each day heading 16px under the bar or the row above it", async ({
    page,
  }) => {
    await openHistory(page);
    const bar = await boxOf(
      page.locator("header").filter({
        has: page.getByRole("heading", { level: 1, name: "History" }),
      }),
    );
    const today = await boxOf(
      page.getByRole("heading", { level: 2, name: "Today" }),
    );
    const yesterday = await boxOf(
      page.getByRole("heading", { level: 2, name: "Yesterday" }),
    );
    const lastToday = await boxOf(
      page.getByRole("region", { name: "Today" }).getByRole("listitem").last(),
    );

    expect(today.y - (bar.y + bar.height)).toBe(LIST_HEADER_GAP);
    expect(yesterday.y - (lastToday.y + lastToday.height)).toBe(
      LIST_HEADER_GAP,
    );
  });

  test("lines up each row's cover, text and more button on one centre with a 56px cover", async ({
    page,
  }) => {
    await openHistory(page);
    const row = page.getByRole("main").getByRole("listitem").first();
    const cover = await boxOf(row.locator('[data-slot="list-cover"]'));
    const name = await boxOf(
      row.getByText("Sample Series 04", { exact: true }),
    );
    const bar = await boxOf(row.locator("[role='progressbar']"));
    const more = await boxOf(row.getByRole("button", { name: FIRST_MORE }));
    const centreOf = (box: { y: number; height: number }) =>
      box.y + box.height / 2;
    const textCentre = (name.y + bar.y + bar.height) / 2;

    expect(cover.x).toBe(HEADING_START);
    expect(cover.height).toBeCloseTo(COVER_HEIGHT, 0);
    expect(Math.abs(centreOf(cover) - textCentre)).toBeLessThanOrEqual(1);
    expect(Math.abs(centreOf(more) - centreOf(cover))).toBeLessThanOrEqual(1);
  });

  test("sets each row's words 16px after its cover, the line straight under the name and the track 8px under the line", async ({
    page,
  }) => {
    await expectRowSpacing(page, PHONE);
  });

  test("fills one continuous track from its start up to the page reached", async ({
    page,
  }) => {
    await openHistory(page);
    const track = page
      .getByRole("main")
      .getByRole("listitem")
      .first()
      .locator("[role='progressbar']");
    const trackBox = await boxOf(track);
    const parts = track.locator("> div");
    const fill = await boxOf(parts.first());

    await expect(parts).toHaveCount(1);
    await expect(track).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-progress-rest"),
    );
    expect(fill.x).toBe(trackBox.x);
    expect(fill.width).toBeCloseTo(
      (trackBox.width * FIRST_BOOK_PAGE) / FIRST_BOOK_PAGES,
      0,
    );
  });

  test("draws no bar under a finished book", async ({ page }) => {
    await openHistory(page);
    const finished = page
      .getByRole("main")
      .getByRole("listitem")
      .filter({ hasText: "Sample Series 05" });

    await expect(finished).toBeVisible();
    await expect(finished.locator("[role='progressbar']")).toHaveCount(0);
  });

  test("opens the search in place of the title, in the same bar, with nothing behind the field", async ({
    page,
  }) => {
    await underStatusBar(page);
    await openHistory(page);
    const title = await boxOf(
      page.getByRole("heading", { level: 1, name: "History" }),
    );
    const firstEntry = page.getByRole("main").getByRole("listitem").first();
    const entryBefore = await boxOf(firstEntry);

    await page.getByRole("button", { name: "Search History" }).click();

    const field = page.getByRole("searchbox", { name: "Search History" });
    await expect(field).toBeFocused();
    const group = field.locator("xpath=ancestor::div[1]");
    const bar = await boxOf(field.locator("xpath=ancestor::div[2]"));
    await expect(group).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    expect(title.y).toBeGreaterThanOrEqual(STATUS_BAR_HEIGHT);
    expect([bar.y, bar.height]).toEqual([title.y, title.height]);
    expect((await boxOf(firstEntry)).y).toBe(entryBefore.y);
  });

  test("starts the typed words 56px in, 4px past the back arrow's own room, and keeps Clear 4px from the end", async ({
    page,
  }) => {
    await openHistory(page);
    await page.getByRole("button", { name: "Search History" }).click();
    const field = page.getByRole("searchbox", { name: "Search History" });
    await field.fill("harbor");

    const back = await boxOf(
      page.getByRole("button", { name: "Back to History" }),
    );
    const clear = await boxOf(
      page.getByRole("button", { name: "Clear", exact: true }),
    );

    expect((await boxOf(field)).x).toBe(SEARCH_WORDS_START);
    expect(back.x + back.width).toBe(SEARCH_WORDS_START - 8);
    expect(viewportOf(page).width - (clear.x + clear.width)).toBe(4);
  });

  test("puts the title back without moving the list when the search closes", async ({
    page,
  }) => {
    await underStatusBar(page);
    await openHistory(page);
    const firstEntry = page.getByRole("main").getByRole("listitem").first();
    const entryBefore = await boxOf(firstEntry);
    await page.getByRole("button", { name: "Search History" }).click();

    await page.getByRole("button", { name: "Back to History" }).click();

    await expect(
      page.getByRole("heading", { level: 1, name: "History" }),
    ).toBeVisible();
    expect((await boxOf(firstEntry)).y).toBe(entryBefore.y);
  });

  test("closes the search and clears it on back, and leaves History on the next back", async ({
    page,
  }) => {
    await openHistory(page);
    await page.getByRole("button", { name: "Search History" }).click();
    const field = page.getByRole("searchbox", { name: "Search History" });
    await field.fill("Volume 4");
    await expect(field).toHaveValue("Volume 4");

    await page.goBack();

    await expect(
      page.getByRole("heading", { level: 1, name: "History" }),
    ).toBeVisible();
    await expect(field).toBeHidden();
    expect(new URL(page.url()).pathname).toBe("/history");
    await page.getByRole("button", { name: "Search History" }).click();
    await expect(
      page.getByRole("searchbox", { name: "Search History" }),
    ).toHaveValue("");

    await page.goBack();
    await expect(
      page.getByRole("searchbox", { name: "Search History" }),
    ).toBeHidden();
    await page.goBack();

    expect(page.url()).toBe("about:blank");
  });
});

test.describe("History on an Android tablet", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's History rows");
  });

  test("keeps an entry's menu 8px under its more button", async ({ page }) => {
    await openHistory(page, TABLET);
    const more = page.getByRole("button", { name: FIRST_MORE });
    const moreBox = await boxOf(more);
    await more.click();
    const menu = page.getByRole("menu");

    await expect
      .poll(async () => (await boxOf(menu)).y)
      .toBe(moreBox.y + moreBox.height + TABLET_MENU_GAP);
  });

  test("draws one continuous track and no bar under a finished book", async ({
    page,
  }) => {
    await openHistory(page, TABLET);
    const rows = page.getByRole("main").getByRole("listitem");
    const track = rows.first().locator("[role='progressbar']");

    const finished = rows.filter({ hasText: seriesTitle(FINISHED_BOOK) });

    await expect(track.locator("> div")).toHaveCount(1);
    await expect(finished).toBeVisible();
    await expect(finished.locator("[role='progressbar']")).toHaveCount(0);
  });

  test("spans the progress track across the text column", async ({ page }) => {
    await expectTrackAcrossTheColumn(page, TABLET);
  });

  test("sets each row's words 16px after its cover, the line straight under the name and the track 8px under the line, as on the phone", async ({
    page,
  }) => {
    await expectRowSpacing(page, TABLET);
  });

  test("draws the progress track 4px thick, ending 24px before its more button", async ({
    page,
  }) => {
    await openHistory(page, TABLET);
    const row = page.getByRole("main").getByRole("listitem").first();
    const track = await boxOf(row.locator("[role='progressbar']"));
    const more = await boxOf(row.getByRole("button", { name: FIRST_MORE }));

    expect(track.height).toBe(TRACK_THICKNESS);
    expect(more.x - (track.x + track.width)).toBe(TRACK_TO_MORE);
  });
});

for (const tablet of TABLETS) {
  test.describe(
    `History on an Android tablet ${String(tablet.width)}px wide`,
    { tag: "@native" },
    () => {
      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's History");
      });

      test("keeps the title, Search History and Clear History in one bar", async ({
        page,
      }) => {
        await openHistory(page, tablet);
        const main = page.getByRole("main");
        const title = await boxOf(main.getByRole("heading", { level: 1 }));
        const search = main.getByRole("button", { name: "Search History" });
        const clear = main.getByRole("button", { name: "Clear History" });

        await expect(main.getByRole("searchbox")).toHaveCount(0);
        const middles = [title, await boxOf(search), await boxOf(clear)].map(
          ({ y, height }) => Math.round(y + height / 2),
        );
        expect(new Set(middles).size).toBe(1);
        for (const button of [search, clear]) {
          const { width, height } = await boxOf(button);
          expect([width, height]).toEqual([MORE_BUTTON, MORE_BUTTON]);
        }
      });

      test("sets the bar's last button 4px past the rows' more buttons, as on the phone", async ({
        page,
      }) => {
        await openHistory(page, tablet);
        const clear = await boxOf(
          page.getByRole("button", { name: "Clear History" }),
        );
        const more = await boxOf(
          page.getByRole("button", { name: FIRST_MORE }),
        );

        expect(clear.x - more.x).toBe(BAR_BUTTON_PAST_MORE);
      });

      test("opens the search in place of the title and closes it on back", async ({
        page,
      }) => {
        await openHistory(page, tablet);
        await page.getByRole("button", { name: "Search History" }).tap();
        const field = page.getByRole("searchbox", { name: "Search History" });

        await expect(field).toBeFocused();
        await field.fill(seriesTitle(FIRST_BOOK));
        await page.goBack();

        await expect(field).toHaveCount(0);
        await expect(page).toHaveURL(/\/history$/u);
        await expect(
          page.getByRole("heading", { level: 1, name: "History" }),
        ).toBeVisible();
      });

      test("opens the search with Ctrl F from a keyboard", async ({ page }) => {
        await openHistory(page, tablet);
        await page.keyboard.press("Control+f");

        await expect(
          page.getByRole("searchbox", { name: "Search History" }),
        ).toBeFocused();
      });

      test("draws no rule between a day's books", async ({ page }) => {
        await openHistory(page, tablet);
        const rows = page.getByRole("main").locator("section > ul > li");

        await expect(rows).toHaveCount(BOOKS.length);
        for (const row of await rows.all()) {
          await expect(row).toHaveCSS("border-top-width", "0px");
          await expect(row).toHaveCSS("border-bottom-width", "0px");
        }
      });
    },
  );
}

test.describe("History loading on an Android phone", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => new Promise(() => undefined),
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's History rows");
  });

  test("draws its skeleton rows where the loaded rows will sit", async ({
    page,
  }) => {
    await openHistory(page);
    const bar = await boxOf(
      page.locator("header").filter({
        has: page.getByRole("heading", { level: 1, name: "History" }),
      }),
    );
    const loading = page.getByRole("status", { name: "Loading History" });
    const status = await boxOf(loading);
    const cover = await boxOf(
      loading.locator('[data-slot="skeleton"]').first(),
    );

    expect(status.y).toBe(bar.y + bar.height);
    expect(cover.x).toBe(HEADING_START);
    expect(cover.height).toBeCloseTo(COVER_HEIGHT, 0);
  });

  test("starts the first skeleton cover 16px under the top bar, past the list's 8px and the row's 8px", async ({
    page,
  }) => {
    await openHistory(page);
    const loading = page.getByRole("status", { name: "Loading History" });
    const status = await boxOf(loading);
    const cover = await boxOf(
      loading.locator('[data-slot="skeleton"]').first(),
    );

    expect(cover.y - status.y).toBe(SKELETON_COVER_TOP);
  });

  test("draws each skeleton row's lines 14 then 12 tall, 8px apart, 70% then 45% of the words' room up to 24px from the end", async ({
    page,
  }) => {
    await openHistory(page);
    const skeletons = page
      .getByRole("status", { name: "Loading History" })
      .locator('[data-slot="skeleton"]');
    const first = await boxOf(skeletons.nth(1));
    const second = await boxOf(skeletons.nth(2));
    const room = viewportOf(page).width - SKELETON_END - first.x;

    expect([first.height, second.height]).toEqual([14, 12]);
    expect(second.y - (first.y + first.height)).toBeCloseTo(8, 0);
    expect(first.width).toBeCloseTo(room * 0.7, 0);
    expect(second.width).toBeCloseTo(room * 0.45, 0);
  });
});

test.describe(
  "History arriving on an Android phone",
  { tag: "@native" },
  () => {
    const reads: HeldReads = { isHolding: true, waiting: [] };

    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        readingHistory: async () => {
          await answerOnceReleased(reads);
          return { entries: [...BOOKS], next: null };
        },
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's History rows");
      reads.isHolding = true;
    });

    test.afterEach(() => {
      releaseEvery(reads);
    });

    for (const screen of [PHONE, ...TABLETS]) {
      test(`starts the skeleton's cover and words where the loaded row's start on a ${String(screen.width)}px screen`, async ({
        page,
      }) => {
        await openHistory(page, screen);
        const skeletons = page
          .getByRole("status", { name: "Loading History" })
          .locator('[data-slot="skeleton"]');
        const [skeletonCover, skeletonWords] = [
          await boxOf(skeletons.nth(0)),
          await boxOf(skeletons.nth(1)),
        ];

        releaseEvery(reads);
        const row = page.getByRole("main").getByRole("listitem").first();
        const name = await boxOf(
          row.getByText(seriesTitle(FIRST_BOOK), { exact: true }),
        );
        const cover = await boxOf(row.locator('[data-slot="list-cover"]'));

        expect(skeletonWords.x).toBeCloseTo(name.x, 0);
        expect(skeletonCover.x).toBeCloseTo(cover.x, 0);
        expect(skeletonCover.width).toBeCloseTo(cover.width, 0);
      });
    }
  },
);

test.describe("Empty History on an Android phone", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      readingHistory: () => ({ entries: [], next: null }),
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's empty History");
  });

  test("makes Go to the library the filled button", async ({ page }) => {
    await openHistory(page);
    const action = page.getByRole("link", { name: "Go to the library" });

    const colours = await action.evaluate((link) => {
      const style = getComputedStyle(link);
      return [style.backgroundColor, style.color];
    });

    expect(colours).toEqual([
      await tokenColour(page, "--native-color-button-primary"),
      await tokenColour(page, "--native-color-on-button-primary"),
    ]);
  });

  test("centres the empty note between the top bar and the navigation bar, Go to the library's icon 20px", async ({
    page,
  }) => {
    await openHistory(page);
    const bar = await boxOf(
      page.locator("header").filter({
        has: page.getByRole("heading", { level: 1, name: "History" }),
      }),
    );
    const navigation = await boxOf(
      page.getByRole("navigation", { name: "Main" }),
    );
    const note = page.getByRole("main").locator("section");
    const glyph = await boxOf(note.locator("svg, [data-icon]").first());
    const action = page.getByRole("link", { name: "Go to the library" });
    const button = await boxOf(action);
    const icon = await boxOf(action.locator("svg, [data-icon]").first());

    const room = (bar.y + bar.height + navigation.y) / 2;
    const block = (glyph.y + button.y + button.height) / 2;
    expect(Math.abs(block - room)).toBeLessThanOrEqual(1);
    expect([icon.width, icon.height]).toEqual([
      ACTION_ICON_SIZE,
      ACTION_ICON_SIZE,
    ]);
  });
});

test.describe(
  "searching History on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        readingHistory: (_after, of) => ({
          entries: of.kind === "books" && of.matching !== "" ? [] : [...BOOKS],
          next: null,
        }),
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's empty History");
    });

    test("insets the no-match note 24px from each edge, its heading on 28px lines 16px above the words", async ({
      page,
    }) => {
      await openHistory(page);
      await page.getByRole("button", { name: "Search History" }).click();
      await page
        .getByRole("searchbox", { name: "Search History" })
        .fill("harbor");
      const title = page.getByRole("heading", {
        name: "Nothing in History matches “harbor”",
      });
      await expect(title).toBeVisible();
      const insets = await page
        .locator('[data-slot="empty"]')
        .evaluate((note) => {
          const box = note.getBoundingClientRect();
          const style = getComputedStyle(note);
          return [
            box.left + Number.parseFloat(style.paddingLeft),
            window.innerWidth -
              (box.right - Number.parseFloat(style.paddingRight)),
          ];
        });
      const titleBox = await boxOf(title);
      const words = await boxOf(
        page.getByText("History searches series and book titles."),
      );

      expect(insets).toEqual([EMPTY_INSET, EMPTY_INSET]);
      await expect(title).toHaveCSS("line-height", "28px");
      expect(words.y - (titleBox.y + titleBox.height)).toBe(EMPTY_TITLE_GAP);
    });

    test("ends the clear button 4px from the screen's edge", async ({
      page,
    }) => {
      await openHistory(page);
      await page.getByRole("button", { name: "Search History" }).click();
      await page
        .getByRole("searchbox", { name: "Search History" })
        .fill("harbor");
      const clear = await boxOf(page.getByRole("button", { name: "Clear" }));

      expect(PHONE.width - (clear.x + clear.width)).toBe(CLEAR_END_INSET);
    });

    test("centres the no-match note between the bar and the navigation bar", async ({
      page,
    }) => {
      await openHistory(page);
      await page.getByRole("button", { name: "Search History" }).click();
      await page
        .getByRole("searchbox", { name: "Search History" })
        .fill("harbor");
      const bar = await boxOf(
        page
          .getByRole("searchbox", { name: "Search History" })
          .locator("xpath=ancestor::div[2]"),
      );
      const navigation = await boxOf(
        page.getByRole("navigation", { name: "Main" }),
      );
      const icon = await boxOf(
        page.locator('[data-slot="empty"] [data-slot="empty-media"]'),
      );
      const words = await boxOf(
        page.getByText("History searches series and book titles."),
      );
      const noteCentre = (icon.y + words.y + words.height) / 2;
      const gapCentre = (bar.y + bar.height + navigation.y) / 2;

      expect(Math.abs(noteCentre - gapCentre)).toBeLessThanOrEqual(1);
    });
  },
);

test.describe(
  "History with Undo turned off on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        readingHistory: () => ({ entries: [...BOOKS], next: null }),
      },
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's History notice");
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.undo",
          JSON.stringify({
            isOffered: false,
            windowSeconds: 10,
            holdsWhileHoveredOrFocused: true,
          }),
        );
      });
    });

    test("says where Undo is turned off when an entry is removed", async ({
      page,
    }) => {
      await openHistory(page);
      await page.getByRole("button", { name: FIRST_MORE }).click();
      await page.getByRole("menuitem", { name: "Remove from History" }).click();

      await expect(page.getByText("Removed from History")).toBeVisible();
      await expect(
        page.getByText("Undo is off in Settings › Advanced."),
      ).toBeVisible();
    });

    test("puts where Undo is turned off on its own line under Removed from History", async ({
      page,
    }) => {
      await openHistory(page);
      await page.getByRole("button", { name: FIRST_MORE }).click();
      await page.getByRole("menuitem", { name: "Remove from History" }).click();
      const title = page.getByText("Removed from History", { exact: true });
      const body = page.getByText("Undo is off in Settings › Advanced.", {
        exact: true,
      });
      await expect(body).toBeVisible();

      await expect
        .poll(async () => {
          const [titleBox, bodyBox] = await Promise.all([
            boxOf(title),
            boxOf(body),
          ]);
          return [
            Math.round(bodyBox.y - (titleBox.y + titleBox.height)),
            Math.round(bodyBox.x - titleBox.x),
          ];
        })
        .toEqual([0, 0]);
    });
  },
);

test.describe(
  "History's More buttons on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        readingHistory: () => ({
          entries: [
            entry(FIRST_BOOK, "2026-10-08T21:40:00.000Z", {
              state: "page",
              page: FIRST_BOOK_PAGE,
              pageCount: FIRST_BOOK_PAGES,
            }),
            {
              ...entry(SECOND_BOOK, "2026-10-08T18:00:00.000Z", {
                state: "page",
                page: 3,
                pageCount: 24,
              }),
              bookTitle: "Volume 4",
            },
          ],
          next: null,
        }),
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's History rows");
    });

    test("names each More by its series and book, so two books of one title in two series sound different", async ({
      page,
    }) => {
      await openHistory(page);
      const mores = page.getByRole("button", { name: /^More for / });
      await expect(mores).toHaveCount(2);
      const names = await mores.evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("aria-label")),
      );

      expect(names).toEqual([
        `More for ${seriesTitle(FIRST_BOOK)}, Volume 4`,
        `More for ${seriesTitle(SECOND_BOOK)}, Volume 4`,
      ]);
    });
  },
);

for (const { device, screen, narrowest } of [
  { device: "phone", screen: PHONE, narrowest: NARROW_PHONE },
  { device: "portrait tablet", screen: TABLETS[0], narrowest: TABLETS[0] },
  { device: "landscape tablet", screen: TABLETS[1], narrowest: TABLETS[1] },
] as const) {
  test.describe(
    `a day's books of one series on an Android ${device}`,
    { tag: "@native" },
    () => {
      const read = (
        book: number,
        time: string,
        readTo: WireEntry["readTo"],
      ) => ({
        ...entry(book, `2026-10-08T${time}:00.000Z`, readTo),
        series: seriesId(FIRST_BOOK),
        seriesNumber: FIRST_BOOK,
        seriesTitle: seriesTitle(FIRST_BOOK),
      });
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          readingHistory: () => ({
            entries: [
              read(FIRST_BOOK, "21:40", {
                state: "page",
                page: FIRST_BOOK_PAGE,
                pageCount: FIRST_BOOK_PAGES,
              }),
              read(THIRD_BOOK, "20:15", { state: "end" }),
              read(SECOND_BOOK, "18:30", { state: "end" }),
            ],
            next: null,
          }),
        },
      });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's History rows");
      });

      const others = (page: Page): Locator => groupToggle(page, FIRST_BOOK, 3);
      const book = (page: Page, number: number): Locator =>
        page.locator(`[data-history-book="${bookId(number)}"]`);
      const rowOf = (link: Locator): Locator => link.locator("..");
      const openCard = async (page: Page): Promise<void> => {
        await others(page).tap();
        await settle(page.locator("li").filter({ has: others(page) }));
      };

      test("shows where the latest book was left and opens it from the row", async ({
        page,
      }) => {
        await openHistory(page, screen);
        const latest = page.getByRole("link", {
          name: /^Continue Sample Series 04, Volume 4 · page 14 of 192/u,
        });

        await expect(latest).toContainText("Volume 4 · page 14 of 192");
        await expect(
          latest.getByRole("progressbar", { includeHidden: true }),
        ).toHaveAttribute("aria-valuenow", String(FIRST_BOOK_PAGE));
        await expect(others(page)).toHaveAttribute("aria-expanded", "false");
        await expect(book(page, THIRD_BOOK)).toHaveCount(0);
        await latest.tap();

        await expect(page).toHaveURL(
          new RegExp(`/read/${bookId(FIRST_BOOK)}$`),
        );
      });

      test("opens every book of the day in a card, each with its time and where it was left", async ({
        page,
      }) => {
        await openHistory(page, screen);
        await others(page).tap();
        await expect(others(page)).toHaveAttribute("aria-expanded", "true");
        const card = page.locator("li").filter({ has: others(page) });
        await settle(card);

        await expect(book(page, FIRST_BOOK)).toHaveText(
          /^\s*Volume 4\s*9:40\sPM\s*14 \/ 192$/u,
        );
        await expect(book(page, THIRD_BOOK)).toHaveText(
          /^\s*Volume 3\s*8:15\sPM\s*Finished$/u,
        );
        await expect(book(page, SECOND_BOOK)).toHaveText(
          /^\s*Volume 1\s*6:30\sPM\s*Finished$/u,
        );
        await expect(card).toHaveCSS(
          "background-color",
          await tokenColour(page, "--native-color-card"),
        );
        await expect(card).toHaveCSS("border-top-left-radius", CARD_RADIUS);
        expect(await accessibilityViolations(page)).toEqual([]);
        await book(page, THIRD_BOOK).tap();

        await expect(page).toHaveURL(
          new RegExp(`/read/${bookId(THIRD_BOOK)}$`),
        );
      });

      test("keeps the cover, the words and the button where a single book has them when the card opens", async ({
        page,
      }) => {
        await openHistory(page, screen);
        const latest = page.locator("[data-history-latest]");
        const before = [await boxOf(latest), await boxOf(others(page))];
        if (device === "phone") {
          const [{ x: start }, { x, width }] = [
            await boxOf(latest),
            await boxOf(others(page)),
          ];
          expect(start).toBeCloseTo(HEADING_START, 0);
          expect(x + width).toBeCloseTo(PHONE.width - MORE_END_INSET, 0);
        }

        await others(page).tap();
        await settle(page.locator("li").filter({ has: others(page) }));

        expect([await boxOf(latest), await boxOf(others(page))]).toEqual(
          before,
        );
      });

      if (device === "phone") {
        test("keeps the phone's rows when it is held sideways", async ({
          page,
        }) => {
          const heights: number[] = [];
          for (const held of [PHONE, PHONE_ON_ITS_SIDE]) {
            await openHistory(page, held);
            await openCard(page);
            heights.push((await boxOf(rowOf(book(page, THIRD_BOOK)))).height);
          }

          expect(heights[1]).toBe(heights[0]);
          expect(heights[0]).toBeLessThan(BOOK_ROW_ON_TABLET);
        });
      } else {
        test("gives each book a 72px row, its icon under the cover, its words under the series and its button under the series' own", async ({
          page,
        }) => {
          await openHistory(page, screen);
          await openCard(page);
          const latest = page.locator("[data-history-latest]");
          const cover = await boxOf(latest.locator('[data-slot="list-cover"]'));
          const series = await boxOf(
            latest.getByText(seriesTitle(FIRST_BOOK), { exact: true }),
          );
          const toggle = await boxOf(others(page));
          const card = await boxOf(
            page.locator("li").filter({ has: others(page) }),
          );

          for (const [number, title] of [
            [FIRST_BOOK, "Volume 4"],
            [THIRD_BOOK, "Volume 3"],
            [SECOND_BOOK, "Volume 1"],
          ] as const) {
            const row = rowOf(book(page, number));
            const line = await boxOf(row);
            const icon = await boxOf(book(page, number).locator("[data-icon]"));
            const name = book(page, number).getByText(title, { exact: true });
            const more = await boxOf(
              row.getByRole("button", { name: /^More/u }),
            );

            expect([line.x, line.width, line.height]).toEqual([
              card.x,
              card.width,
              BOOK_ROW_ON_TABLET,
            ]);
            expect([icon.width, icon.height]).toEqual([
              BOOK_ICON_ON_TABLET,
              BOOK_ICON_ON_TABLET,
            ]);
            expect(icon.x + icon.width / 2).toBeCloseTo(
              cover.x + cover.width / 2,
              0,
            );
            expect((await boxOf(name)).x).toBeCloseTo(series.x, 0);
            await expect(name).toHaveCSS("font-size", "16px");
            await expect(name).toHaveCSS("line-height", "24px");
            expect(more.x).toBe(toggle.x);
          }
        });

        for (const edge of ["top", "bottom"] as const) {
          test(`opens a book from the ${edge} of its row`, async ({ page }) => {
            await openHistory(page, screen);
            await openCard(page);
            const row = await boxOf(rowOf(book(page, THIRD_BOOK)));

            await page.touchscreen.tap(
              row.x + row.width / 2,
              edge === "top"
                ? row.y + INSIDE_ROW_EDGE
                : row.y + row.height - INSIDE_ROW_EDGE,
            );

            await expect(page).toHaveURL(
              new RegExp(`/read/${bookId(THIRD_BOOK)}$`),
            );
          });
        }
      }

      test.describe("with a long book title", () => {
        test.use({
          backend: {
            ...DEFAULT_BACKEND,
            readingHistory: () => ({
              entries: [
                {
                  ...read(FIRST_BOOK, "21:40", {
                    state: "page",
                    page: FIRST_BOOK_PAGE,
                    pageCount: FIRST_BOOK_PAGES,
                  }),
                  bookTitle: LONG_BOOK_TITLE,
                },
                read(THIRD_BOOK, "20:15", { state: "end" }),
              ],
              next: null,
            }),
          },
        });

        for (const scale of [1, LARGEST_TEXT_SCALE]) {
          test(`keeps the title clear of the page reached and inside its row at ${String(scale)} times the text`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await openHistory(page, narrowest);
            await groupToggle(page, FIRST_BOOK, 2).tap();
            const link = book(page, FIRST_BOOK);
            const row = rowOf(link);
            await settle(row.locator("xpath=ancestor::li[1]"));
            const title = await boxOf(
              link.getByText(LONG_BOOK_TITLE, { exact: true }),
            );
            const reached = await boxOf(
              link.getByText("14 / 192", { exact: true }),
            );
            const line = await boxOf(row);

            expect(title.y).toBeGreaterThanOrEqual(line.y);
            expect(reached.y + reached.height).toBeLessThanOrEqual(
              line.y + line.height,
            );
            expect(
              title.x + title.width <= reached.x ||
                title.y + title.height <= reached.y,
            ).toBe(true);
            expect(await sidewaysOverflow(page)).toEqual([]);
          });
        }
      });

      test("fits the card at the largest text", async ({ page }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openHistory(page, narrowest);
        await others(page).tap();
        await settle(page.locator("li").filter({ has: others(page) }));

        expect(await sidewaysOverflow(page)).toEqual([]);
        expect(await textClippedUnmarked(page)).toEqual([]);
      });
    },
  );
}
