import type { Locator, Page, Route } from "@playwright/test";

import { fakeProtocolRoute } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  openFakeApp,
  settle,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  NEXT_BOOK,
  NOT_STARTED,
  pageIndexOf,
  readerBook,
  READER_MORE,
  withBookmarkReceipts,
} from "./reader-book.ts";

const WIDE = { width: 1001, height: 700 };
const CONTROLS_RESIZE_MS = 150;
const NOTE = "Look at the skyline";
const PORTRAIT = { width: 500, height: 700 };

function serveImage(route: Route, size: typeof WIDE): Promise<void> {
  return route.fulfill({
    contentType: "image/svg+xml",
    body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size.width)}" height="${String(size.height)}"><rect width="100%" height="100%" fill="blue"/></svg>`,
  });
}

function readWideBook(pageCount: number): ReturnType<typeof readerBook> {
  const book = readerBook(NOT_STARTED, pageCount);
  return {
    ...book,
    readingDirection: "leftToRight",
    pages: book.pages.map((entry) => ({ ...entry, size: WIDE })),
  };
}

async function beginSwipe(
  page: Page,
  direction: -1 | 1,
  touch: boolean,
): Promise<{ finish: () => Promise<void> }> {
  const box = await boxOf(page.locator("[data-tap-zones]"));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (touch && page.context().browser()?.browserType().name() === "chromium") {
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (const fraction of [0.05, 0.1, 0.15, 0.2, 0.25]) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + direction * box.width * fraction, y }],
      });
    }
    return {
      finish: async () => {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await session.detach();
      },
    };
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (direction * box.width) / 4, y, { steps: 5 });
  return { finish: () => page.mouse.up() };
}

/** Waits for the menu to take the focus, since a key pressed before that turns the page instead. */
async function openSplitWithKeys(page: Page): Promise<void> {
  await page.getByRole("button", { name: READER_MORE }).press("Enter");
  const choice = page.getByRole("menuitem", { name: "Split spread" });
  await expect(choice).toBeVisible();
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(choice).toBeFocused();
  await page.keyboard.press("Enter");
}

/** Opens More and waits for its sheet to stop rising, since a row that moves between the press and the release loses the click. */
async function openMore(page: Page): Promise<void> {
  await page.getByRole("button", { name: READER_MORE }).click();
  await settle(
    page
      .getByRole("dialog", { name: BOOK_TITLE })
      .or(page.getByRole("menu"))
      .first(),
  );
}

async function openSplit(page: Page): Promise<void> {
  await openMore(page);
  await page.getByText("Split spread", { exact: true }).click();
  await expect(page.getByRole("menu", { includeHidden: true })).toHaveCount(0);
  await expect(page.getByRole("dialog", { includeHidden: true })).toHaveCount(
    0,
  );
}

async function showControls(page: Page): Promise<void> {
  const reveal = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await reveal.isVisible()) await page.keyboard.press("m");
}

async function openSettings(page: Page): Promise<void> {
  await showControls(page);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await panelAtRest(page);
}

async function chooseFit(page: Page, choice: "Home" | "End"): Promise<void> {
  await openSettings(page);
  const fit = page.getByRole("combobox", { name: "Fit page to", exact: true });
  await fit.press("Enter");
  await expect(
    page.getByRole("listbox", { name: "Fit page to" }),
  ).toBeVisible();
  await page.keyboard.press(choice);
  await page.keyboard.press("Enter");
  await expect(fit).toHaveText(choice === "End" ? "Original size" : "Screen");
  await page.keyboard.press("Escape");
  await expect(fit).toHaveCount(0);
}

async function lockProgress(page: Page): Promise<void> {
  await openSettings(page);
  const lock = page.getByRole("switch", { name: "Lock progress" });
  await lock.press("Space");
  await expect(lock).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(lock).toHaveCount(0);
}

/** Waits until the page is laid out for the room it has, since the room changes size a moment before the page when the controls come or go. */
async function fitsItsRoom(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.locator("[data-shown-page]").evaluate((room) => {
        const shown = room.querySelector('[data-turns="0"]');
        return (
          shown !== null &&
          Number.parseFloat(getComputedStyle(shown).minHeight) ===
            room.clientHeight
        );
      }),
    )
    .toBe(true);
}

