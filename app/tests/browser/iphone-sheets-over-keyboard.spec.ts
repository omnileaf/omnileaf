import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import {
  hideKeyboard,
  showKeyboard,
  zoomOverKeyboard,
} from "./ios-keyboard.ts";
import { openJump } from "./jump-to-page.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import {
  openBookmarkNotes,
  readingSettingsTabs,
} from "./reading-settings-tabs.ts";
import { sampleLibraryOn } from "./screens.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const IPHONE = { width: 402, height: 874 };
const KEYBOARD = 335;
const IN_SIGHT = IPHONE.height - KEYBOARD;

const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: {
    fromFile: [
      { name: "Author A", roles: ["writer"] },
      { name: "Author C", roles: ["penciller"] },
    ],
    edited: null,
  },
  tags: { fromFile: ["Seinen", "Sea"], edited: null },
  summary: { fromFile: "A lighthouse keeper’s apprentice.", edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;

const shelf = new FakeShelf([{ state: "notStarted" }]);

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  appInfo: () => fakeAppInfo("ios"),
  seriesOverview: (id) => shelf.backend().seriesOverview(id),
  seriesBooks: (id, listing, after) =>
    shelf.backend().seriesBooks(id, listing, after),
  keepsDetailEdits: () => true,
  seriesDetails: () => DETAILS,
  libraryTags: () => [{ name: "Seinen", seriesCount: 7 }],
};

const LONG_SERIES = new FakeShelf(
  Array.from({ length: 24 }, () => ({ state: "notStarted" }) as const),
);

const IN_THE_READER: FakeBackend = {
  ...readerBackend({
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("ios"),
  }),
  openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [0] }),
  seriesBooks: (_series, listing, after) =>
    LONG_SERIES.backend().seriesBooks(SERIES_ID, listing, after),
};

testOnlyInItsWebview("ios");
test.use({ backend: BACKEND });
test.beforeEach(async ({ page }) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "iPhones only");
  await page.setViewportSize(IPHONE);
});

async function openDetails(page: Page): Promise<Locator> {
  await page.goto(`/series/${SERIES_ID}`);
  await page
    .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Edit details…" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit details" });
  await expect(sheet.getByRole("textbox", { name: "Title" })).toBeVisible();
  await settle(sheet);
  return sheet;
}

function barOf(sheet: Locator): Promise<readonly unknown[]> {
  return Promise.all(
    ["Close", "Save"].map((name) =>
      boxOf(sheet.getByRole("button", { name, exact: true })),
    ),
  );
}

/** Whether a field stands wholly over the keyboard and under what is above it. */
async function expectFieldInSight(
  field: Locator,
  above: Locator,
): Promise<void> {
  await expect(field).toBeFocused();
  await expect
    .poll(async () => {
      const box = await boxOf(field);
      const over = await boxOf(above);
      return {
        isUnderTheBar: box.y < over.y + over.height,
        isUnderTheKeyboard: box.y + box.height > IN_SIGHT,
      };
    })
    .toEqual({ isUnderTheBar: false, isUnderTheKeyboard: false });
}

