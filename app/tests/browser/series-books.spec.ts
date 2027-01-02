import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import { brokenWords } from "./broken-words.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
  tokenColour,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { settleBarTitle } from "./series-bar.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { fitPhoneToShowRow, titleLinesBesideShow } from "./show-row-fit.ts";
import { tapWhereDrawn, tapWithVerticalExcursion } from "./touch-finger.ts";

const TABLET = { width: 820, height: 1180 };
const NARROWEST_WINDOW = { width: 200, height: 568 };
const TWO_LINE_ROW = 72;
const BOOK_PAGES = 192;
const CHAPTER_TITLE = "Chapter 148.5";
const VOLUME_TITLE = "Volume 2";
const LONG_BOOK_TITLE =
  "The Lighthouse Keeper's Apprentice Spends Every Winter Writing Letters";

type PhonePlatform = Extract<Platform, "ios" | "android">;

const ANDROID_SHEET_ROW = 56;
const ANDROID_SEARCH_BAR = 56;
const PAGE_SIDE = 16;
const WRAPPED_GAP = 4;
const SHORT_SWIPE = 0.25;
const PAST_ROW_SLOP_PX = 11;
const COLOR_SCHEMES = ["light", "dark"] as const;

let shelf = new FakeShelf([]);

test.beforeEach(() => {
  shelf = new FakeShelf(
    [
      { state: "read" },
      { state: "started", page: 14 },
      { state: "notStarted" },
      { state: "notStarted" },
    ],
    {},
    BOOK_PAGES,
  );
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooks: (books, mark) => shelf.backend().markBooks(books, mark),
  },
});

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await revealRows(page);
}

async function revealRows(page: Page): Promise<void> {
  await page.locator(".virtual-rows").scrollIntoViewIfNeeded();
  await expect(page.locator(".virtual-rows li").first()).toBeVisible();
}

function bookList(page: Page): Locator {
  return page.getByRole("list", { name: "Books" });
}

function bookRows(page: Page): Locator {
  return bookList(page).getByRole("listitem");
}

function bookMore(page: Page, index: number): Locator {
  return page.getByRole("button", { name: `More for ${shelf.titleOf(index)}` });
}

function showChoices(page: Page): Locator {
  return page.getByRole("radiogroup", { name: "Show" });
}

function findBook(page: Page): Locator {
  return page.getByRole("button", { name: "Find a book" });
}

function searchField(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Find a book" });
}

function swipeAction(page: Page, index: number): Locator {
  return bookRows(page)
    .nth(index)
    .getByRole("button", { name: /^Mark (un)?read$/u });
}

async function swipeFrom(target: Locator, across: number): Promise<void> {
  const box = await boxOf(target);
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = (moved: number) => ({
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: start.x + moved,
    clientY: start.y,
  });
  await target.dispatchEvent("pointerdown", at(0));
  for (const moved of [across / 4, across / 2, across]) {
    await target.dispatchEvent("pointermove", at(moved));
  }
  await target.dispatchEvent("pointerup", at(across));
}

async function swipeLeftMarksRead(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem("omnileaf.swipeTowardStart", "markRead");
  });
}

const LONG_SERIES = 40;
const SCROLL_STEPS = 6;
const SCROLL_STEP_PX = 400;
const ROW_SLACK_PX = 1;

function longMixedShelf(): FakeShelf {
  const readings = Array.from({ length: LONG_SERIES }, (_, index) => {
    switch (index % 3) {
      case 0:
        return { state: "read" } as const;
      case 1:
        return { state: "started", page: 14 } as const;
      default:
        return { state: "notStarted" } as const;
    }
  });
  const long = new FakeShelf(readings, {}, BOOK_PAGES);
  for (let index = 4; index < LONG_SERIES; index += 5) {
    long.retitle(index, LONG_BOOK_TITLE);
    long.bookmark(index);
  }
  return long;
}

async function expectEvenRowsWhileScrolling(page: Page): Promise<void> {
  for (let step = 0; step < SCROLL_STEPS; step += 1) {
    await expect.poll(() => unevenRows(page), { timeout: 5_000 }).toEqual([]);
    await page.getByRole("main").evaluate((main, by) => {
      main.scrollBy({ top: by });
    }, SCROLL_STEP_PX);
  }
}