async function expectZoomAt(
  page: Page,
  image: Locator,
  heightShare: number,
  {
    visible = image.locator(".."),
    clickDelay = 0,
  }: { visible?: Locator; clickDelay?: number } = {},
): Promise<void> {
  await fitsItsRoom(page);
  const artwork = await boxOf(image);
  const frame = await boxOf(visible);
  const point = {
    x: frame.x + frame.width / 2,
    y: frame.y + frame.height * heightShare,
  };
  const sourceX = (point.x - artwork.x) / artwork.width;
  const sourceY = (point.y - artwork.y) / artwork.height;
  await page.mouse.dblclick(point.x, point.y, { delay: clickDelay });
  await expect(image).toHaveCSS("position", "relative");
  await expect(page.getByText(/^200%/u)).toBeVisible();
  await expect
    .poll(async () => {
      const room = await boxOf(page.locator("[data-shown-page]"));
      const zoomed = await boxOf(image);
      const scale = Math.min(
        zoomed.width / WIDE.width,
        zoomed.height / WIDE.height,
      );
      const width = WIDE.width * scale;
      const height = WIDE.height * scale;
      const wantedX = point.x - sourceX * width - (zoomed.width - width) / 2;
      const wantedY = point.y - sourceY * height - (zoomed.height - height) / 2;
      const x =
        zoomed.width <= room.width
          ? room.x + (room.width - zoomed.width) / 2
          : Math.min(
              room.x,
              Math.max(room.x + room.width - zoomed.width, wantedX),
            );
      const y =
        zoomed.height <= room.height
          ? room.y + (room.height - zoomed.height) / 2
          : Math.min(
              room.y,
              Math.max(room.y + room.height - zoomed.height, wantedY),
            );
      return Math.max(Math.abs(zoomed.x - x), Math.abs(zoomed.y - y));
    })
    .toBeLessThan(2);
  await page.keyboard.press("Control+0");
}