test.describe("Edit details on an iPhone", () => {
  for (const { what, open } of [
    {
      what: "a tag",
      open: async (sheet: Locator) => {
        await sheet.getByRole("button", { name: "Add a tag" }).click();
        return sheet.getByRole("textbox", { name: "Add a tag" });
      },
    },
    {
      what: "the summary",
      open: async (sheet: Locator) => {
        const summary = sheet.getByRole("textbox", { name: "Summary" });
        await summary.click();
        return summary;
      },
    },
  ]) {
    test(`keeps Close and Save where they were, and the field over the keyboard, while typing ${what} @native`, async ({
      page,
    }) => {
      const sheet = await openDetails(page);
      const bar = await barOf(sheet);

      const field = await open(sheet);
      await showKeyboard(page, KEYBOARD);

      await expectFieldInSight(
        field,
        sheet.getByRole("button", { name: "Save", exact: true }),
      );
      expect(await barOf(sheet)).toEqual(bar);
    });
  }

  test("brings each field over the keyboard as one goes from the last to the first and back @native", async ({
    page,
  }) => {
    const sheet = await openDetails(page);
    const save = sheet.getByRole("button", { name: "Save", exact: true });
    const title = sheet.getByRole("textbox", { name: "Title" });
    const summary = sheet.getByRole("textbox", { name: "Summary" });
    await title.click();
    await showKeyboard(page, KEYBOARD);

    await summary.evaluate((field) => {
      field.focus({ preventScroll: true });
    });
    await expectFieldInSight(summary, save);
    await title.evaluate((field) => {
      field.focus({ preventScroll: true });
    });
    await expectFieldInSight(title, save);
  });

  test("gives the sheet its whole height back once the keyboard is away @native", async ({
    page,
  }) => {
    const sheet = await openDetails(page);
    const body = sheet.getByRole("textbox", { name: "Summary" });
    const before = await boxOf(sheet);
    const contentHeight = (): Promise<number> =>
      sheet.evaluate((element) => element.clientHeight);
    const whole = await contentHeight();

    await body.click();
    await showKeyboard(page, KEYBOARD);
    await expect.poll(contentHeight).toBe(whole - KEYBOARD);
    expect(await boxOf(sheet)).toEqual(before);
    await hideKeyboard(page);

    await expect.poll(contentHeight).toBe(whole);
    expect(await boxOf(sheet)).toEqual(before);
  });
});

const LONG_SUMMARY =
  "A lighthouse keeper’s apprentice counts the boats. ".repeat(40);

test.describe("a summary longer than the keyboard leaves room for on an iPhone", () => {
  test.use({
    backend: {
      ...BACKEND,
      seriesDetails: () => ({
        ...DETAILS,
        summary: { fromFile: LONG_SUMMARY, source: "folderName", edited: null },
      }),
    },
  });

  for (const { where, share } of [
    { where: "in its middle", share: 0.6 },
    { where: "at its end", share: 1 },
  ]) {
    test(`shows the line being typed in ${where} before a letter is typed @native`, async ({
      page,
    }) => {
      const sheet = await openDetails(page);
      const summary = sheet.getByRole("textbox", { name: "Summary" });
      const caret = Math.round(LONG_SUMMARY.length * share);
      await summary.evaluate((field: HTMLTextAreaElement, at) => {
        field.focus({ preventScroll: true });
        field.setSelectionRange(at, at);
      }, caret);
      expect((await boxOf(summary)).height).toBeGreaterThan(IN_SIGHT);
      const scrolled = (): Promise<number> =>
        summary.evaluate((field) => {
          let top = 0;
          for (
            let holder = field.parentElement;
            holder !== null;
            holder = holder.parentElement
          ) {
            top += holder.scrollTop;
          }
          return top;
        });
      const before = await scrolled();

      await showKeyboard(page, KEYBOARD);
      const shown = await scrolled();
      await page.keyboard.type("x");

      expect(shown).toBeGreaterThan(before);
      expect(Math.abs((await scrolled()) - shown)).toBeLessThan(12);
    });
  }
});

/** Scrolls whatever holds this to its end, as a finger can. */
function scrollToItsEnd(what: Locator): Promise<void> {
  return what.evaluate((element) => {
    for (
      let holder = element.parentElement;
      holder !== null;
      holder = holder.parentElement
    ) {
      if (["auto", "scroll"].includes(getComputedStyle(holder).overflowY)) {
        holder.scrollTop = holder.scrollHeight;
      }
    }
  });
}

const LOW_IPHONE = { width: 320, height: 568 };
const LOW_KEYBOARD = 253;
const LOW_IN_SIGHT = LOW_IPHONE.height - LOW_KEYBOARD;

const SMALL_IPHONE = { width: 375, height: 667 };

const QUESTIONS = [
  {
    name: "Add a person",
    answers: ["Cancel", "Add"],
    open: async (page: Page) => {
      const sheet = await openDetails(page);
      await sheet.getByRole("button", { name: "Add a person" }).click();
    },
  },
  {
    name: "Rename category",
    answers: ["Cancel", "Rename"],
    open: async (page: Page) => {
      await page.goto("/settings/library/tabs");
      await page.getByRole("button", { name: "More for Reading" }).click();
      await page.getByRole("menuitem", { name: "Rename" }).click();
    },
  },
];