async function unevenRows(page: Page): Promise<string[]> {
  return page.locator("[data-book-plate] li").evaluateAll((rows, slack) => {
    const boxes = rows.map((row) => ({
      at: Number(row.getAttribute("aria-posinset")),
      box: row.getBoundingClientRect(),
      hasProgress: row.querySelector('[role="progressbar"]') !== null,
    }));
    if (boxes.length === 0) {
      return ["no rows drawn"];
    }
    const heightOf = new Map<boolean, number>();
    return boxes
      .filter(({ at, box, hasProgress }, index) => {
        const height = heightOf.get(hasProgress) ?? box.height;
        heightOf.set(hasProgress, height);
        const above = boxes[index - 1];
        const isAfterAbove =
          above === undefined ||
          (above.at === at - 1 &&
            Math.abs(box.top - above.box.bottom) <= slack);
        return Math.abs(box.height - height) > slack || !isAfterAbove;
      })
      .map(({ at, box }) => `${String(at)}: ${String(box.height)}`);
  }, ROW_SLACK_PX);
}

async function linesOf(text: Locator): Promise<number> {
  return text.evaluate((element) => {
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
    return Math.round(element.getBoundingClientRect().height / lineHeight);
  });
}

async function isCut(text: Locator): Promise<boolean> {
  return text.evaluate(
    (element) =>
      element.scrollWidth > element.clientWidth ||
      element.scrollHeight > element.clientHeight,
  );
}

function isOnPhone(platform: Platform | undefined): platform is PhonePlatform {
  return platform === "ios" || platform === "android";
}