for (const reversed of [false, true]) {
  test(`splits a wide scan in ${reversed ? "RTL" : "LTR"} reading order`, async ({
    context,
  }, info) => {
    const shown: number[] = [];
    const analysed: string[] = [];
    const bookmarks: unknown[] = [];
    const backend = withBookmarkReceipts({
      ...DEFAULT_BACKEND,
      bookmarkPages: (book, pages, marked) => {
        bookmarks.push([book, pages, marked]);
        return null;
      },
    });
    const page = await openFakeApp(context, {
      ...backend,
      openBook: () => {
        const book = readerBook(NOT_STARTED, 3);
        return {
          ...book,
          bookmarkedPages: [0],
          readingDirection: reversed ? "rightToLeft" : "leftToRight",
          pages: book.pages.map((entry, index) => ({
            ...entry,
            size: index === 2 ? PORTRAIT : WIDE,
          })),
        };
      },
      pagePanels: ({ path }) => {
        analysed.push(path);
        return null;
      },
      pageShown: (_, index) => {
        shown.push(index);
        return null;
      },
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route(fakeProtocolRoute("omni"), async (route) => {
      const size = pageIndexOf(route.request().url()) === 1 ? PORTRAIT : WIDE;
      await route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size.width)}" height="${String(size.height)}"><rect width="100%" height="100%" fill="blue"/></svg>`,
      });
    });
    await page.goto(`/read/${BOOK_ID}`);
    const first = page.getByRole("img", { name: "Page 1", exact: true });
    await expect(first).toBeVisible();
    const source = await first.getAttribute("src");
    const before = [...shown];
    if (info.project.use.hasTouch) await openSplit(page);
    else await openSplitWithKeys(page);

    const bar = page.getByRole("group", { name: "Split spread" });
    const status = bar.getByRole("status");
    const forward = reversed ? "ArrowLeft" : "ArrowRight";
    const back = reversed ? "ArrowRight" : "ArrowLeft";
    async function expectHalf(index: number, right: boolean): Promise<void> {
      await expect(status).toHaveText(`Half ${String(index)} of 2`);
      await expect(first).toHaveAttribute("src", source ?? "");
      const geometry = await first.evaluate((image) => {
        const frame = image.parentElement?.getBoundingClientRect();
        const bounds = image.getBoundingClientRect();
        return {
          offset: Math.round(
            (((frame?.left ?? 0) - bounds.left) * 1001) / bounds.width,
          ),
          width: Math.round(((frame?.width ?? 0) * 1001) / bounds.width),
        };
      });
      expect(geometry).toEqual(
        right ? { offset: 500, width: 501 } : { offset: 0, width: 500 },
      );
    }
    await expectHalf(1, reversed);
    await expect(bar.getByRole("button", { name: "Full page" })).toBeFocused();
    const reveal = page.getByRole("button", {
      name: "Show the controls",
      exact: true,
    });
    expect(await reveal.isVisible()).toBe(true);
    await framesPassed(page);
    const resting = await boxOf(first);
    const swipe = await beginSwipe(
      page,
      reversed ? 1 : -1,
      info.project.use.hasTouch === true,
    );
    expect((await boxOf(first)).x).toBeCloseTo(resting.x);
    await swipe.finish();
    await expectHalf(2, !reversed);
    await expect(
      bar.getByRole("button", { name: "Previous half" }),
    ).toBeVisible();
    expect(shown).toEqual(before);
    if (await reveal.isVisible()) await page.keyboard.press("m");
    const bookmark = page.getByRole("button", { name: "Bookmark this page" });
    await expect(bookmark).toHaveAttribute("aria-pressed", "true");
    await bookmark.press("Enter");
    await expect.poll(() => bookmarks).toEqual([[BOOK_ID, [0], false]]);
    const hide = page.getByRole("button", {
      name: "Hide the controls",
      exact: true,
    });
    if (await hide.isVisible()) await page.keyboard.press("m");
    await expect(reveal).toBeVisible();

    await expectZoomAt(page, first, 0.5);
    await expectHalf(2, !reversed);

    await page.keyboard.press(forward);
    await expect(status).toHaveText("No split spread on this page");
    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toHaveCSS("position", "relative");
    await page.keyboard.press(back);
    await expectHalf(2, !reversed);
    await page.keyboard.press(forward);
    await page.keyboard.press(forward);
    await expect(status).toHaveText("Half 1 of 2");
    const last = page.getByRole("img", { name: "Page 3", exact: true });
    await expectZoomAt(page, last, 0.25);
    await expect(status).toHaveText("Half 1 of 2");
    await page.keyboard.press(forward);
    await expect(status).toHaveText("Half 2 of 2");
    await page.keyboard.press(forward);
    await expect(
      page.getByRole("heading", { name: /finished/u }),
    ).toBeVisible();
    await page.keyboard.press(back);
    await expect(status).toHaveText("Half 2 of 2");
    await bar.getByRole("button", { name: "Full page" }).press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: BOOK_TITLE, exact: true }),
    ).toBeFocused();
    await expect(
      page.getByRole("img", { name: "Page 3", exact: true }),
    ).toHaveCSS("position", "relative");
    expect(analysed).toEqual([]);
  });
}

test("shows the whole scan at its original size, then the same half again at Screen", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readWideBook(2),
  });
  await page.route(fakeProtocolRoute("omni"), (route) =>
    serveImage(route, WIDE),
  );
  await page.goto(`/read/${BOOK_ID}`);
  const first = page.getByRole("img", { name: "Page 1", exact: true });
  await expect(first).toBeVisible();
  await openSplit(page);
  const status = page
    .getByRole("group", { name: "Split spread" })
    .getByRole("status");
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("Half 2 of 2");

  await chooseFit(page, "End");
  await expect(status).toHaveText("No split spread on this page");
  await expect(first).not.toHaveAttribute("data-guided-panel");
  await expect
    .poll(async () => {
      const { width, height } = await boxOf(first);
      return { width, height };
    })
    .toEqual(WIDE);
  await expectZoomAt(page, first, 0.5, {
    visible: page.locator("[data-shown-page]"),
    clickDelay: CONTROLS_RESIZE_MS,
  });
  await expect.poll(async () => (await boxOf(first)).width).toBe(WIDE.width);

  await chooseFit(page, "Home");
  await expect(status).toHaveText("Half 2 of 2");
  await expect(first).toHaveAttribute("data-guided-panel", "");

  await chooseFit(page, "End");
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("img", { name: "Page 2", exact: true }),
  ).toBeVisible();
});