test.describe("a question with a field on an iPhone", () => {
  test.use({
    backend: {
      ...BACKEND,
      libraryCategories: () => [{ id: "reading", name: "Reading" }],
      categorySeriesCount: () => 2,
      seriesLabels: () => ({
        keepsLabels: true,
        categories: [],
        tags: [],
        suggestedTags: [],
      }),
    },
  });

  for (const { name, answers, open } of QUESTIONS) {
    for (const { screen, keyboard } of [
      { screen: IPHONE, keyboard: KEYBOARD },
      { screen: SMALL_IPHONE, keyboard: 260 },
    ]) {
      test(`keeps ${name} as wide as it was and whole in the middle of what the keyboard leaves of ${String(screen.height)} points @native`, async ({
        page,
      }) => {
        await page.setViewportSize(screen);
        await open(page);
        const question = page.getByRole("dialog", { name });
        const field = question.getByRole("textbox").first();
        await field.click();
        await settle(question);
        const before = await boxOf(question);

        await showKeyboard(page, keyboard);

        const inSight = screen.height - keyboard;
        await expect(field).toBeFocused();
        await expect
          .poll(async () => {
            const { x, y, width, height } = await boxOf(question);
            return { x, width, middle: Math.round(y * 2 + height) };
          })
          .toEqual({ x: before.x, width: before.width, middle: inSight });
        const top = (await boxOf(question)).y;
        expect(top).toBeGreaterThan(0);
        for (const answer of answers) {
          const button = await boxOf(
            question.getByRole("button", { name: answer, exact: true }),
          );
          expect(button.y).toBeGreaterThan(top);
          expect(button.y + button.height).toBeLessThan(inSight);
        }
      });
    }

    for (const { screen, keyboard } of [
      { screen: IPHONE, keyboard: KEYBOARD },
      { screen: LOW_IPHONE, keyboard: LOW_KEYBOARD },
    ]) {
      test(`leaves none of ${name} out of reach at the largest text on a screen of ${String(screen.height)} points @native`, async ({
        page,
      }) => {
        await page.setViewportSize(screen);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await open(page);
        const question = page.getByRole("dialog", { name });
        const field = question.getByRole("textbox").first();
        await field.click();

        await showKeyboard(page, keyboard);
        await settle(question);

        const { y, height } = await boxOf(question);
        expect(y).toBeGreaterThan(0);
        expect(y + height).toBeLessThan(screen.height - keyboard);
        const isInside = async (part: Locator): Promise<boolean> => {
          const box = await boxOf(part);
          return box.y >= y && box.y + box.height <= y + height;
        };
        expect(await isInside(field)).toBe(true);
        const last = question.getByRole("button").last();
        await scrollToItsEnd(last);
        expect(await isInside(last)).toBe(true);
      });
    }
  }
});

