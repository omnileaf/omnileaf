import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  READER_MORE,
} from "./reader-book.ts";
import { isTabletSized } from "./reading-settings-tabs.ts";
import type { WireBook } from "./series-shelf.ts";

const PAGES = 30;
const PHONE_TITLE_TRIGGER_PX = 48;
const IPAD_UPRIGHT = { width: 834, height: 1194 };
const IPAD_ON_ITS_SIDE = { width: 1194, height: 834 };
const IPAD_SHEET_WIDTH = 640;
const DESKTOP_CRUMB_TRIGGER_PX = 32;
const IOS_TOUCH_TARGET_PX = 44;
const IOS_ROW_BAR_PX = 56;
const IOS_ROW_END_PX = 16;
const ANDROID_TITLE_BELOW_TOP = 48;
const ANDROID_FIND_HEIGHT = 56;
const ANDROID_FIND_ICON = 24;
const ANDROID_FIND_BELOW_HEADER = 8;
const ANDROID_FIND_TO_SHOW = 8;

function bookAt(index: number, change: Partial<WireBook> = {}): WireBook {
  const id = `0190a3e4-0000-8000-8000-0000000000${(0xb0 + index).toString(16)}`;
  return {
    id,
    position: index + 1,
    title: `${BOOK_SERIES_TITLE} v${String(index + 1).padStart(2, "0")}`,
    ownTitle: null,
    addedAtMs: 0,
    reading: index === 0 ? { state: "read" } : { state: "notStarted" },
    pageCount: PAGES,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: null,
    cover: null,
    ...change,
  };
}

function shelfOf(books: readonly WireBook[]): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND),
    seriesBooks: () => ({ books: [...books], next: null }),
  };
}

const PICKED = bookAt(3);
const MISSING = bookAt(4, { file: { kind: "missing" } });
const UNREAD = bookAt(5);
const READ = bookAt(0);
const LAST = bookAt(7);
const EIGHT_BOOKS = [
  READ,
  bookAt(1, { reading: { state: "started", page: 1 } }),
  bookAt(2, { isBookmarked: true }),
  PICKED,
  MISSING,
  UNREAD,
  bookAt(6),
  LAST,
];

test.use({ backend: shelfOf(EIGHT_BOOKS) });