test("shares one bookmark and its note between the halves of a page", async ({
  context,
}) => {
  const changes: { pages: number[]; marked: boolean }[] = [];
  const kept = new Set<number>();
  const notes = new Map<number, string>();
  const page = await openFakeApp(
    context,
    withBookmarkReceipts({
      ...DEFAULT_BACKEND,
      openBook: () => ({ ...readWideBook(2), bookmarkedPages: [] }),
      bookmarkPages: (_, pages, marked) => {
        changes.push({ pages, marked });
        for (const index of pages) {
          if (marked) kept.add(index);
          else kept.delete(index);
        }
        return null;
      },
      setBookmarkNote: (_, index, text) => {
        notes.set(index, text);
        return null;
      },
      bookmarkNote: (_, index) =>
        kept.has(index) ? (notes.get(index) ?? null) : null,
    }),
  );
  await page.route(fakeProtocolRoute("omni"), (route) =>
    serveImage(route, WIDE),
  );
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  await openSplit(page);
  const status = page
    .getByRole("group", { name: "Split spread" })
    .getByRole("status");
  const bookmark = page.getByRole("button", { name: "Bookmark this page" });
  const note = page.getByRole("textbox", { name: "Note for page 1" });
  async function openNotes(): Promise<void> {
    await openSettings(page);
    await page
      .getByRole("button", { name: "Bookmark notes", exact: true })
      .click();
  }
  async function closeNotes(): Promise<void> {
    await page.keyboard.press("Escape");
    await expect(note).toHaveCount(0);
  }

  await showControls(page);
  await bookmark.press("Enter");
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await openNotes();
  await note.fill(NOTE);
  await page
    .getByRole("button", { name: "Update bookmark", exact: true })
    .click();
  await expect.poll(() => notes.get(0)).toBe(NOTE);
  await closeNotes();
  await expect(status).toHaveText("Half 1 of 2");

  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("Half 2 of 2");
  await openNotes();
  await expect(note).toHaveValue(NOTE);
  await closeNotes();
  await expect(status).toHaveText("Half 2 of 2");
  await showControls(page);
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await bookmark.press("Enter");
  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Bookmark on page 1 removed" })
    .getByRole("button", { name: "Undo", exact: true })
    .click();
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  expect(changes).toEqual([
    { pages: [0], marked: true },
    { pages: [0], marked: false },
    { pages: [0], marked: true },
  ]);

  await openNotes();
  await expect(note).toHaveValue(NOTE);
});

test("keeps progress still past locked halves and returns to the half it was locked on", async ({
  context,
}) => {
  const reports: string[] = [];
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readWideBook(2),
    readingRestored: (_, index) => {
      reports.push(`restored ${String(index + 1)}`);
      return null;
    },
    pageShown: (_, index) => {
      reports.push(`shown ${String(index + 1)}`);
      return null;
    },
    turnedPastEnd: () => {
      reports.push("past end");
      return null;
    },
  });
  await page.route(fakeProtocolRoute("omni"), (route) =>
    serveImage(route, WIDE),
  );
  await page.goto(`/read/${BOOK_ID}`);
  const first = page.getByRole("img", { name: "Page 1", exact: true });
  const second = page.getByRole("img", { name: "Page 2", exact: true });
  await expect(first).toBeVisible();
  await openSplit(page);
  const status = page
    .getByRole("group", { name: "Split spread" })
    .getByRole("status");
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("Half 2 of 2");
  await lockProgress(page);

  await page.keyboard.press("ArrowRight");
  await expect(second).toBeVisible();
  await expect(status).toHaveText("Half 1 of 2");
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("Half 2 of 2");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Unlock and return" }).click();

  await expect(first).toBeVisible();
  await expect(status).toHaveText("Half 2 of 2");
  expect(reports).toEqual(["restored 1"]);
  await page.keyboard.press("ArrowRight");
  await expect(second).toBeVisible();
  await expect.poll(() => reports).toEqual(["restored 1", "shown 2"]);
});