async function openReader(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

async function openReadingSettings(page: Page): Promise<Locator> {
  await openReader(page);
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
    "tap",
  );
  const sheet = page.getByRole("dialog", { name: "Reading settings" });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

interface Typing {
  readonly what: string;
  readonly open: (page: Page) => Promise<Locator>;
  /** What the keyboard covers on a low screen: the field, something else, or nothing of a question that stands at the top. */
  readonly covered: "the field" | "nothing" | ((page: Page) => Locator);
}

const TYPING: readonly Typing[] = [
  {
    what: "the address for a reply to a report",
    open: async (page) => {
      await page.goto("/settings/about/report");
      return page.getByRole("textbox", { name: /^Email for a reply/u });
    },
    covered: "the field",
  },
  {
    what: "a new category",
    open: async (page) => {
      await page.goto("/settings/library/tabs");
      await page.getByRole("button", { name: "New category" }).click();
      return page.getByRole("dialog").getByRole("textbox");
    },
    covered: "nothing",
  },
  {
    what: "a tag to find",
    open: async (page) => {
      await page.goto("/settings/library/tags");
      return page.getByRole("searchbox", { name: "Find a tag" });
    },
    covered: (page) => page.getByRole("main").getByRole("listitem").last(),
  },
  {
    what: "a book to find in a series",
    open: async (page) => {
      await page.goto(`/series/${sampleSeriesId(4)}`);
      await page.getByRole("button", { name: "Find a book" }).click();
      return page.getByRole("searchbox", { name: "Find a book" });
    },
    covered: "the field",
  },
];

const TYPING_IN_THE_READER: readonly Typing[] = [
  {
    what: "a book to jump to",
    open: async (page) => {
      await openReader(page);
      await page.keyboard.press("g");
      return page.getByRole("dialog").getByRole("searchbox");
    },
    covered: (page) => page.getByRole("dialog").getByRole("listitem").last(),
  },
  {
    what: "a page to jump to",
    open: async (page) => {
      await openReader(page);
      const question = await openJump(page);
      return question.getByRole("textbox", { name: "Page number" });
    },
    covered: (page) =>
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Jump", exact: true }),
  },
  {
    what: "a preset's name",
    open: async (page) => {
      const sheet = await openReadingSettings(page);
      await sheet.getByRole("button", { name: "Save preset" }).click();
      return sheet.getByRole("textbox", { name: "Preset name" });
    },
    covered: "the field",
  },
  {
    what: "a note",
    open: async (page) => {
      const sheet = await openReadingSettings(page);
      await openBookmarkNotes(page);
      return sheet.getByRole("textbox", { name: /^Note for page/u });
    },
    covered: "the field",
  },
];

async function footOf(what: Locator): Promise<number> {
  const { y, height } = await boxOf(what);
  return y + height;
}

function keepsFieldInSight({ what, open, covered }: Typing): void {
  test(`keeps the field, and what stands under it, over the keyboard of a low screen while typing ${what} @native`, async ({
    page,
  }) => {
    await page.setViewportSize(LOW_IPHONE);
    const field = await open(page);
    await field.click();
    const other = typeof covered === "string" ? undefined : covered(page);
    const lowest =
      covered === "nothing"
        ? page.getByRole("dialog").getByRole("button").last()
        : (other ?? field);
    expect((await footOf(lowest)) > LOW_IN_SIGHT).toBe(covered !== "nothing");

    await showKeyboard(page, LOW_KEYBOARD);

    await expect(field).toBeFocused();
    await expect
      .poll(async () => {
        const { y, height } = await boxOf(field);
        const sheet = page.getByRole("dialog");
        const isInASheet = (await sheet.count()) > 0;
        const top = isInASheet ? (await boxOf(sheet)).y : 0;
        return {
          isSheetsTopScrolledAway:
            isInASheet &&
            (await sheet.evaluate((element) => element.scrollTop)) > 0,
          isAbove: y < Math.max(0, top),
          isBelow: y + height > LOW_IN_SIGHT,
          isSheetCutOff: top < 0,
        };
      })
      .toEqual({
        isSheetsTopScrolledAway: false,
        isAbove: false,
        isBelow: false,
        isSheetCutOff: false,
      });
    if (covered === "nothing") {
      expect(await footOf(lowest)).toBeLessThanOrEqual(LOW_IN_SIGHT);
    }
    if (other !== undefined) {
      await scrollToItsEnd(other);
      await expect.poll(() => footOf(other)).toBeLessThanOrEqual(LOW_IN_SIGHT);
    }
  });
}

test.describe("each place to type on an iPhone", () => {
  test.use({ backend: sampleLibraryOn("ios") });

  for (const { where, open } of [
    {
      where: "Search",
      open: async (page: Page) => {
        await page.goto("/search");
        return page.getByRole("searchbox");
      },
    },
    {
      where: "Edit details",
      open: async (page: Page) => {
        await page.goto(`/series/${sampleSeriesId(4)}`);
        await page
          .getByRole("button", { name: /^More for /u })
          .first()
          .click();
        await page.getByRole("menuitem", { name: "Edit details…" }).click();
        return page
          .getByRole("dialog", { name: "Edit details" })
          .getByRole("textbox", { name: "Title" });
      },
    },
  ]) {
    test(`gives the web view nothing to scroll away while typing in ${where} at the largest text @native`, async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const field = await open(page);
      await field.click();
      await showKeyboard(page, KEYBOARD);

      await expect(field).toBeFocused();
      expect(
        await page.evaluate(() => {
          const { scrollHeight, clientHeight } = document.documentElement;
          return scrollHeight - clientHeight;
        }),
      ).toBe(0);
    });
  }

  for (const typing of TYPING) {
    keepsFieldInSight(typing);
  }
});