function isWide(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function jumpTrigger(page: Page): Locator {
  return page
    .locator("main > header")
    .getByRole("button", { name: "Jump to a book" });
}

function jumpList(page: Page, isBesideThePage = isWide(page)): Locator {
  return isBesideThePage
    ? page.getByRole("complementary", { name: "Jump to a book" })
    : page.getByRole("dialog", { name: "Jump to a book" });
}

async function openJumpList(
  page: Page,
  isBesideThePage = isWide(page),
): Promise<Locator> {
  await pressControl(jumpTrigger(page));
  const list = jumpList(page, isBesideThePage);
  await expect(list).toBeVisible();
  await settle(list);
  return list;
}

for (const { name, upright, turned } of [
  {
    name: "a phone",
    upright: { width: 412, height: 892 },
    turned: { width: 892, height: 412 },
  },
  {
    name: "a small phone",
    upright: { width: 360, height: 700 },
    turned: { width: 700, height: 360 },
  },
]) {
  for (const scale of [1, LARGEST_TEXT_SCALE]) {
    test(
      `keeps the list open while ${name} turns on its side and back at ${String(scale * 100)}% text`,
      { tag: "@native" },
      async ({ page, isMobile, platform }) => {
        test.skip(!isMobile, "only a phone turns");
        await page.setViewportSize(upright);
        await setTextScale(page, scale);
        await openBook(page);
        await openJumpList(page);

        for (const screen of [turned, upright]) {
          await page.setViewportSize(screen);
          const list =
            platform === "ios" || platform === "android"
              ? page.getByRole("dialog", { name: "Jump to a book" })
              : jumpList(page);
          await expect(list).toBeVisible();
          await expect(list.getByRole("link")).toHaveCount(7);
        }
      },
    );
  }
}

test("opens Jump to a book from the book's name, the book being read marked in the list", async ({
  page,
}) => {
  await openBook(page);

  const list = await openJumpList(page);

  await expect(list).toContainText(`${BOOK_SERIES_TITLE} · 8 books`);
  await expect(list.getByRole("link")).toHaveCount(7);
  const current = list.getByRole("link", { name: new RegExp(BOOK_TITLE) });
  await expect(current).toHaveAttribute("aria-current", "true");
  await expect(current).toContainText("Reading");
  await expect(current).toBeInViewport();
});

test("opens Jump to a book from a title 48px tall", async ({ page }) => {
  test.skip(isWide(page), "wide screens open it from the breadcrumb");
  await openBook(page);

  const title = await boxOf(jumpTrigger(page));

  expect(title.height).toBeGreaterThanOrEqual(PHONE_TITLE_TRIGGER_PX);
});

test("draws the breadcrumb's book name 32px tall as the desktop board does", async ({
  page,
}) => {
  test.skip(!isWide(page), "narrow screens open it from the title");
  await openBook(page);

  const crumb = await boxOf(
    page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("button", { name: "Jump to a book" }),
  );

  expect(crumb.height).toBe(DESKTOP_CRUMB_TRIGGER_PX);
});

test("names the breadcrumb's book by its title, then Jump to a book", async ({
  page,
}) => {
  test.skip(!isWide(page), "narrow screens open it from the title");
  await openBook(page);

  const crumb = page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button");

  await expect(crumb).toHaveAccessibleName(`${BOOK_TITLE}, Jump to a book`);
});

test("opens and closes the list with G", async ({ page }) => {
  await openBook(page);

  await page.keyboard.press("g");
  await expect(jumpList(page)).toBeVisible();
  await page.keyboard.press("g");

  await expect(jumpList(page)).toBeHidden();
});

test("opens the book picked from the list", async ({ page }) => {
  await openBook(page);
  const list = await openJumpList(page);

  await list.getByRole("link", { name: PICKED.title }).click();

  await expect(page).toHaveURL(new RegExp(`/read/${PICKED.id}$`));
});

test("greys out a book whose file is missing and says why", async ({
  page,
}) => {
  await openBook(page);
  const list = await openJumpList(page);

  const missing = list.getByRole("listitem").filter({
    hasText: MISSING.title,
  });

  await expect(missing).toContainText("File missing: moved or deleted");
  await expect(missing.getByRole("link")).toHaveCount(0);
});

test("shows only the unread or bookmarked books when asked", async ({
  page,
}) => {
  await openBook(page);
  const list = await openJumpList(page);

  await list.getByRole("radio", { name: "Bookmarked" }).click();

  await expect(list.getByRole("listitem")).toHaveCount(1);
  await list.getByRole("radio", { name: "Unread" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(7);
});

test.describe("undoing a mark with Jump to a book open", () => {
  const before = bookAt(3, { reading: { state: "started", page: 12 } });
  let marked: boolean;
  test.use({
    backend: {
      ...shelfOf(EIGHT_BOOKS),
      openBook: (id) => ({
        ...readerBook(NOT_STARTED),
        id,
        title: id === before.id ? before.title : BOOK_TITLE,
      }),
      seriesBooks: () => ({
        books: EIGHT_BOOKS.map((book) =>
          book.id === before.id
            ? {
                ...before,
                reading: marked ? { state: "read" } : before.reading,
              }
            : book,
        ),
        next: null,
      }),
      markBooksUndoable: () => {
        marked = true;
        return 1;
      },
      undoLibraryChange: () => {
        marked = false;
        return "restored";
      },
    },
  });

  test("refreshes the Unread filter and restores the prior page after moving to another book", async ({
    page,
  }) => {
    test.skip(
      !isWide(page),
      "the desktop jump panel keeps the Undo button reachable",
    );
    marked = false;
    await servePages(page);
    await page.goto(`/read/${before.id}`);
    await pressControl(page.getByRole("button", { name: READER_MORE }));
    await panelAtRest(page);
    await page.getByRole("menuitem", { name: "Mark read" }).click();
    const from = await openJumpList(page);
    await from.getByRole("link", { name: new RegExp(BOOK_TITLE, "u") }).click();
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`, "u"));

    const list = await openJumpList(page);
    await list.getByRole("radio", { name: "Unread" }).click();
    const restored = list.getByRole("link", {
      name: new RegExp(before.title, "u"),
    });
    await expect(restored).toHaveCount(0);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => marked).toBe(false);
    await emitFakeEvent(page, "library-changed");

    await expect(restored).toContainText("Page 12");
  });
});

test("keeps the shown books' segments as wide as they were as the choice changes", async ({
  page,
}) => {
  await openBook(page);
  const list = await openJumpList(page);
  const segments = list.getByRole("radio");
  const spansOf = async () =>
    (await Promise.all((await segments.all()).map(boxOf))).map(
      ({ x, width }) => ({ x, width }),
    );

  const segmentsBefore = await spansOf();
  for (const name of ["Bookmarked", "Unread", "All"]) {
    const segment = list.getByRole("radio", { name });
    await segment.click();
    await expect(segment).toBeChecked();
    expect(await spansOf()).toEqual(segmentsBefore);
  }
});

test("closes the list with Escape before leaving the book", async ({
  page,
}) => {
  test.skip(!isWide(page), "phones close the drawer like any sheet");
  await openBook(page);
  await openJumpList(page);

  await page.keyboard.press("Escape");

  await expect(jumpList(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
});

test("lists Jump to a book among the keyboard shortcuts", async ({ page }) => {
  await openBook(page);

  await page.keyboard.press("Shift+?");

  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toContainText("Jump to a book, or close it");
  await expect(sheet).toContainText("In a text field, letters type");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the list has no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openBook(page);
    await openJumpList(page);

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });
}

for (const platform of ["android", "linux"] as const) {
  test.describe(`on ${platform}`, () => {
    test.use({
      backend: {
        ...shelfOf(EIGHT_BOOKS),
        appInfo: () => fakeAppInfo(platform),
      },
    });
    testOnlyInItsWebview(platform);

    test("sets every book's title in medium type, or the row's own on Android, as the designs do", async ({
      page,
    }) => {
      await openBook(page);
      const isOnAndroid = platform === "android";

      const list = await openJumpList(
        page,
        isWide(page) || (isOnAndroid && isTabletSized(page)),
      );

      for (const book of EIGHT_BOOKS) {
        await expect(list.getByText(book.title, { exact: true })).toHaveCSS(
          "font-weight",
          isOnAndroid ? "400" : "500",
        );
      }
    });
  });
}

test.describe("after picking a book", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...shelfOf(EIGHT_BOOKS),
      openBook: (id) => {
        const picked = EIGHT_BOOKS.find((book) => book.id === id);
        const opened = readerBook(
          id === PICKED.id
            ? { reading: { state: "started", page: 14 }, startPage: 13 }
            : NOT_STARTED,
        );
        return { ...opened, id, title: picked?.title ?? BOOK_TITLE };
      },
    },
  });

  function toast(page: Page, opening: string): Locator {
    return page
      .getByRole("region", { name: "Notifications F6" })
      .getByRole("listitem")
      .filter({ hasText: opening });
  }

  test("opens the book list without a passive page count and keeps its links", async ({
    page,
    platform,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ showsPageCount: false }),
      );
    });
    await openBook(page);
    const slider = page.getByRole("slider", { name: "Page" });
    const title = jumpTrigger(page);

    if (platform === "android" || platform === "ios") {
      await expect(title).toHaveAccessibleName(
        `${BOOK_SERIES_TITLE} ${BOOK_TITLE}, Jump to a book`,
      );
    }
    const list = await openJumpList(page);
    const current = list.getByRole("link", { name: new RegExp(BOOK_TITLE) });

    await expect(current).toHaveAttribute("aria-current", "true");
    await expect(current).toContainText("Started");
    await expect(current).not.toContainText("Page 1 of 30");
    const picked = list.getByRole("link", { name: new RegExp(PICKED.title) });
    await expect(picked).toContainText("30 pages");
    await page.keyboard.press("Escape");
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 1 of 30");

    await openJumpList(page);
    await picked.click();
    await expect(page).toHaveURL(new RegExp(`/read/${PICKED.id}$`));
    await expect(slider).toHaveAttribute("aria-valuetext", "Page 14 of 30");
  });

  test("says it's back on the book's saved page, naming the book, with Start over", async ({
    page,
    platform,
  }) => {
    await openBook(page);
    const list = await openJumpList(page);

    await list.getByRole("link", { name: PICKED.title }).click();

    const shown = toast(page, `Back on page 14 of ${String(PAGES)}`);
    if (platform === "ios" || platform === "android") {
      await expect(
        page.getByRole("img", { name: "Page 14", exact: true }),
      ).toBeVisible();
      await expect(shown).toHaveCount(0);
      return;
    }
    await expect(shown).toContainText(PICKED.title);
    await expect(
      shown.getByRole("button", { name: "Start over" }),
    ).toBeVisible();
  });

  test("says it's starting a book never opened, with nothing to start over", async ({
    page,
    platform,
  }) => {
    await openBook(page);
    const list = await openJumpList(page);
    await list.getByRole("link", { name: UNREAD.title }).click();

    const shown = toast(page, `Starting ${UNREAD.title}`);
    if (platform === "android") {
      await expect(
        page.getByRole("img", { name: "Page 1", exact: true }),
      ).toBeVisible();
      await expect(shown).toHaveCount(0);
      return;
    }
    await expect(shown).toContainText(`Page 1 of ${String(PAGES)}`);
    await expect(shown.getByRole("button", { name: "Start over" })).toHaveCount(
      0,
    );
  });
});

const LONG_SERIES = Array.from({ length: 24 }, (_, index) =>
  bookAt(index, index === 1 ? { reading: { state: "started", page: 1 } } : {}),
);

test.describe("a long series", () => {
  test.use({ backend: shelfOf(LONG_SERIES) });

  test("offers Find a book, and keeps G typing in it", async ({ page }) => {
    await openBook(page);
    const list = await openJumpList(page);
    const find = list.getByRole("searchbox", { name: "Find a book" });

    await find.fill("v2");
    await find.press("g");

    await expect(find).toHaveValue("v2g");
    await expect(jumpList(page)).toBeVisible();
    await find.fill("v2");
    await expect(list.getByRole("listitem")).toHaveCount(5);
  });

  test("clears Find a book with Escape before closing", async ({ page }) => {
    test.skip(!isWide(page), "phones close the drawer like any sheet");
    await openBook(page);
    const list = await openJumpList(page);
    const find = list.getByRole("searchbox", { name: "Find a book" });
    await find.fill("v2");

    await find.press("Escape");

    await expect(find).toHaveValue("");
    await expect(jumpList(page)).toBeVisible();
    await find.press("Escape");
    await expect(jumpList(page)).toBeHidden();
  });
});

test.describe("a long series on a phone", { tag: "@native" }, () => {
  test.use({ backend: shelfOf(LONG_SERIES) });

  test("draws Find a book as the phone's own filled search field", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const list = await openJumpList(page);

    const field = list.locator("[data-slot=input-group]");

    await expect(field).toHaveCSS("border-top-width", "0px");
    await expect(field).toHaveCSS(
      "background-color",
      await tokenColour(page, "--input-group-fill", "dark"),
    );
  });
});

const CURRENT_LAST = [
  ...Array.from({ length: 38 }, (_, index) => bookAt(index + 2)),
  bookAt(1, { reading: { state: "started", page: 1 } }),
];

test.describe("a long series read to its end", { tag: "@native" }, () => {
  test.use({ backend: shelfOf(CURRENT_LAST) });

  test("opens the list on the book being read", async ({ page }) => {
    await openBook(page);

    const list = await openJumpList(page);

    await expect(list.locator("[aria-current='true']")).toBeInViewport();
  });
});

test.describe(
  "a long series read to its end on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: shelfOf(CURRENT_LAST) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's sheet");
    });

    test("keeps Find a book and Show above the list, which opens on the book being read", async ({
      page,
    }) => {
      await openBook(page);
      const sheet = await openJumpList(page);
      const find = sheet.getByRole("searchbox", { name: "Find a book" });
      const show = sheet.getByRole("radiogroup", { name: "Show" });
      const list = sheet.getByRole("list");

      await expect(sheet.locator("[aria-current='true']")).toBeInViewport();
      await expect(find).toBeInViewport({ ratio: 1 });
      await expect(show).toBeInViewport({ ratio: 1 });
      expect((await boxOf(list)).y).toBeGreaterThanOrEqual(
        (await boxOf(show)).y + (await boxOf(show)).height,
      );
      const field = await boxOf(sheet.locator("[data-slot=input-group]"));
      expect(Math.round((await boxOf(show)).y - (field.y + field.height))).toBe(
        ANDROID_FIND_TO_SHOW,
      );
      expect(
        await list.evaluate((element) => element.scrollTop),
      ).toBeGreaterThan(0);
    });

    test("brings the first match into view when Find a book narrows the list", async ({
      page,
    }) => {
      await openBook(page);
      const sheet = await openJumpList(page);

      await sheet.getByRole("searchbox", { name: "Find a book" }).fill("v1");

      const first = sheet.getByRole("listitem").first();
      await expect(first).toContainText(`${BOOK_SERIES_TITLE} v10`);
      await expect(first).toBeInViewport();
    });

    test("brings the first book into view when Show changes", async ({
      page,
    }) => {
      await openBook(page);
      const sheet = await openJumpList(page);

      await sheet
        .getByRole("radiogroup", { name: "Show" })
        .getByRole("radio", { name: "Unread" })
        .click();

      await expect(sheet.getByRole("listitem").first()).toBeInViewport();
    });

    test("brings the first book into view when the order turns round", async ({
      page,
    }) => {
      await openBook(page);
      const sheet = await openJumpList(page);

      await sheet.getByRole("button", { name: /^Sort/ }).click();

      await expect(sheet.getByRole("listitem").first()).toBeInViewport();
    });
  },
);

test.describe("a long series on an Android phone", { tag: "@native" }, () => {
  test.use({ backend: shelfOf(LONG_SERIES) });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone's sheet");
  });

  test("heads the sheet 48px below its top and draws Find a book 56px tall and round, as the board does", async ({
    page,
  }) => {
    await openBook(page);
    const sheet = await openJumpList(page);
    const top = (await boxOf(sheet)).y;

    const title = await boxOf(
      sheet.getByRole("heading", { name: "Jump to a book" }),
    );
    const field = sheet.locator("[data-slot=input-group]");

    const subtitle = await boxOf(
      sheet.getByText(/books$/, { exact: false }).first(),
    );
    expect(Math.round(title.y - top)).toBe(ANDROID_TITLE_BELOW_TOP);
    expect(
      Math.round((await boxOf(field)).y - (subtitle.y + subtitle.height)),
    ).toBe(ANDROID_FIND_BELOW_HEADER);
    expect(Math.round((await boxOf(field)).height)).toBe(ANDROID_FIND_HEIGHT);
    expect(
      await field.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
      ),
    ).toBeGreaterThanOrEqual(ANDROID_FIND_HEIGHT / 2);
    expect(
      Math.round(
        (await boxOf(field.locator("svg, [data-icon]").first())).width,
      ),
    ).toBe(ANDROID_FIND_ICON);
  });
});

test.describe("on an iPhone with a long series name", () => {
  const LONG_SERIES_TITLE =
    "Sample_Series_Scanned_From_The_Collectors_Edition_Box_Set_Volumes_01_To_24";

  test.use({
    backend: {
      ...shelfOf(EIGHT_BOOKS),
      appInfo: () => fakeAppInfo("ios"),
      openBook: () => ({
        ...readerBook(NOT_STARTED),
        seriesTitle: LONG_SERIES_TITLE,
      }),
    },
  });
  testOnlyInItsWebview("ios");

  test("leaves the title room to tap beside a back circle the size of a bar button", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "phones squeeze the title",
    );
    await openBook(page);
    const header = page.locator("main > header");

    const title = await boxOf(jumpTrigger(page));
    const back = await boxOf(
      header.getByRole("link", { name: `Back to ${LONG_SERIES_TITLE}` }),
    );

    expect(title.width).toBeGreaterThanOrEqual(IOS_TOUCH_TARGET_PX);
    expect(title.height).toBeGreaterThanOrEqual(IOS_TOUCH_TARGET_PX);
    expect(back.width).toBe(IOS_TOUCH_TARGET_PX);
  });
});

for (const { held, size } of [
  { held: "upright", size: IPAD_UPRIGHT },
  { held: "on its side", size: IPAD_ON_ITS_SIDE },
]) {
  for (const language of ["en", "en-XA"]) {
    test.describe(`with the largest text on an iPad ${held} in ${language}`, () => {
      test.use({
        viewport: size,
        screen: size,
        backend: {
          ...shelfOf(EIGHT_BOOKS),
          appInfo: () => fakeAppInfo("ios"),
        },
      });
      testOnlyInItsWebview("ios");

      test("keeps Show and Sort in one row and Sort in reach", async ({
        page,
      }) => {
        await page.addInitScript((chosen) => {
          window.localStorage.setItem("omnileaf.language", chosen);
        }, language);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openBook(page);
        await page.keyboard.press("g");
        const sheet = page.getByRole(
          size.width >= EXPANDED_MIN_WIDTH ? "complementary" : "dialog",
        );
        const sort = sheet.locator("button", {
          has: page.locator("[data-icon='arrow-down-up']"),
        });
        await expect(sort).toBeVisible();
        await settle(sheet);
        const show = sheet
          .getByRole("radiogroup")
          .or(sheet.locator("button[aria-haspopup=menu]"));

        const [showBox, sortBox] = [await boxOf(show), await boxOf(sort)];
        expect(sortBox.y + sortBox.height / 2).toBeCloseTo(
          showBox.y + showBox.height / 2,
          0,
        );

        await sort.click();
        const panel = await boxOf(sheet);
        const reached = await boxOf(sort);
        expect(reached.x).toBeGreaterThanOrEqual(panel.x);
        expect(reached.x + reached.width).toBeLessThanOrEqual(
          panel.x + panel.width,
        );
        await expect(sheet.getByRole("listitem").first()).toContainText(
          LAST.title,
        );
      });
    });
  }
}

test.describe("Jump to a book on a phone", { tag: "@native" }, () => {
  const READER_THEME = "dark";
  const IOS_LARGE_SHEET_SHARE = 0.92;
  const ANDROID_SHEET_TOP_GAP_PX = 80;
  const ANDROID_SHEET_START_PX = 16;
  const ANDROID_CALLOUT = { size: "14px", leading: "20px" };
  const CLEAR = "rgba(0, 0, 0, 0)";
  const REPAINTED = "rgb(255, 0, 0)";
  const PSEUDO_SHOW = "Šĥöŵ";
  const PSEUDO_SORT = "Šöŕţ";
  const PSEUDO_IN_ORDER = "Íñ öŕðéŕ";
  const PSEUDO_BOOKMARKED = "Ɓööķɱáŕķéð";

  async function openJumpListAtLargestText(page: Page): Promise<Locator> {
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openBook(page);
    await page.keyboard.press("g");
    const sheet = page.getByRole("dialog");
    await settle(sheet);
    return sheet;
  }

  test("opens as a large sheet headed by its title, the series and Done", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const bar = await boxOf(page.locator("main > header"));

    const sheet = await openJumpList(page);
    const { height } = viewportOf(page);
    const title = sheet.getByRole("heading", { name: "Jump to a book" });
    const done = sheet.getByRole("button", { name: "Done" });
    const drawn = await boxOf(sheet);
    const titleBox = await boxOf(title);

    expect(drawn.height).toBeCloseTo(
      platform === "ios"
        ? height * IOS_LARGE_SHEET_SHARE
        : height - ANDROID_SHEET_TOP_GAP_PX,
      0,
    );
    await expect(sheet).toContainText(`${BOOK_SERIES_TITLE} · 8 books`);
    if (platform === "ios") {
      expect(titleBox.x + titleBox.width / 2).toBeCloseTo(
        drawn.x + drawn.width / 2,
        0,
      );
    } else {
      expect(drawn.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      expect(titleBox.x - drawn.x).toBe(ANDROID_SHEET_START_PX);
      const subtitle = sheet.getByText(`${BOOK_SERIES_TITLE} · 8 books`);
      await expect(subtitle).toHaveCSS("font-size", ANDROID_CALLOUT.size);
      await expect(subtitle).toHaveCSS("line-height", ANDROID_CALLOUT.leading);
    }
    await done.click();
    await expect(sheet).toBeHidden();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`grounds the iPhone's sheet in the grouped colour under its rows in the ${theme} theme`, async ({
      page,
      platform,
    }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }
      await page.emulateMedia({ colorScheme: theme });
      await page.addInitScript(
        (look) => {
          localStorage.setItem("omnileaf.readerSettings.all", look);
        },
        JSON.stringify({ controls: "matchApp" }),
      );
      await openBook(page);

      await page.keyboard.press("g");
      const sheet = page.getByRole("dialog", { name: "Jump to a book" });
      await settle(sheet);

      const ground = await sheet.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      );
      const rows = await sheet
        .getByRole("list")
        .evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(ground).not.toBe(rows);
      expect(ground).toBe(
        await tokenColour(page, "--native-color-grouped-sheet", theme),
      );
    });
  }

  test("chooses the books shown on the phone's segmented control and sorts from an icon button", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const sheet = await openJumpList(page);

    const show = sheet.getByRole("radiogroup", { name: "Show" });
    const sort = sheet.getByRole("button", { name: /^Sort/ });
    const sortBox = await boxOf(sort);

    await expect(show.getByRole("radio")).toHaveCount(3);
    expect(sortBox.width).toBe(sortBox.height);
    await sort.click();
    await expect(sheet.getByRole("listitem").first()).toContainText(LAST.title);
    await show.getByRole("radio", { name: "Bookmarked" }).click();
    await expect(show.getByRole("radio", { name: "Bookmarked" })).toBeChecked();
    await expect(sheet.getByRole("listitem")).toHaveCount(1);
  });

  test("marks the book being read in the phone's own way and checks the books read", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const sheet = await openJumpList(page);

    const current = sheet.getByRole("link", { name: new RegExp(BOOK_TITLE) });
    const read = sheet.getByRole("link", { name: READ.title });

    await expect(current).toHaveCSS(
      "background-color",
      platform === "ios"
        ? CLEAR
        : await tokenColour(page, "--native-color-jump-current", READER_THEME),
    );
    await expect(current.getByText(BOOK_TITLE, { exact: true })).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-jump-current", READER_THEME),
    );
    await expect(read.locator("[data-icon='check']")).toHaveCount(1);
  });

  test("keeps a read book's title in full ink and sets a started book's short bar at the row's end on an iPhone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the iPhone's sheet");
    await openBook(page);
    const sheet = await openJumpList(page);
    const titleOf = (book: WireBook) =>
      sheet
        .getByRole("listitem")
        .getByText(book.title, { exact: true })
        .evaluate((title) => getComputedStyle(title).color);

    expect(await titleOf(READ)).toBe(await titleOf(UNREAD));
    const current = sheet.getByRole("link", { name: new RegExp(BOOK_TITLE) });
    await expect(current.getByText(BOOK_TITLE, { exact: true })).toHaveCSS(
      "font-weight",
      "600",
    );
    const row = await boxOf(current);
    const bar = await boxOf(current.locator("[role='progressbar']"));
    expect(bar.width).toBeCloseTo(IOS_ROW_BAR_PX, 0);
    expect(row.x + row.width - (bar.x + bar.width)).toBeCloseTo(
      IOS_ROW_END_PX,
      0,
    );
    expect(bar.y + bar.height / 2).toBeCloseTo(row.y + row.height / 2, 0);
    await expect(sheet.locator("[data-icon='bookmark']")).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-on-jump-current", READER_THEME),
    );
  });

  test("dims a missing book's title but keeps why readable, fills the bookmark and draws Sort in the muted colour on an Android phone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "the Android phone's sheet");
    await openBook(page);
    const sheet = await openJumpList(page);

    const missing = sheet
      .getByRole("listitem")
      .filter({ hasText: MISSING.title })
      .locator("> *");
    const bookmark = sheet.locator("[data-icon='bookmark']");
    const sort = sheet.getByRole("button", { name: /^Sort/ });

    await expect(missing).toHaveCSS("opacity", "1");
    await expect(missing.getByText(MISSING.title, { exact: true })).toHaveCSS(
      "opacity",
      "0.38",
    );
    await expect(missing.getByText("File missing: moved or deleted")).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(bookmark).toHaveAttribute("data-filled", "");
    const readLine = sheet
      .getByRole("link", { name: READ.title })
      .locator("[data-slot=item-description]");
    await expect(sort).toHaveCSS(
      "color",
      await readLine.evaluate((element) => getComputedStyle(element).color),
    );
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("keeps the phone's current book in its own colours when the tab pill changes", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const sheet = await openJumpList(page);
    const current = sheet.getByRole("link", { name: new RegExp(BOOK_TITLE) });
    const title = current.getByText(BOOK_TITLE, { exact: true });
    const ground = await current.evaluate(
      (row) => getComputedStyle(row).backgroundColor,
    );
    const ink = await title.evaluate((text) => getComputedStyle(text).color);

    await page.addStyleTag({
      content: `* { --native-color-tab-pill: ${REPAINTED} !important; --native-color-on-tab-pill: ${REPAINTED} !important; }`,
    });
    await settle(sheet);

    await expect(title).toHaveCSS("color", ink);
    if (platform === "android") {
      await expect(current).toHaveCSS("background-color", ground);
    }
  });

  test("keeps the unread part of the Android phone's current book's progress apart from its row, as the board draws it", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const sheet = await openJumpList(page);
    const current = sheet.getByRole("link", { name: new RegExp(BOOK_TITLE) });
    const unread = current
      .locator("[role='progressbar']")
      .locator("> :last-child");

    const row = await current.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    const rest = await unread.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );

    expect(rest).not.toBe(row);
    expect(rest).toBe(
      await tokenColour(
        page,
        "--native-color-jump-current-progress-rest",
        READER_THEME,
      ),
    );
  });

  test("gives a book whose file is missing no pressed look", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const sheet = await openJumpList(page);
    const missing = sheet
      .getByRole("listitem")
      .filter({ hasText: MISSING.title })
      .locator("> *");
    const box = await boxOf(missing);

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();

    await expect(missing).toHaveCSS("background-color", CLEAR);
    await page.mouse.up();
  });

  test("keeps the sheet's tools on screen at the largest text in a longer language", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    const sheet = await openJumpListAtLargestText(page);

    const spilling = await sheet.evaluate((found) =>
      [...found.querySelectorAll("*")]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const isShown = getComputedStyle(element).visibility !== "hidden";
          return (
            isShown && box.width > 0 && (box.left < 0 || box.right > innerWidth)
          );
        })
        .map((element) => element.outerHTML.slice(0, 80)),
    );

    expect(spilling).toEqual([]);
  });

  test("turns the iPhone's Show into a pop-up button beside Sort, which gets its word, once the segments stop fitting", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    const sheet = await openJumpListAtLargestText(page);

    const show = sheet.getByRole("button", { name: new RegExp(PSEUDO_SHOW) });
    const sort = sheet.getByRole("button", { name: new RegExp(PSEUDO_SORT) });

    await expect(sheet.getByRole("radiogroup")).toHaveCount(0);
    await expect(sort).toContainText(PSEUDO_IN_ORDER);
    await expect(show).toHaveAttribute("aria-haspopup", "menu");
    await show.click();
    await page
      .getByRole("menuitemradio", { name: new RegExp(PSEUDO_BOOKMARKED) })
      .click();
    await expect(sheet.getByRole("listitem")).toHaveCount(1);
  });

  test("gives the Android phone's Show its own row and Sort its word once the segments stop fitting", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    const sheet = await openJumpListAtLargestText(page);

    const show = await boxOf(sheet.getByRole("radiogroup"));
    const sort = sheet.getByRole("button", { name: new RegExp(PSEUDO_SORT) });

    await expect(sort).toContainText(PSEUDO_IN_ORDER);
    expect((await boxOf(sort)).y).toBeGreaterThanOrEqual(show.y + show.height);
  });

  for (const textZoom of [130, 100]) {
    test.describe(`at Android's font size ${String(textZoom)}%`, () => {
      const COLUMNS = 2;
      const COLUMN_GAP = 8;

      test.use({
        backend: {
          ...shelfOf(EIGHT_BOOKS),
          watchSystemFontScale: async (channel) => {
            await channel.send(textZoom);
            return null;
          },
        },
      });

      test(
        textZoom === 130
          ? "gives the Android phone's Show its own row and Sort its word in the row's first half"
          : "keeps the Android phone's Sort an icon beside Show",
        async ({ page, platform }) => {
          test.skip(platform !== "android", "Android's font size");
          await openBook(page);
          await expect(page.locator("html")).toHaveCSS(
            "--shown-text-scale",
            String(textZoom / 100),
          );
          await page.addStyleTag({
            content: `html { text-size-adjust: ${String(textZoom)}%; }`,
          });
          const sheet = await openJumpList(page);

          const show = await boxOf(sheet.getByRole("radiogroup"));
          const sort = sheet.getByRole("button", { name: /^Sort/ });
          const sortBox = await boxOf(sort);

          if (textZoom === 130) {
            await expect(sort).toContainText("In order");
            expect(sortBox.y).toBeGreaterThanOrEqual(show.y + show.height);
            expect(sortBox.x).toBe(show.x);
            expect(sortBox.width).toBeCloseTo(
              (show.width - COLUMN_GAP) / COLUMNS,
              0,
            );
          } else {
            await expect(sort).not.toContainText("In order");
            expect(sortBox.y).toBe(show.y);
            expect(sortBox.width).toBe(sortBox.height);
          }
        },
      );
    });
  }

  test("keeps the sheet's own header and toggle buttons on a tablet", async ({
    page,
    platform,
  }) => {
    test.skip(
      platform === "android" || platform === "ios",
      "an Android tablet lists the books in a panel, an iPad in the iPhone's sheet",
    );
    await page.setViewportSize({ width: 820, height: 1180 });
    await openBook(page);
    const sheet = await openJumpList(page);

    await expect(sheet.getByRole("group", { name: "Show" })).toBeVisible();
    await expect(sheet.locator(".lucide-list, [data-icon=list]")).toBeVisible();
    await expect(
      sheet.getByRole("heading", { name: "Jump to a book" }),
    ).toHaveCSS("text-align", "start");
    await expect(sheet.getByRole("radiogroup", { name: "Show" })).toHaveCount(
      0,
    );
  });

  test("heads an iPad's sheet as the iPhone's, over the same choices", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the iPad's sheet");
    await page.setViewportSize({ width: 820, height: 1180 });
    await openBook(page);
    const sheet = await openJumpList(page);

    await expect(sheet.getByRole("radiogroup", { name: "Show" })).toBeVisible();
    await expect(sheet.locator(".lucide-list")).toHaveCount(0);
    await expect(
      sheet.getByRole("heading", { name: "Jump to a book" }),
    ).toHaveCSS("text-align", "center");
  });

  test("keeps an iPad's sheet as wide as its settings, in the middle of an upright screen", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the iPad's sheet");
    await page.setViewportSize(IPAD_UPRIGHT);
    await openBook(page);
    const sheet = await boxOf(await openJumpList(page));

    expect(sheet.width).toBe(IPAD_SHEET_WIDTH);
    expect(sheet.x + sheet.width / 2).toBeCloseTo(IPAD_UPRIGHT.width / 2, 0);
  });
});