test.describe("Find a book on an Android tablet", { tag: "@native" }, () => {
  test.skip(({ platform }) => platform !== "android", "Android Back");

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(TABLET);
    await page.goto("/");
    await openSeries(page);
    await expect(showChoices(page)).toBeVisible();
    await expect(searchField(page)).toBeHidden();
    await findBook(page).click();
    await expect(searchField(page)).toBeFocused();
  });

  for (const search of ["empty", "filtered"] as const) {
    test(`closes ${search} search before leaving the series`, async ({
      page,
    }) => {
      if (search === "filtered") {
        await searchField(page).fill("zzz");
        await expect(bookRows(page)).toHaveCount(0);
      }

      await page.goBack();

      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
      await expect(searchField(page)).toBeHidden();
      await expect(findBook(page)).toBeFocused();
      await expect(bookRows(page)).toHaveCount(4);

      await page.goBack();

      await expect(page).toHaveURL(/\/$/);
    });
  }

  test("closes a book's sheet before closing search", async ({ page }) => {
    const title = shelf.titleOf(1);
    await searchField(page).fill(title);
    await expect(bookRows(page)).toHaveCount(1);
    await bookMore(page, 1).click();
    const sheet = page.getByRole("dialog", { name: title });
    await expect(sheet).toBeVisible();

    await page.goBack();

    await expect(sheet).toBeHidden();
    await expect(searchField(page)).toHaveValue(title);
    await expect(bookRows(page)).toHaveCount(1);

    await page.goBack();

    await expect(searchField(page)).toBeHidden();
    await expect(findBook(page)).toBeFocused();
    await expect(bookRows(page)).toHaveCount(4);
  });

  test("returns from the reader without an extra search entry", async ({
    page,
  }) => {
    await searchField(page).fill(shelf.titleOf(2));
    await expect(bookRows(page)).toHaveCount(1);

    await bookRows(page).getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/read/${shelf.idOf(2)}$`));
    await page.goBack();

    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    await expect(searchField(page)).toBeHidden();
    await expect(bookRows(page)).toHaveCount(4);

    await page.goBack();

    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("the series' books on a phone", { tag: "@native" }, () => {
  test("sets the books in an inset plate on an iPhone and edge to edge on Android", async ({
    page,
    platform,
  }) => {
    if (!isOnPhone(platform)) {
      test.skip();
      return;
    }

    await openSeries(page);
    const plate = page.locator("[data-book-plate]");
    const box = await boxOf(plate);
    const row = await boxOf(bookRows(page).nth(1));
    const pageWidth = page.viewportSize()?.width ?? 0;

    expect(row.height).toBeGreaterThanOrEqual(TWO_LINE_ROW);
    if (platform === "ios") {
      expect(box.x).toBeGreaterThan(0);
      await expect(plate).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-group"),
      );
      expect(
        parseFloat(
          await plate.evaluate(
            (element) => getComputedStyle(element).borderTopLeftRadius,
          ),
        ),
      ).toBeGreaterThan(0);
    } else {
      expect(box.x).toBe(0);
      expect(box.width).toBe(pageWidth);
    }
  });

  for (const look of [
    { name: "the default text", scale: undefined },
    { name: "the largest text in a long language", scale: LARGEST_TEXT_SCALE },
  ]) {
    test(`keeps rows of a kind one height and in step as a long series scrolls, at ${look.name}`, async ({
      page,
      platform,
    }) => {
      if (!isOnPhone(platform)) {
        test.skip();
        return;
      }
      shelf = longMixedShelf();
      if (look.scale !== undefined) {
        await page.addInitScript(() => {
          window.localStorage.setItem("omnileaf.language", "en-XA");
        });
        await setTextScale(page, look.scale);
      }
      await page.goto(`/series/${SERIES_ID}`);
      await revealRows(page);

      await expectEvenRowsWhileScrolling(page);
      await page
        .locator("[data-book-plate] li")
        .nth(1)
        .getByRole("button")
        .click();
      await page
        .locator(
          '[role="menuitem"]:has(.lucide-list-checks, [data-icon="list-checks"]), [role="dialog"] button:has(.lucide-list-checks, [data-icon="list-checks"])',
        )
        .click();
      await expectEvenRowsWhileScrolling(page);
    });
  }

  for (const look of [
    {
      name: "one line at the default text",
      scale: undefined,
      viewport: undefined,
      lines: { android: 1, ios: 1 },
      fitsShowRow: true,
    },
    {
      name: "two lines at the largest text",
      scale: LARGEST_TEXT_SCALE,
      viewport: undefined,
      lines: { android: 2, ios: 2 },
      fitsShowRow: false,
    },
    {
      name: "the phone's lines on an Android tablet at the largest text, and one on an iPad",
      scale: LARGEST_TEXT_SCALE,
      viewport: TABLET,
      lines: { android: titleLinesBesideShow, ios: 1 },
      fitsShowRow: false,
    },
  ]) {
    test(`gives every book's title ${look.name}`, async ({
      page,
      platform,
    }) => {
      if (!isOnPhone(platform)) {
        test.skip();
        return;
      }
      shelf.retitle(1, LONG_BOOK_TITLE);
      if (look.viewport !== undefined) {
        await page.setViewportSize(look.viewport);
      }
      if (look.scale !== undefined) {
        await setTextScale(page, look.scale);
      }

      await openSeries(page);
      if (look.fitsShowRow && platform === "android") {
        await fitPhoneToShowRow(page);
      }
      const long = bookRows(page).nth(1).getByText(LONG_BOOK_TITLE);
      const short = bookRows(page).nth(2).getByText(shelf.titleOf(2));

      const given = look.lines[platform];
      await expect(async () => {
        const lines = typeof given === "number" ? given : await given(page);
        expect(await linesOf(long)).toBe(lines);
        expect(await linesOf(short)).toBe(lines);
      }).toPass({ timeout: 5000 });
      expect(await isCut(long)).toBe(true);
      expect(await brokenWords(long)).toEqual([]);
    });
  }

  test("rings a book's row inside the plate when focused from the keyboard", async ({
    page,
    platform,
  }) => {
    if (!isOnPhone(platform)) {
      test.skip();
      return;
    }
    await openSeries(page);
    const link = bookRows(page).nth(1).getByRole("link");

    await page.keyboard.press("Tab");
    await link.focus();

    await expect(link).toBeFocused();
    await expect(link).toHaveCSS("outline-style", "solid");
    expect(
      parseFloat(
        await link.evaluate(
          (element) => getComputedStyle(element).outlineOffset,
        ),
      ),
    ).toBeLessThan(0);
  });

  test("offers the Show choices on the phone's segmented control, with Find and Sort as icons", async ({
    page,
    platform,
  }) => {
    if (!isOnPhone(platform)) {
      test.skip();
      return;
    }

    await openSeries(page);
    await showChoices(page).getByRole("radio", { name: "Unread" }).click();
    const find = await boxOf(page.getByRole("button", { name: "Find a book" }));
    const sort = await boxOf(page.getByRole("button", { name: /^Sort: / }));

    await expect(
      showChoices(page).getByRole("radio", { name: "Unread" }),
    ).toBeChecked();
    await expect(bookRows(page)).toHaveCount(3);
    expect(find.width).toBeCloseTo(find.height, 0);
    expect(sort.width).toBeCloseTo(sort.height, 0);
  });

  test("opens Find a book on Android as a lit button and a pill search bar in place of the Show choices", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openSeries(page);

    await findBook(page).click();
    const bar = searchField(page).locator("..");
    const { height } = await boxOf(bar);

    await expect(showChoices(page)).toHaveCount(0);
    await expect(findBook(page)).toHaveAttribute("aria-expanded", "true");
    await expect(searchField(page)).toBeFocused();
    expect(height).toBe(ANDROID_SEARCH_BAR);
    await expect(bar).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-search-view"),
    );
    expect(
      Number.parseFloat(
        await bar.evaluate((element) => getComputedStyle(element).borderRadius),
      ),
    ).toBeGreaterThanOrEqual(height / 2);
  });

  test("closes the Android search with Back, staying on the series with every book shown", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await page.goto("/");
    await openSeries(page);
    await findBook(page).click();
    await searchField(page).fill("zzz");
    await expect(bookRows(page)).toHaveCount(0);

    await page.goBack();

    await expect(showChoices(page)).toBeVisible();
    await expect(searchField(page)).toHaveCount(0);
    await revealRows(page);
    await expect(bookRows(page)).toHaveCount(4);
    expect(new URL(page.url()).pathname).toBe(`/series/${SERIES_ID}`);
  });

  test("leaves no extra Back step behind a book opened from the Android search", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await page.goto("/");
    await openSeries(page);
    await findBook(page).click();
    await searchField(page).fill(shelf.titleOf(2));

    await bookRows(page).getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`/read/${shelf.idOf(2)}$`));
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
    await page.goBack();

    await expect(page).toHaveURL(/\/$/);
  });

  test("folds the Show choices into a pop-up on an iPhone at the largest text", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openSeries(page);
    const popUp = page.getByRole("button", { name: "Show: All" });

    await popUp.click();
    await page.getByRole("menuitemradio", { name: "Unread" }).click();

    await expect(showChoices(page)).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Show: Unread" }),
    ).toBeVisible();
    await expect(bookRows(page)).toHaveCount(3);
  });

  test("wraps the Show choices on Android at the largest text into two columns, the last across both", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await setTextScale(page, LARGEST_TEXT_SCALE);

    await openSeries(page);
    const segment = (name: string) =>
      boxOf(showChoices(page).getByRole("radio", { name }));
    const [all, unread, bookmarked] = await Promise.all([
      segment("All"),
      segment("Unread"),
      segment("Bookmarked"),
    ]);

    expect(unread.y).toBe(all.y);
    expect(bookmarked.y).toBeGreaterThan(all.y);
    expect(bookmarked.x).toBe(all.x);
    expect(bookmarked.x + bookmarked.width).toBeCloseTo(
      unread.x + unread.width,
      0,
    );
    expect(bookmarked.y - (all.y + all.height)).toBeCloseTo(WRAPPED_GAP, 0);
    await settle(showChoices(page));
    for (const name of ["All", "Unread", "Bookmarked"]) {
      const corners = await showChoices(page)
        .getByRole("radio", { name })
        .evaluate((segment) => {
          const style = getComputedStyle(segment);
          return [
            style.borderStartStartRadius,
            style.borderStartEndRadius,
            style.borderEndStartRadius,
            style.borderEndEndRadius,
          ].map((radius) => Number.parseFloat(radius));
        });
      expect(Math.min(...corners)).toBeGreaterThanOrEqual(all.height / 2);
    }
  });

  test("heads Android's books with the count, Find a book and Sort on one row, the Show choices full width below", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openSeries(page);

    const [heading, find, sort, shown, list] = await Promise.all([
      boxOf(page.getByRole("heading", { level: 2, name: /books$/ })),
      boxOf(findBook(page)),
      boxOf(page.getByRole("button", { name: /^Sort: / })),
      boxOf(showChoices(page)),
      boxOf(bookList(page)),
    ]);

    const middleOf = (box: { y: number; height: number }) =>
      box.y + box.height / 2;
    expect(middleOf(find)).toBeCloseTo(middleOf(heading), 0);
    expect(middleOf(sort)).toBeCloseTo(middleOf(heading), 0);
    expect(find.x).toBeGreaterThan(heading.x + heading.width);
    expect(shown.y).toBeGreaterThan(heading.y + heading.height);
    expect(shown.x).toBe(PAGE_SIDE);
    expect(shown.width).toBe(list.width - 2 * PAGE_SIDE);
  });

  test("gives Android's search bar the Show choices' full-width row", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openSeries(page);
    const list = await boxOf(bookList(page));

    await findBook(page).click();
    const [bar, find] = await Promise.all([
      boxOf(searchField(page).locator("..")),
      boxOf(findBook(page)),
    ]);

    expect(bar.y).toBeGreaterThan(find.y + find.height);
    expect(bar.x).toBe(PAGE_SIDE);
    expect(bar.width).toBe(list.width - 2 * PAGE_SIDE);
  });

  test("opens a book's More on an iPhone as a menu headed by its page, then the book's own title", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openSeries(page);

    await bookMore(page, 1).click();
    const menu = page.getByRole("menu");

    await expect(menu).toHaveAccessibleName(
      `Page 14 of ${String(BOOK_PAGES)} ${shelf.titleOf(1)}`,
    );
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Continue reading",
      "Mark read",
      "Select",
    ]);
  });

  test("heads an iPhone's book menu with the series, then the whole volume, when the book's title is only a number", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    shelf.retitle(1, VOLUME_TITLE);
    await openSeries(page);

    await bookMore(page, 1).click();
    const menu = page.getByRole("menu");
    const series = menu.getByText(SERIES_TITLE, { exact: true });
    const volume = menu.getByText(`· ${VOLUME_TITLE}`, { exact: true });

    await expect(menu).toHaveAccessibleName(
      `Page 14 of ${String(BOOK_PAGES)} ${SERIES_TITLE} · ${VOLUME_TITLE}`,
    );
    await expect(series).toHaveCSS("text-overflow", "ellipsis");
    await expect(volume).toHaveCSS("white-space", "nowrap");
    expect((await boxOf(volume)).y).toBeCloseTo((await boxOf(series)).y, 0);
  });

  test("spreads an iPhone's book menu heading across the menu at the largest text, keeping the series in sight", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    shelf.retitle(1, CHAPTER_TITLE);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openSeries(page);

    await bookMore(page, 1).click();
    const menu = page.getByRole("menu");
    const heading = await boxOf(menu.locator("p"));
    const item = await boxOf(menu.getByRole("menuitem").first());
    const series = await boxOf(menu.getByText(SERIES_TITLE, { exact: true }));

    expect(heading.width).toBeCloseTo(item.width, 0);
    expect(series.width).toBeGreaterThan(0);
  });

  test("opens a book's More on Android as a sheet of rows", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openSeries(page);

    await bookMore(page, 1).click();
    const sheet = page.getByRole("dialog", { name: shelf.titleOf(1) });
    const markRead = await boxOf(
      sheet.getByRole("button", { name: "Mark read" }),
    );

    await expect(sheet.getByRole("link")).toHaveText("Continue reading");
    expect(markRead.height).toBeCloseTo(ANDROID_SHEET_ROW, 0);
    expect(markRead.width).toBe(page.viewportSize()?.width ?? 0);
  });

  test("starts picking books from Select in a book's More", async ({
    page,
    platform,
  }) => {
    if (!isOnPhone(platform)) {
      test.skip();
      return;
    }
    await openSeries(page);

    await bookMore(page, 2).click();
    await panelAtRest(page);
    await page
      .getByRole("menuitem", { name: "Select" })
      .or(page.getByRole("dialog").getByRole("button", { name: "Select" }))
      .click();

    await expect(
      page.getByRole("checkbox", { name: `Select ${shelf.titleOf(2)}` }),
    ).toBeChecked();
  });

  test("keeps a long title and its More inside the narrowest window at the largest text", async ({
    page,
    platform,
  }) => {
    if (!isOnPhone(platform)) {
      test.skip();
      return;
    }
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.setViewportSize(NARROWEST_WINDOW);
    await setTextScale(page, LARGEST_TEXT_SCALE);

    await page.goto(`/series/${SERIES_ID}`);
    await page.locator("[data-book-plate]").scrollIntoViewIfNeeded();
    const row = page.locator("[data-book-plate] li").nth(1);
    const more = await boxOf(row.getByRole("button"));
    const link = await boxOf(row.getByRole("link"));

    expect(link.x).toBeGreaterThanOrEqual(0);
    expect(more.x + more.width).toBeLessThanOrEqual(NARROWEST_WINDOW.width);
  });

  test("keeps the phone's books and Show choices on an Android tablet, and today's on an iPad", async ({
    page,
    platform,
  }) => {
    if (!isOnPhone(platform)) {
      test.skip();
      return;
    }
    await page.setViewportSize(TABLET);
    const isAndroid = platform === "android";

    await openSeries(page);
    await bookMore(page, 1).click();

    await expect(page.locator("[data-book-plate]")).toHaveCount(
      isAndroid ? 1 : 0,
    );
    await expect(
      page
        .getByRole(isAndroid ? "radiogroup" : "group", {
          name: "Show",
          includeHidden: true,
        })
        .getByRole("radio", { includeHidden: true }),
    ).toHaveCount(3);
    await expect(
      page.getByRole("dialog", { name: shelf.titleOf(1) }),
    ).toBeVisible();
  });

  test("keeps a book's menu shut when a swipe starts on its More on an iPhone", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await swipeLeftMarksRead(page);
    await openSeries(page);
    const row = await boxOf(bookRows(page).nth(2));

    await swipeFrom(bookMore(page, 2), -row.width * SHORT_SWIPE);

    await expect(swipeAction(page, 2)).toBeVisible();
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  for (const input of [
    { action: "tapped", activate: tapWhereDrawn },
    {
      action: "activated with Enter",
      activate: (more: Locator) => more.press("Enter"),
    },
    {
      action: "activated by an assistive click",
      activate: (more: Locator) => more.dispatchEvent("click"),
    },
  ]) {
    test(`closes an open row without its menu when its More is ${input.action} on an iPhone`, async ({
      page,
      platform,
    }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }
      await swipeLeftMarksRead(page);
      await openSeries(page);
      const link = bookRows(page).nth(2).getByRole("link");
      const more = bookMore(page, 2);
      await swipeFrom(link, -(await boxOf(link)).width * SHORT_SWIPE);
      await expect(swipeAction(page, 2)).toBeVisible();
      await settle(bookRows(page).nth(2));

      await input.activate(more);

      await expect(swipeAction(page, 2)).toHaveCount(0);
      await expect(page.getByRole("menu")).toHaveCount(0);
      await settle(bookRows(page).nth(2));
      await input.activate(more);
      await expect(page.getByRole("menu")).toBeVisible();
    });
  }

  test("keeps an iPhone book row open when a drag from More returns to its starting point", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await swipeLeftMarksRead(page);
    await openSeries(page);
    const row = await boxOf(bookRows(page).nth(2));
    const more = bookMore(page, 2);
    await swipeFrom(more, -row.width * SHORT_SWIPE);
    await expect(swipeAction(page, 2)).toBeVisible();
    const openRow = bookRows(page).nth(2);
    await settle(openRow);

    await tapWithVerticalExcursion(openRow, PAST_ROW_SLOP_PX, () =>
      tapWhereDrawn(more),
    );

    await expect(swipeAction(page, 2)).toBeVisible();
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  for (const colorScheme of COLOR_SCHEMES) {
    test(`has no accessibility violations at rest in the ${colorScheme} theme`, async ({
      page,
      platform,
    }) => {
      if (!isOnPhone(platform)) {
        test.skip();
        return;
      }
      await page.emulateMedia({ colorScheme });

      await openSeries(page);
      await settleBarTitle(page);

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test(`has no accessibility violations with a book's More open in the ${colorScheme} theme`, async ({
      page,
      platform,
    }) => {
      if (!isOnPhone(platform)) {
        test.skip();
        return;
      }
      await page.emulateMedia({ colorScheme });
      await openSeries(page);
      await settleBarTitle(page);

      await bookMore(page, 1).click();
      await expect(
        platform === "ios"
          ? page.getByRole("menu")
          : page.getByRole("dialog", { name: shelf.titleOf(1) }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test(`has no accessibility violations with the folded Show choices open on an iPhone in the ${colorScheme} theme`, async ({
      page,
      platform,
    }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }
      await page.emulateMedia({ colorScheme });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openSeries(page);
      await settleBarTitle(page);

      await page.getByRole("button", { name: "Show: All" }).click();
      await expect(
        page.getByRole("menuitemradio", { name: "Unread" }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});