test.describe("the name of a tag on an iPhone", () => {
  test.use({ backend: sampleLibraryOn("ios") });

  test("leaves none of its question out of reach at the largest text on a low screen @native", async ({
    page,
  }) => {
    await page.setViewportSize(LOW_IPHONE);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto("/settings/library/tags");
    await page
      .getByRole("button", { name: /^Rename /u })
      .first()
      .dispatchEvent("click");
    const question = page.getByRole("dialog");
    const name = question.getByRole("textbox", { name: "Tag" });
    await name.click();
    const rename = question.getByRole("button", { name: "Rename" });
    await settle(question);
    expect(await footOf(rename)).toBeGreaterThan(LOW_IN_SIGHT);

    await showKeyboard(page, LOW_KEYBOARD);

    await expect(name).toBeFocused();
    await expect.poll(() => footOf(name)).toBeLessThanOrEqual(LOW_IN_SIGHT);
    await scrollToItsEnd(rename);
    await expect.poll(() => footOf(rename)).toBeLessThanOrEqual(LOW_IN_SIGHT);
  });
});

test.describe("each place to type in an iPhone's reader", () => {
  test.use({ backend: IN_THE_READER });

  for (const typing of TYPING_IN_THE_READER) {
    keepsFieldInSight(typing);
  }

  test("leaves Jump to page over the keyboard while two fingers zoom the page @native", async ({
    page,
  }) => {
    await openReader(page);
    const sheet = await openJump(page);
    const field = sheet.getByRole("textbox", { name: "Page number" });
    await field.click();
    await showKeyboard(page, KEYBOARD);
    await settle(sheet);
    const before = await boxOf(field);
    expect(before.y + before.height).toBeLessThanOrEqual(IN_SIGHT);

    await zoomOverKeyboard(page, KEYBOARD, 2);
    await settle(sheet);

    expect(await boxOf(field)).toEqual(before);
  });
});

const LEAST_ROOM_UNDER_A_FIELD = 8;

/** How far the foot of the card a field stands in is over the keyboard. */
function roomUnderItsCard(field: Locator, inSight: number): Promise<number> {
  return field.evaluate((element, foot) => {
    let card = element.parentElement;
    while (
      card !== null &&
      getComputedStyle(card).backgroundColor === "rgba(0, 0, 0, 0)"
    ) {
      card = card.parentElement;
    }
    return foot - (card ?? element).getBoundingClientRect().bottom;
  }, inSight);
}

test.describe("the row a field of Edit details stands in on an iPhone", () => {
  const EACH = ["Title", "Add a tag", "Summary"] as const;

  for (const { screen, keyboard, scale, names } of [
    { screen: IPHONE, keyboard: KEYBOARD, scale: 1, names: EACH },
    {
      screen: IPHONE,
      keyboard: KEYBOARD,
      scale: LARGEST_TEXT_SCALE,
      names: EACH,
    },
    { screen: LOW_IPHONE, keyboard: LOW_KEYBOARD, scale: 1, names: EACH },
    {
      screen: LOW_IPHONE,
      keyboard: LOW_KEYBOARD,
      scale: LARGEST_TEXT_SCALE,
      names: ["Title", "Add a tag"],
    },
  ]) {
    for (const name of names) {
      test(`is whole over the keyboard with a little room under it while typing in ${name} at ${String(screen.width)} points and ${String(scale)} times the text @native`, async ({
        page,
      }) => {
        await page.setViewportSize(screen);
        await setTextScale(page, scale);
        const sheet = await openDetails(page);
        if (name === "Add a tag") {
          await sheet.getByRole("button", { name }).click();
        }
        const field = sheet.getByRole("textbox", { name });
        await field.click();

        await showKeyboard(page, keyboard);

        await expect(field).toBeFocused();
        await expect
          .poll(() => roomUnderItsCard(field, screen.height - keyboard))
          .toBeGreaterThanOrEqual(LEAST_ROOM_UNDER_A_FIELD);
        expect((await boxOf(field)).y).toBeGreaterThanOrEqual(
          await footOf(
            sheet.getByRole("button", { name: "Save", exact: true }),
          ),
        );
      });
    }
  }

  test("leaves a little room under the last line of a summary too tall for what the keyboard leaves of a low screen @native", async ({
    page,
  }) => {
    await page.setViewportSize(LOW_IPHONE);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    const sheet = await openDetails(page);
    const summary = sheet.getByRole("textbox", { name: "Summary" });
    await summary.click();
    await summary.evaluate((field: HTMLTextAreaElement) => {
      field.setSelectionRange(field.value.length, field.value.length);
    });

    await showKeyboard(page, LOW_KEYBOARD);

    await expect
      .poll(() =>
        summary.evaluate(
          (field, foot) =>
            foot -
            field.getBoundingClientRect().bottom +
            Number.parseFloat(getComputedStyle(field).paddingBottom),
          LOW_IN_SIGHT,
        ),
      )
      .toBeGreaterThanOrEqual(LEAST_ROOM_UNDER_A_FIELD);
  });
});