test("keeps the controls and the page still while the mouse moves on after choosing the mode", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => readWideBook(3),
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(fakeProtocolRoute("omni"), (route) =>
    serveImage(route, WIDE),
  );
  await page.goto(`/read/${BOOK_ID}`);
  const first = page.getByRole("img", { name: "Page 1", exact: true });
  await expect(first).toBeVisible();
  await openMore(page);
  const choice = page.getByText("Split spread", { exact: true });
  await choice.hover();
  const { x, y } = await boxOf(choice);
  async function moveMouse(): Promise<void> {
    for (const step of [1, 2, 3, 4, 5, 6]) {
      await page.mouse.move(x + step * 5, y + step);
      await framesPassed(page);
    }
  }

  await page.mouse.down();
  await page.mouse.up();
  await moveMouse();

  const bar = page.getByRole("group", { name: "Split spread" });
  const reveal = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  const previews = page.getByRole("list", { name: "Nearby pages" });
  await expect(bar.getByRole("button", { name: "Full page" })).toBeFocused();
  expect(await reveal.isVisible()).toBe(true);
  await expect(previews).toHaveCount(0);
  const before = { bar: await boxOf(bar), page: await boxOf(first) };

  await moveMouse();
  expect(await reveal.isVisible()).toBe(true);
  await expect(previews).toHaveCount(0);
  expect({ bar: await boxOf(bar), page: await boxOf(first) }).toEqual(before);
});

test("keeps paired pages whole and can turn past unreadable artwork", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => {
      const book = readerBook({ ...NOT_STARTED, startPage: 1 }, 4);
      return {
        ...book,
        readingDirection: "leftToRight",
        pages: book.pages.map((entry, index) => ({
          ...entry,
          size: index === 3 ? WIDE : PORTRAIT,
        })),
      };
    },
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.readerSettings.all",
      JSON.stringify({ layout: "two" }),
    );
  });
  await page.route(fakeProtocolRoute("omni"), async (route) => {
    if (pageIndexOf(route.request().url()) === 3) {
      await route.fulfill({ status: 404 });
      return;
    }
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="700"><rect width="100%" height="100%" fill="blue"/></svg>',
    });
  });
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 2", exact: true }),
  ).toBeVisible();
  await openSplit(page);
  const bar = page.getByRole("group", { name: "Split spread" });
  for (const number of [2, 3]) {
    await expect(
      page.getByRole("img", { name: `Page ${String(number)}`, exact: true }),
    ).toHaveCSS("position", "relative");
  }
  await expect(bar.getByRole("status")).toHaveText(
    "No split spread on this page",
  );
  await bar.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("button", { name: /Try again/u })).toBeVisible();
  await expect(bar.getByRole("status")).toHaveText(
    "No split spread on this page",
  );
  await bar.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("heading", { name: /finished/u })).toBeVisible();
});

test("follows split spreads into the next book and back", async ({
  context,
}) => {
  let generation = 0;
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: (id) => {
      const book = readerBook(NOT_STARTED, 1);
      const next = id === NEXT_BOOK.id;
      return {
        ...book,
        id,
        generation: ++generation,
        readingDirection: "leftToRight",
        previous: next
          ? {
              ...NEXT_BOOK,
              id: BOOK_ID,
              title: book.title,
              pageCount: 1,
            }
          : null,
        next: next ? null : NEXT_BOOK,
        pages: book.pages.map((entry) => ({ ...entry, size: WIDE })),
      };
    },
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(fakeProtocolRoute("omni"), (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1001" height="700"><rect width="100%" height="100%" fill="blue"/></svg>',
    }),
  );
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  await openSplit(page);
  const status = page
    .getByRole("group", { name: "Split spread" })
    .getByRole("status");

  await expect(status).toHaveText("Half 1 of 2");
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("Half 2 of 2");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("link", { name: /^Read /u }).click();
  await expect(page).toHaveURL(new RegExp(NEXT_BOOK.id));
  await expect(status).toHaveText("Half 1 of 2");
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(new RegExp(BOOK_ID));
  await expect(status).toHaveText("Half 2 of 2");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("heading", { name: /finished/u })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(new RegExp(NEXT_BOOK.id));
  await expect(status).toHaveText("Half 1 of 2");
});

