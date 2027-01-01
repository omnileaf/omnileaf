import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  targetOf,
  test,
  tokenColour,
} from "./fixtures.ts";
import {
  bookId,
  entry,
  seriesId,
  seriesTitle,
  THURSDAY_EVENING,
  type WireEntry,
} from "./history-entries.ts";
import { groupToggle } from "./history-group.ts";
import { showKeyboard } from "./ios-keyboard.ts";

const PAGE_EDGE = 16;
const ROW_INSET = 16;
const COVER_WIDTH = 40;
const COVER_GAP = 12;
const TEXT_START = PAGE_EDGE + ROW_INSET + COVER_WIDTH + COVER_GAP;
const TWO_LINE_ROW = 72;
const BAR_WIDTH = 120;
const TOUCH_TARGET = 44;
const NARROW_PHONE = { width: 320, height: 700 };
const SHORT_SWIPE = 0.3;
const FULL_SWIPE = 0.7;
const FINGER_STEPS = 6;

const TODAYS_BOOK = entry(4, "2026-10-08T21:40:00Z", {
  state: "page",
  page: 14,
  pageCount: 192,
});
const SAME_SERIES = {
  ...entry(5, "2026-10-08T07:00:00Z", { state: "end" }),
  series: seriesId(4),
  seriesNumber: 4,
  seriesTitle: seriesTitle(4),
};
const BOOKS: readonly WireEntry[] = [
  TODAYS_BOOK,
  entry(7, "2026-10-08T08:12:00Z", { state: "end" }),
  entry(1, "2026-10-07T22:05:00Z", { state: "page", page: 3, pageCount: 24 }),
];

function reading(books: readonly WireEntry[]): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    readingHistory: () => ({ entries: [...books], next: null }),
  };
}

function section(page: Page, name: string): Locator {
  return page.getByRole("region", { name });
}

function rowOf(page: Page, number: number): Locator {
  return page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ hasText: seriesTitle(number) });
}

function more(page: Page, number: number): Locator {
  return page.getByRole("button", {
    name: new RegExp(`^More for ${seriesTitle(number)}`, "u"),
  });
}

/** Answers a search of the titles, and leaves out what was removed until it is put back to the mark it had before. */
function changing(
  backend: FakeBackend,
  books: readonly WireEntry[],
  beforeRemoval: (book: string) => Promise<void> = () => Promise.resolve(),
): FakeBackend {
  const removed = new Map<string, number>();
  return {
    ...backend,
    readingHistory: (_after, asked) => {
      const words =
        asked.kind === "books" ? asked.matching.trim().toLowerCase() : "";
      return {
        entries: books.filter(
          ({ book, seriesTitle: title }) =>
            !removed.has(book) && title.toLowerCase().includes(words),
        ),
        next: null,
      };
    },
    removeFromHistory: async (book) => {
      await beforeRemoval(book);
      const before = removed.get(book) ?? null;
      removed.set(book, (before ?? 0) + 1);
      return before;
    },
    restoreToHistory: (book, mark) => {
      if (mark === null) {
        removed.delete(book);
      } else {
        removed.set(book, mark);
      }
      return null;
    },
  };
}

function searchField(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Search History" });
}

function wayBack(page: Page): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Back to History" });
}

function removeButton(page: Page, number: number): Locator {
  return page.getByRole("button", {
    name: `Remove ${seriesTitle(number)}, Volume ${String(number)} from History`,
  });
}

async function chooseInMenu(page: Page, entry: string): Promise<void> {
  const menu = page.getByRole("menu");
  await settle(menu);
  await menu.getByRole("menuitem", { name: entry }).tap();
}

async function undo(page: Page): Promise<void> {
  const notice = page.locator("[data-sonner-toast]");
  await settle(notice);
  await notice.getByRole("button", { name: "Undo" }).tap();
}

/** Drags a finger along a row toward its start, as WebKit takes no real touch from a test. */
async function swipe(row: Locator, share: number): Promise<void> {
  const target = row.locator("[data-swiped]");
  const box = await boxOf(target);
  const at = (moved: number) => ({
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: box.x + box.width * 0.9 + moved,
    clientY: box.y + box.height / 2,
  });
  const across = -box.width * share;
  await target.dispatchEvent("pointerdown", at(0));
  for (let step = 1; step <= FINGER_STEPS; step += 1) {
    await target.dispatchEvent(
      "pointermove",
      at((across * step) / FINGER_STEPS),
    );
  }
  await target.dispatchEvent("pointerup", at(across));
}