test.describe("the page over Reading settings on an iPhone", () => {
  test.use({ backend: IN_THE_READER });

  const UNSEEN_PX = 0.1;

  /** Where the edges of the page are drawn in the room the sheet leaves it. */
  function edgesOf(page: Page): Promise<readonly number[]> {
    return page.locator("[data-reader-preview]").evaluate((element) => {
      const { top, right, bottom, left } = element.getBoundingClientRect();
      return [top, right, bottom, left];
    });
  }

  /** How far the page's edges are from where they were. */
  async function movedFrom(
    page: Page,
    before: readonly number[],
  ): Promise<number> {
    const now = await edgesOf(page);
    return Math.max(
      ...now.map((edge, side) => Math.abs(edge - (before[side] ?? Infinity))),
    );
  }

  /** Waits for the page to end where the sheet begins, which it is a frame late to do once the keyboard goes. */
  async function expectToFitOver(page: Page, sheet: Locator): Promise<void> {
    await expect
      .poll(async () => {
        const [, , foot = Infinity] = await edgesOf(page);
        return Math.abs(foot - (await boxOf(sheet)).y);
      })
      .toBeLessThan(UNSEEN_PX);
  }

  for (const stop of ["half way up", "all the way up"]) {
    test(`keeps its size as the keyboard opens and closes over a sheet ${stop} @native`, async ({
      page,
    }) => {
      const sheet = await openReadingSettings(page);
      if (stop === "all the way up") {
        await sheet
          .getByRole("button", { name: "Expand", exact: true })
          .click();
      }
      await sheet.getByRole("button", { name: "Save preset" }).click();
      await settle(sheet);
      await expectToFitOver(page, sheet);
      const before = await edgesOf(page);
      await expect(page.locator("[data-reader-preview]")).not.toHaveCSS(
        "transform",
        "none",
      );
      await page.locator("[data-reader-preview]").evaluate((element) => {
        const places = new Set<string>();
        new MutationObserver(() => {
          places.add(element.style.transform);
          element.dataset.places = String(places.size);
        }).observe(element, { attributes: true, attributeFilter: ["style"] });
      });

      await sheet.getByRole("textbox", { name: "Preset name" }).click();
      await showKeyboard(page, KEYBOARD);
      await settle(sheet);
      expect(await movedFrom(page, before)).toBeLessThan(UNSEEN_PX);
      await hideKeyboard(page);
      await settle(sheet);

      expect(await movedFrom(page, before)).toBeLessThan(UNSEEN_PX);
      await expect(page.locator("[data-reader-preview]")).not.toHaveAttribute(
        "data-places",
      );
    });
  }

  test("fits the room over the sheet again once a phone turned with the keyboard open puts it away @native", async ({
    page,
  }) => {
    const sheet = await openReadingSettings(page);
    await sheet.getByRole("button", { name: "Save preset" }).click();
    await sheet.getByRole("textbox", { name: "Preset name" }).click();
    await showKeyboard(page, KEYBOARD);
    await settle(sheet);

    await page.setViewportSize({ width: 874, height: 402 });
    await showKeyboard(page, 200);
    await settle(sheet);
    await hideKeyboard(page);
    await settle(sheet);
    await expectToFitOver(page, sheet);
    const turned = await edgesOf(page);
    await page.setViewportSize(IPHONE);
    await settle(sheet);
    await page.setViewportSize({ width: 874, height: 402 });
    await settle(sheet);

    await expectToFitOver(page, sheet);
    expect(await movedFrom(page, turned)).toBeLessThan(UNSEEN_PX);
  });
});