for (const { description, metadata, backwards } of [
  { description: "wide metadata", metadata: WIDE, backwards: false },
  { description: "missing metadata", metadata: null, backwards: false },
  { description: "portrait metadata", metadata: PORTRAIT, backwards: false },
  {
    description: "backward entry and missing metadata",
    metadata: null,
    backwards: true,
  },
]) {
  test(`waits for a delayed wide scan with ${description}`, async ({
    context,
  }) => {
    const opening = backwards ? { ...NOT_STARTED, startPage: 2 } : NOT_STARTED;
    const arrow = backwards ? "ArrowLeft" : "ArrowRight";
    const requested = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();
    const shown: number[] = [];
    const completed: string[] = [];
    const page = await openFakeApp(context, {
      ...DEFAULT_BACKEND,
      openBook: () => {
        const book = readerBook(opening, backwards ? 3 : 2);
        return {
          ...book,
          readingDirection: "leftToRight",
          pages: book.pages.map((entry, index) => ({
            ...entry,
            size: index === 1 ? metadata : PORTRAIT,
          })),
        };
      },
      pageShown: (_, index) => {
        shown.push(index);
        return null;
      },
      turnedPastEnd: (book) => {
        completed.push(book);
        return null;
      },
    });
    await page.route(fakeProtocolRoute("omni"), async (route) => {
      const delayed = pageIndexOf(route.request().url()) === 1;
      if (delayed) {
        requested.resolve(undefined);
        await release.promise;
      }
      await serveImage(route, delayed ? WIDE : PORTRAIT);
    });
    try {
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("img", {
          name: backwards ? "Page 3" : "Page 1",
          exact: true,
        }),
      ).toBeVisible();
      await openSplit(page);
      await page.keyboard.press(arrow);
      await requested.promise;
      const status = page
        .getByRole("group", { name: "Split spread" })
        .getByRole("status");
      await expect(status).toHaveText("Loading page 2");
      await expect.poll(() => shown.at(-1)).toBe(1);
      const before = [...shown];
      await page.keyboard.press(arrow);
      await page.keyboard.press(arrow);
      await expect(status).toHaveText("Loading page 2");
      expect(completed).toEqual([]);
      release.resolve(undefined);
      await expect(status).toHaveText(
        backwards ? "Half 2 of 2" : "Half 1 of 2",
      );
      await page.keyboard.press(arrow);
      await expect(status).toHaveText(
        backwards ? "Half 1 of 2" : "Half 2 of 2",
      );
      expect(shown).toEqual(before);
      expect(completed).toEqual([]);
      await page.keyboard.press(arrow);
      if (backwards) {
        await expect(
          page.getByRole("img", { name: "Page 1", exact: true }),
        ).toBeVisible();
        await expect.poll(() => shown.at(-1)).toBe(0);
        expect(completed).toEqual([]);
      } else {
        await expect(
          page.getByRole("heading", { name: /finished/u }),
        ).toBeVisible();
        await expect.poll(() => completed).toEqual([BOOK_ID]);
      }
    } finally {
      release.resolve(undefined);
    }
  });
}

test("keeps normal drag and slide between portrait fallback pages", async ({
  context,
}, info) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => ({
      ...readerBook(NOT_STARTED, 2),
      readingDirection: "leftToRight",
    }),
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.readerSettings.all",
      JSON.stringify({ pageTurn: "slide" }),
    );
  });
  await page.route(fakeProtocolRoute("omni"), (route) =>
    serveImage(route, PORTRAIT),
  );
  await page.goto(`/read/${BOOK_ID}`);
  const first = page.getByRole("img", { name: "Page 1", exact: true });
  const second = page.getByRole("img", { name: "Page 2", exact: true });
  await expect(first).toBeVisible();
  await openSplit(page);
  await expect(page.getByText("No split spread on this page")).toBeVisible();
  const before = await boxOf(first);
  const drag = await beginSwipe(page, -1, info.project.use.hasTouch === true);
  try {
    await expect
      .poll(async () => before.x - (await boxOf(first)).x)
      .toBeGreaterThan(35);
  } finally {
    await drag.finish();
  }
  await expect(second).toBeVisible();
  await expect
    .poll(() =>
      second.evaluate((image) => {
        const cell = image.closest("[data-turns]");
        return cell === null ? "" : getComputedStyle(cell).translate;
      }),
    )
    .toBe("none");
});