async function openHistory(page: Page): Promise<void> {
  await page.clock.setFixedTime(THURSDAY_EVENING);
  await page.goto("/history");
  await expect(
    page.getByRole("heading", { level: 1, name: "History" }),
  ).toBeVisible();
}

test.describe("History on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone's own look");
  });

  test.describe("with books read", () => {
    test.use({ backend: reading(BOOKS) });

    test("sets each day in a white group on the grey ground", async ({
      page,
    }) => {
      await openHistory(page);
      const list = section(page, "Today").getByRole("list").first();

      const box = await boxOf(list);
      const ground = page.locator('main [data-ground="grouped"]');

      await expect(ground).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-grouped-ground"),
      );
      await expect(list).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-group"),
      );
      expect(box.x).toBeCloseTo(PAGE_EDGE, 0);
      expect(box.width).toBeCloseTo(
        (page.viewportSize()?.width ?? 0) - 2 * PAGE_EDGE,
        0,
      );
    });

    test("heads a day in grey at the rows' start, without its reading time", async ({
      page,
    }) => {
      await openHistory(page);
      const heading = page.getByRole("heading", { level: 2, name: "Today" });

      await expect(heading).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      await expect(heading).toHaveCSS("font-size", "17px");
      const words = await heading.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().x;
      });
      expect(words).toBeCloseTo(PAGE_EDGE + ROW_INSET, 0);
      await expect(page.getByTestId("group-total")).toHaveCount(0);
    });

    test("draws a row as a regular title beside its cover, with a short bar", async ({
      page,
    }) => {
      await openHistory(page);
      const row = rowOf(page, 4);
      const title = row.getByText(seriesTitle(4), { exact: true });

      await expect(title).toHaveCSS("font-size", "17px");
      await expect(title).toHaveCSS("font-weight", "400");
      expect((await boxOf(title)).x).toBeCloseTo(TEXT_START, 0);
      expect((await boxOf(row)).height).toBeGreaterThanOrEqual(TWO_LINE_ROW);
      expect(
        (await boxOf(row.locator("[role='progressbar']"))).width,
      ).toBeCloseTo(BAR_WIDTH, 0);
    });

    test("draws no bar under a finished book", async ({ page }) => {
      await openHistory(page);

      await expect(rowOf(page, 7)).toContainText("finished");
      await expect(rowOf(page, 7).locator("[role='progressbar']")).toHaveCount(
        0,
      );
    });

    test("opens an entry's menu from its button, headed by where the book was left", async ({
      page,
    }) => {
      await openHistory(page);
      const button = more(page, 4);
      const target = await targetOf(button);
      expect(target.width).toBeGreaterThanOrEqual(TOUCH_TARGET);
      expect(target.height).toBeGreaterThanOrEqual(TOUCH_TARGET);

      await button.tap();
      const menu = page.getByRole("menu");
      await settle(menu);

      await expect(menu).toContainText("Page 14 of 192");
      await expect(menu).toContainText("Sample Series 04 · Volume 4");
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Continue reading",
        "Open the series",
        "Remove from History",
      ]);
      await expect(
        menu.getByRole("menuitem", { name: "Remove from History" }),
      ).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-destructive"),
      );
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("continues the book from its menu", async ({ page }) => {
      await openHistory(page);
      await more(page, 4).tap();
      await chooseInMenu(page, "Continue reading");

      await expect(page).toHaveURL(new RegExp(`/read/${bookId(4)}$`, "u"));
    });
  });

  test.describe("searching", () => {
    test.use({
      backend: async ({ backend }, use) => {
        await use(changing(backend, BOOKS));
      },
    });

    test.beforeEach(async ({ page }) => {
      await openHistory(page);
      await page.getByRole("button", { name: "Search History" }).tap();
    });

    test("floats the field at the bottom beside the History circle, under the page's name", async ({
      page,
    }) => {
      const viewport = page.viewportSize() ?? { width: 0, height: 0 };
      await expect(searchField(page)).toBeFocused();

      const field = await boxOf(searchField(page).locator(".."));
      const circle = await boxOf(
        page.getByRole("navigation", { name: "Main" }),
      );
      const name = await boxOf(
        page
          .getByRole("main")
          .locator("p")
          .getByText("History", { exact: true }),
      );

      expect({
        height: field.height,
        besideCircle: field.x - (circle.x + circle.width),
        fromEnd: viewport.width - (field.x + field.width),
        fromBottom: viewport.height - (field.y + field.height),
        circleFromBottom: viewport.height - (circle.y + circle.height),
      }).toEqual({
        height: 48,
        besideCircle: 8,
        fromEnd: PAGE_EDGE,
        fromBottom: 12,
        circleFromBottom: 12,
      });
      expect(name.x + name.width / 2).toBeCloseTo(viewport.width / 2, 0);
      const today = await boxOf(page.getByRole("heading", { name: "Today" }));
      expect(today.y - (name.y + name.height)).toBeGreaterThanOrEqual(24);
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    for (const [how, scrolled] of [
      ["over the foot of the page", 0],
      ["with the page back where WebKit scrolled it up from", 336],
    ] as const) {
      test(`lifts the field and the History circle 12 above the on-screen keyboard, ${how}`, async ({
        page,
      }) => {
        const KEYBOARD = 336;
        const height = page.viewportSize()?.height ?? 0;
        await expect(searchField(page)).toBeVisible();

        await showKeyboard(page, KEYBOARD, scrolled);

        const field = await boxOf(searchField(page).locator(".."));
        const circle = await boxOf(
          page.getByRole("navigation", { name: "Main" }),
        );
        expect([
          height - (field.y + field.height),
          height - (circle.y + circle.height),
        ]).toEqual([KEYBOARD + 12, KEYBOARD + 12]);
      });
    }

    test("finds what is typed, and closes from the History circle", async ({
      page,
    }) => {
      await searchField(page).fill("04");
      await expect(rowOf(page, 7)).toHaveCount(0);
      await expect(rowOf(page, 4)).toHaveCount(1);

      await wayBack(page).tap();

      await expect(searchField(page)).toHaveCount(0);
      await expect(rowOf(page, 7)).toHaveCount(1);
      await expect(page).toHaveURL(/\/history$/u);
      await expect(
        page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Settings" }),
      ).toBeVisible();
    });

    test("brings the whole tab bar back once another page is opened", async ({
      page,
    }) => {
      await more(page, 4).tap();
      await chooseInMenu(page, "Open the series");

      await expect(page).toHaveURL(/\/series\//u);
      await expect(
        page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Settings" }),
      ).toBeVisible();
    });

    test("keeps the last row clear of the field, at the largest text on a narrow phone", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_PHONE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openHistory(page);
      await page.getByRole("button", { name: "Search History" }).tap();
      const last = page.getByRole("main").getByRole("listitem").last();

      await page.getByRole("main").evaluate((main) => {
        main.scrollTo(0, main.scrollHeight);
      });

      const row = await boxOf(last);
      const field = await boxOf(searchField(page).locator(".."));
      expect(row.y + row.height).toBeLessThanOrEqual(field.y);
      expect(field.x + field.width).toBeLessThanOrEqual(
        NARROW_PHONE.width - PAGE_EDGE,
      );
    });
  });

  test.describe("removing a row by a swipe", () => {
    test.use({
      backend: async ({ backend }, use) => {
        await use(changing(backend, BOOKS));
      },
    });

    test("uncovers Remove by a short swipe, and takes the book out from it", async ({
      page,
    }) => {
      await openHistory(page);
      await swipe(rowOf(page, 7), SHORT_SWIPE);
      const remove = removeButton(page, 7);
      await settle(rowOf(page, 7));

      await expect(remove).toHaveText("Remove");
      await expect(page).toHaveURL(/\/history$/u);
      expect((await targetOf(remove)).height).toBeGreaterThanOrEqual(
        TOUCH_TARGET,
      );
      await remove.tap();

      await expect(rowOf(page, 7)).toHaveCount(0);
      await undo(page);
      await expect(rowOf(page, 7)).toHaveCount(1);
    });

    test("takes the book out by a full swipe, and offers Undo", async ({
      page,
    }) => {
      await openHistory(page);
      await swipe(rowOf(page, 7), FULL_SWIPE);

      await expect(rowOf(page, 7)).toHaveCount(0);
      await expect(rowOf(page, 4)).toHaveCount(1);
      await expect(page.getByText("Removed from History")).toBeVisible();
      await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    });

    test("brings back a swiped book and one removed from its menu with one Undo", async ({
      page,
    }) => {
      await openHistory(page);
      await swipe(rowOf(page, 7), FULL_SWIPE);
      await expect(rowOf(page, 7)).toHaveCount(0);
      await more(page, 4).tap();
      await page.getByRole("menuitem", { name: "Remove from History" }).tap();
      const undo = page.getByRole("button", { name: "Undo" });
      await expect(page.getByText("2 removed from History")).toBeVisible();
      await expect(undo).toHaveCount(1);

      await undo.tap();

      await expect(rowOf(page, 7)).toHaveCount(1);
      await expect(rowOf(page, 4)).toHaveCount(1);
    });

    test("uncovers Remove for a screen reader or a keyboard that reaches it", async ({
      page,
    }) => {
      await openHistory(page);
      const remove = removeButton(page, 7);

      await remove.focus();
      await settle(rowOf(page, 7));

      const uncovered = await remove.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const top = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        return top !== null && button.contains(top);
      });
      expect(uncovered).toBe(true);
      expect(await accessibilityViolations(page)).toEqual([]);
      await page.keyboard.press("Enter");
      await expect(rowOf(page, 7)).toHaveCount(0);
    });

    test("keeps Remove inside a narrow phone at the largest text", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_PHONE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openHistory(page);
      await swipe(rowOf(page, 7), SHORT_SWIPE);
      await settle(rowOf(page, 7));

      const box = await boxOf(removeButton(page, 7));
      expect(box.x).toBeGreaterThanOrEqual(PAGE_EDGE);
      expect(box.x + box.width).toBeLessThanOrEqual(
        NARROW_PHONE.width - PAGE_EDGE,
      );
    });
  });

  test.describe("removing a row while its removal is slow", () => {
    let asked: string[] = [];
    let answer = Promise.withResolvers<undefined>();
    test.beforeEach(() => {
      asked = [];
      answer = Promise.withResolvers<undefined>();
    });
    test.use({
      backend: async ({ backend }, use) => {
        await use(
          changing(backend, BOOKS, async (book) => {
            asked.push(book);
            await answer.promise;
          }),
        );
      },
    });

    async function removeFromMenu(page: Page): Promise<void> {
      await more(page, 7).tap();
      await chooseInMenu(page, "Remove from History");
      await expect(page.getByRole("menu")).toHaveCount(0);
    }

    const WAYS = [
      ["a swipe", (page: Page) => swipe(rowOf(page, 7), FULL_SWIPE)],
      ["its menu", removeFromMenu],
      [
        "the Delete key",
        async (page: Page) => {
          await rowOf(page, 7).getByRole("link").focus();
          await page.keyboard.press("Delete");
        },
      ],
    ] as const;

    for (const [name, removeAgain] of WAYS) {
      test(`asks once when ${name} asks again, so Undo brings the book back`, async ({
        page,
      }) => {
        await openHistory(page);
        await swipe(rowOf(page, 7), FULL_SWIPE);
        await expect.poll(() => asked).toEqual([bookId(7)]);

        await removeAgain(page);
        answer.resolve(undefined);

        await expect(rowOf(page, 7)).toHaveCount(0);
        await undo(page);
        await expect(rowOf(page, 7)).toHaveCount(1);
        expect(asked).toEqual([bookId(7)]);
      });
    }

    test("takes the book out again once Undo has brought it back", async ({
      page,
    }) => {
      answer.resolve(undefined);
      await openHistory(page);
      await swipe(rowOf(page, 7), FULL_SWIPE);
      await expect(rowOf(page, 7)).toHaveCount(0);
      await undo(page);
      await expect(rowOf(page, 7)).toHaveCount(1);

      await swipe(rowOf(page, 7), FULL_SWIPE);

      await expect(rowOf(page, 7)).toHaveCount(0);
      expect(asked).toEqual([bookId(7), bookId(7)]);
    });
  });

  test.describe("removing the only book of a series without a finger", () => {
    let asked: string[] = [];
    test.beforeEach(() => {
      asked = [];
    });
    test.use({
      backend: async ({ backend }, use) => {
        await use(
          changing(backend, BOOKS, (book) => {
            asked.push(book);
            return Promise.resolve();
          }),
        );
      },
    });

    test("moves the focus to the next book from Remove, and to the one before from the last", async ({
      page,
    }) => {
      await openHistory(page);
      await removeButton(page, 7).focus();
      await page.keyboard.press("Enter");

      await expect(rowOf(page, 7)).toHaveCount(0);
      await expect(rowOf(page, 1).getByRole("link")).toBeFocused();

      await removeButton(page, 1).focus();
      await page.keyboard.press("Enter");

      await expect(rowOf(page, 1)).toHaveCount(0);
      await expect(rowOf(page, 4).getByRole("link")).toBeFocused();
    });

    test("moves the focus to the next book from the menu's Remove", async ({
      page,
    }) => {
      await openHistory(page);
      await more(page, 4).focus();
      await page.keyboard.press("Enter");
      const remove = page.getByRole("menuitem", {
        name: "Remove from History",
      });
      await remove.focus();
      await page.keyboard.press("Enter");

      await expect(rowOf(page, 4)).toHaveCount(0);
      await expect(rowOf(page, 7).getByRole("link")).toBeFocused();
    });

    test("removes the row once when VoiceOver reaches Remove and double taps it", async ({
      page,
    }) => {
      await openHistory(page);
      const remove = removeButton(page, 7);
      await remove.focus();
      await settle(rowOf(page, 7));

      await remove.dispatchEvent("click", { detail: 0 });

      await expect(rowOf(page, 7)).toHaveCount(0);
      await expect(page.getByText("Removed from History")).toHaveCount(1);
      expect(asked).toEqual([bookId(7)]);
    });
  });

  test.describe("with Undo off", () => {
    test.use({
      backend: async ({ backend }, use) => {
        await use(changing(backend, BOOKS));
      },
    });

    test("says under a removal where Undo is turned off", async ({ page }) => {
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
      await openHistory(page);
      await swipe(rowOf(page, 7), FULL_SWIPE);

      await expect(page.getByText("Removed from History")).toBeVisible();
      await expect(
        page.getByText("Undo is off in Settings › Advanced."),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    });
  });

  test.describe("with two books of a series on one day", () => {
    test.use({ backend: reading([TODAYS_BOOK, SAME_SERIES]) });

    test("opens that day's books inside the group, in line with the titles", async ({
      page,
    }) => {
      await openHistory(page);
      const list = section(page, "Today").getByRole("list").first();
      const toggle = groupToggle(page, 4, 2);

      await toggle.tap();
      await settle(list);

      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const outer = await boxOf(list);
      for (const number of [4, 5]) {
        const line = page
          .locator(`[data-history-book="${bookId(number)}"]`)
          .getByText(`Volume ${String(number)} ·`);
        const box = await boxOf(line);
        expect(box.x).toBeCloseTo(TEXT_START, 0);
        expect(box.y + box.height).toBeLessThanOrEqual(outer.y + outer.height);
      }
    });
  });

  test.describe("before anything is read", () => {
    test.use({ backend: reading([]) });

    test("dims Search and Clear and offers the library in the main button", async ({
      page,
    }) => {
      await openHistory(page);

      await expect(page.getByText("Nothing read yet")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Search History" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Clear History" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("link", { name: "Go to the library" }),
      ).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-primary"),
      );
    });
  });

  test.describe("with a long title at the largest text", () => {
    const LONG = {
      ...TODAYS_BOOK,
      seriesTitle:
        "The Lighthouse Keeper’s Apprentice Spends Every Winter Alone",
    };
    test.use({ backend: reading([LONG, ...BOOKS.slice(1)]) });

    test("keeps every row and its button inside a narrow group", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_PHONE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openHistory(page);
      const rows = section(page, "Today").getByRole("listitem");
      const end = NARROW_PHONE.width - PAGE_EDGE;

      for (const button of await rows.getByRole("button").all()) {
        const box = await boxOf(button);
        expect(box.x + box.width).toBeLessThanOrEqual(end);
      }
      expect(
        await page.evaluate(() => {
          const main = document.querySelector("main");
          return (main?.scrollWidth ?? 0) - (main?.clientWidth ?? 0);
        }),
      ).toBe(0);
    });
  });
});