const LARGER_TEXT_SCALE = 1.3;
const LONG_NOTE = "The keeper counts the evening boats. ".repeat(14).trim();

test.describe("a long note on an iPhone", () => {
  test.use({
    backend: { ...IN_THE_READER, bookmarkNote: () => LONG_NOTE },
  });

  test("stays in sight as the keyboard opens where a text area does not grow with its text @native", async ({
    page,
  }) => {
    await setTextScale(page, LARGER_TEXT_SCALE);
    const sheet = await openReadingSettings(page);
    await openBookmarkNotes(page);
    const note = sheet.getByRole("textbox", { name: /^Note for page/u });
    await expect(note).toHaveValue(LONG_NOTE);
    await note.evaluate((field: HTMLTextAreaElement) => {
      field.style.setProperty("field-sizing", "fixed");
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
      field.scrollTop = field.scrollHeight;
    });
    expect(await note.evaluate((field) => field.scrollTop)).toBeGreaterThan(0);

    await showKeyboard(page, KEYBOARD);

    await expectFieldInSight(note, readingSettingsTabs(page));
  });
});

const STATUS_BAR = 59;
const HOME_INDICATOR = 34;
const SHEET_FOOT = 12;

/** Gives the page the room an iPhone's status bar and home indicator take. */
function setSafeArea(page: Page): Promise<void> {
  return page.evaluate(
    ([top, bottom]) => {
      const { style } = document.documentElement;
      style.setProperty("--system-inset-top", `${String(top)}px`);
      style.setProperty("--system-inset-bottom", `${String(bottom)}px`);
    },
    [STATUS_BAR, HOME_INDICATOR],
  );
}

test.describe("the edges of a sheet over an iPhone's keyboard", () => {
  test.describe("in the reader", () => {
    test.use({ backend: IN_THE_READER });

    test("keeps reading settings pulled all the way up under the status bar @native", async ({
      page,
    }) => {
      const sheet = await openReadingSettings(page);
      await setSafeArea(page);
      await sheet.getByRole("button", { name: "Expand", exact: true }).click();
      await sheet.getByRole("button", { name: "Save preset" }).click();
      await settle(sheet);

      await showKeyboard(page, KEYBOARD);

      await expect.poll(async () => (await boxOf(sheet)).y).toBe(STATUS_BAR);
      await expectFieldInSight(
        sheet.getByRole("textbox", { name: "Preset name" }),
        sheet
          .getByRole("button", { name: "Expand", exact: true })
          .or(sheet.getByRole("button", { name: "Collapse", exact: true })),
      );
    });

    test("gives up the home indicator's room under the question for a page @native", async ({
      page,
    }) => {
      await openReader(page);
      const question = await openJump(page);
      await settle(question);
      const jump = question.getByRole("button", { name: "Jump", exact: true });
      const room = IPHONE.height - (await footOf(jump));
      await setSafeArea(page);
      await expect
        .poll(async () => IPHONE.height - (await footOf(jump)))
        .toBe(room + HOME_INDICATOR);

      await showKeyboard(page, KEYBOARD);

      await expect.poll(async () => IN_SIGHT - (await footOf(jump))).toBe(room);
    });
  });

  test("gives up most of the room under the last field of Edit details @native", async ({
    page,
  }) => {
    const sheet = await openDetails(page);
    await setSafeArea(page);
    const title = sheet.getByRole("textbox", { name: "Title" });
    await title.click();
    const roomUnderTheLast = async (): Promise<number> => {
      await scrollToItsEnd(title);
      return title.evaluate((field) => {
        let holder = field.parentElement;
        while (holder !== null && holder.scrollHeight <= holder.clientHeight) {
          holder = holder.parentElement;
        }
        const last = holder?.lastElementChild ?? field;
        return (
          (holder ?? field).getBoundingClientRect().bottom -
          last.getBoundingClientRect().bottom
        );
      });
    };
    await expect.poll(roomUnderTheLast).toBeCloseTo(HOME_INDICATOR, 0);

    await showKeyboard(page, KEYBOARD);

    await expect.poll(roomUnderTheLast).toBeCloseTo(SHEET_FOOT, 0);
  });
});
