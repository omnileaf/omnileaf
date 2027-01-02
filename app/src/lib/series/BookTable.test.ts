import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";

import BookTable from "./BookTable.svelte";

type BookId = SeriesBook["id"];

const DESKTOP = { width: 1440, height: 900 } as const;

function bookNumbered(position: number): SeriesBook {
  return {
    id: `0190a3e4-0000-8000-8000-00000000b${String(position).padStart(3, "0")}` as BookId,
    position,
    title: `Volume ${String(position)}`,
    ownTitle: null,
    cover: null,
    addedAtMs: 0,
    reading: { state: "notStarted" },
    pageCount: 180,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: "volumes",
  };
}

const BOOKS = [1, 2, 3, 4].map((position) => ({
  ...bookNumbered(position),
  ...(position === 2
    ? { reading: { state: "started", page: 10 } as const }
    : {}),
}));

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--text-scale");
  window.scrollTo(0, 0);
  document.body.replaceChildren();
});

async function tableOn(platform: "macos" | "linux") {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  document.body.append(document.createElement("main"));
  const selection = new Selection<BookId>();
  const [first] = BOOKS;
  if (first !== undefined) {
    selection.toggle(first.id);
  }
  await render(BookTable, {
    books: BOOKS,
    dates: new Intl.DateTimeFormat("en"),
    isComplete: true,
    onNearEnd: () => undefined,
    selection,
    isPickingAll: false,
    onPickAll: () => undefined,
    onClear: () => undefined,
    onMark: () => undefined,
  });
}

function cellsOf(row: number): HTMLElement[] {
  const cells = document
    .querySelectorAll("tbody tr")
    .item(row)
    .querySelectorAll("td");
  return [...cells];
}

function cardElement(): Element {
  const card = document.querySelector("[data-slot=card]");
  if (card === null) {
    throw new Error("the table drew no card");
  }
  return card;
}

function cellStyle(row: number, column: number): CSSStyleDeclaration {
  const cell = cellsOf(row)[column];
  if (cell === undefined) {
    throw new Error(`no cell at row ${String(row)}, column ${String(column)}`);
  }
  return getComputedStyle(cell);
}

test("draws the books as 20 point striped rows under a 31 point header on macOS", async () => {
  await tableOn("macos");

  const header = document.querySelector("th");
  if (header === null) {
    throw new Error("the table drew no header");
  }
  const second = cellsOf(1)[1];

  expect(header.getBoundingClientRect().height).toBe(31);
  expect(second?.getBoundingClientRect().height).toBe(20);
  expect(getComputedStyle(header).fontSize).toBe("11px");
});

test("fills the picked row with the accent and stripes the odd rows on macOS", async () => {
  await tableOn("macos");

  const picked = cellStyle(0, 1);
  const striped = cellStyle(2, 1);
  const plain = cellStyle(1, 1);

  expect(picked.backgroundColor).toBe(
    resolvedColour("--color-accent", "backgroundColor"),
  );
  expect(striped.backgroundColor).not.toBe(plain.backgroundColor);
  expect(plain.backgroundColor).toBe("rgba(0, 0, 0, 0)");
});

test("lays the books on the page rather than in a card on macOS", async () => {
  await tableOn("macos");

  const style = getComputedStyle(cardElement());

  expect(style.borderTopWidth).toBe("0px");
  expect(style.boxShadow).toMatch(/^(none|rgba\(0, 0, 0, 0\))/);
});

test("keeps the card and the tall rows on Linux", async () => {
  await tableOn("linux");

  expect(getComputedStyle(cardElement()).boxShadow).toContain(
    "0px 0px 0px 1px",
  );
  expect(cellsOf(1)[1]?.getBoundingClientRect().height).toBeGreaterThan(40);
});

test("draws the progress words and bar side by side on macOS", async () => {
  await tableOn("macos");

  const cell = cellsOf(1)[4];
  const words = cell?.querySelector("span span");
  const bar = cell?.querySelector("[role=progressbar]");

  expect(words?.getBoundingClientRect().right).toBeLessThanOrEqual(
    (bar?.getBoundingClientRect().left ?? 0) + 1,
  );
});

test("rounds the picked row's ends and inks its title in the on-accent colour on macOS", async () => {
  await tableOn("macos");

  const first = cellStyle(0, 0);
  const last = cellStyle(0, 5);
  const link = document.querySelector("tbody tr a");
  if (link === null) {
    throw new Error("the picked row drew no title link");
  }
  const title = getComputedStyle(link);

  expect([first.borderStartStartRadius, last.borderEndEndRadius]).toEqual([
    "8px",
    "8px",
  ]);
  expect(title.color).toBe(resolvedColour("--color-on-accent", "color"));
});

test("keeps a book that isn't connected from opening and tags it on a wide Android tablet", async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  document.body.append(document.createElement("main"));
  const touched: string[] = [];
  const books = BOOKS.map((book) =>
    book.position === 3
      ? { ...book, file: { kind: "notConnected" as const } }
      : book,
  );
  const screen = await render(BookTable, {
    books,
    dates: new Intl.DateTimeFormat("en"),
    isComplete: true,
    onNearEnd: () => undefined,
    selection: new Selection<BookId>(),
    isPickingAll: false,
    onPickAll: () => undefined,
    onClear: () => undefined,
    onMark: () => undefined,
    onNotConnected: ({ title }: SeriesBook) => touched.push(title),
  });

  const away = screen.getByRole("button", { name: /^Volume 3/ });
  await away.click();

  await expect.element(away.getByText("Not connected")).toBeVisible();
  expect({
    links: screen.getByRole("link", { name: /^Volume/ }).elements().length,
    touched,
  }).toEqual({ links: 3, touched: ["Volume 3"] });
});

interface GivenToTable {
  readonly justRead?: BookId;
  readonly books?: readonly SeriesBook[];
  readonly selection?: Selection<BookId>;
}

async function linuxTable(given: GivenToTable = {}, textScale = 1) {
  await wideTable(given, { platform: "linux", textScale });
}

async function wideTable(
  given: GivenToTable,
  {
    platform,
    textScale = 1,
  }: {
    readonly platform: "linux" | "macos" | "windows";
    readonly textScale?: number;
  },
) {
  await page.viewport(1280, 800);
  followCorePlatform(platform);
  document.documentElement.style.setProperty("--text-scale", String(textScale));
  const column = document.createElement("main");
  column.style.inlineSize = "664px";
  document.body.append(column);
  const props = {
    books: BOOKS,
    dates: new Intl.DateTimeFormat("en", { dateStyle: "medium" }),
    isComplete: true,
    onNearEnd: () => undefined,
    selection: new Selection<BookId>(),
    isPickingAll: false,
    onPickAll: () => undefined,
    onClear: () => undefined,
    onMark: () => undefined,
    ...given,
  };
  const screen = await render(BookTable, { target: column, props });
  return {
    showBooks: (books: readonly SeriesBook[]) =>
      screen.rerender({ ...props, books }),
  };
}

function twoFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

function headerWords(): string[] {
  return page
    .getByRole("columnheader")
    .elements()
    .map((header) => header.textContent.trim());
}

function rightOfWords(cell: Element): number {
  const seen = [...cell.querySelectorAll("*")].filter(
    (part) => part.closest(".sr-only") === null,
  );
  return Math.max(
    ...(seen.length === 0 ? [cell] : seen).flatMap((part) => {
      const words = document.createRange();
      words.selectNodeContents(part);
      return [...words.getClientRects()].map(({ right }) => right);
    }),
  );
}

test("gives Linux's table a header for every column, the tick 8px in from its rows' start", async () => {
  await linuxTable();

  expect(headerWords()).toEqual([
    "",
    "Book",
    "Added",
    "Pages",
    "Progress",
    "Actions",
  ]);
  const [tick] = cellsOf(0);
  const box = tick?.querySelector("[role=checkbox]");
  expect(
    (box?.getBoundingClientRect().left ?? 0) -
      (tick?.getBoundingClientRect().left ?? 0),
  ).toBe(8);
});

const LINUX_ROW_HEIGHT = 52;

function manyBooks(count: number): SeriesBook[] {
  return Array.from({ length: count }, (_, index) => bookNumbered(index + 1));
}

function rowsShown(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("tbody tr[data-book-id]")];
}

async function scrollToRow(row: number): Promise<void> {
  window.scrollTo(0, row * LINUX_ROW_HEIGHT);
  await twoFrames();
}

test("changes Linux's rows three at a time while scrolled a row at a time", async () => {
  const ROWS_SCROLLED = 12;
  await linuxTable({ books: manyBooks(200) });
  const shownAt: string[] = [];

  for (let scrolled = 0; scrolled <= ROWS_SCROLLED; scrolled += 1) {
    await scrollToRow(40 + scrolled);
    shownAt.push(rowsShown()[0]?.dataset["bookId"] ?? "");
  }

  expect(new Set(shownAt).size - 1).toBe(ROWS_SCROLLED / 3);
});

test("keeps each book's place, stripe and rule on Linux while the rows around it change", async () => {
  await linuxTable({ books: manyBooks(200) });

  for (let scrolled = 0; scrolled <= 6; scrolled += 1) {
    await scrollToRow(40 + scrolled);
    const shown = rowsShown().map((row) => {
      const place = Number(row.dataset["bookId"]?.slice(-3)) + 1;
      return {
        place: row.ariaRowIndex === String(place),
        stripe: row.dataset["stripe"] === String(place % 2 === 0),
        rule: getComputedStyle(row).borderBlockEndWidth,
      };
    });

    expect(shown.length).toBeGreaterThan(10);
    expect(shown).toEqual(
      shown.map(() => ({ place: true, stripe: true, rule: "1px" })),
    );
  }
});

for (const count of [198, 199, 200]) {
  test(`ends a Linux list of ${String(count)} books at its last one, with no rule under it`, async () => {
    await linuxTable({ books: manyBooks(count) });
    await scrollToRow(count);

    const [beforeLast, last] = rowsShown().slice(-2);
    if (beforeLast === undefined || last === undefined) {
      throw new Error("the table drew no last rows");
    }

    expect(last.ariaRowIndex).toBe(String(count + 1));
    expect(last.nextElementSibling).toBeNull();
    expect([
      getComputedStyle(beforeLast).borderBlockEndWidth,
      getComputedStyle(last).borderBlockEndWidth,
    ]).toEqual(["1px", "0px"]);
  });
}

test("picks every book between two with Shift on Linux, also once the first is scrolled away", async () => {
  const books = manyBooks(200);
  const selection = new Selection<BookId>();
  await linuxTable({ books, selection });
  const tick = (title: string) =>
    page.getByRole("checkbox", { name: new RegExp(`${title}$`) });

  await tick("Volume 2").click();
  const { activeElement } = document;
  if (activeElement instanceof HTMLElement) {
    activeElement.blur();
  }
  await scrollToRow(40);
  expect(tick("Volume 2").elements()).toHaveLength(0);
  await tick("Volume 45").click({ modifiers: ["Shift"] });

  expect(selection.picked).toEqual(books.slice(1, 45).map(({ id }) => id));
});

test("numbers the rows a screen reader hears by their places, also beside a focused row scrolled away and once a book has left", async () => {
  const books = manyBooks(200);
  const { showBooks } = await wideTable({ books }, { platform: "linux" });
  await scrollToRow(40);
  rowsShown()[5]?.querySelector<HTMLElement>("[role=checkbox]")?.focus();
  await scrollToRow(150);
  const left = books.filter(({ position }) => position !== 3);
  const numbersHeard = () =>
    rowsShown().map((row) => [row.dataset["bookId"], row.ariaRowIndex]);
  const numbersDue = (listed: readonly SeriesBook[]) =>
    rowsShown().map(({ dataset }) => [
      dataset["bookId"],
      String(listed.findIndex(({ id }) => id === dataset["bookId"]) + 2),
    ]);

  const before = { heard: numbersHeard(), due: numbersDue(books) };
  await showBooks(left);
  await twoFrames();

  expect(before.heard).toEqual(before.due);
  expect(numbersHeard()).toEqual(numbersDue(left));
  expect(document.activeElement?.closest("tr")?.ariaRowIndex).toBe("42");
  expect(document.querySelector("table")?.ariaRowCount).toBe("200");
});

/** Keeps every frame the page asks for waiting until the test lets them go. */
function holdFrames(): () => void {
  const waiting: FrameRequestCallback[] = [];
  const held = vi
    .spyOn(window, "requestAnimationFrame")
    .mockImplementation((callback) => waiting.push(callback));
  return () => {
    held.mockRestore();
    for (const callback of waiting) {
      requestAnimationFrame(callback);
    }
  };
}

for (const platform of ["linux", "macos", "windows"] as const) {
  for (const { way, keys, step, edge } of [
    { way: "down", keys: "{Tab}", step: 1, edge: -1 },
    { way: "up", keys: "{Shift>}{Tab}{/Shift}", step: -1, edge: 0 },
  ]) {
    test(`goes ${way} from row to row with the keyboard on ${platform}, past the rows first drawn and with no frame between`, async () => {
      const ROWS_PASSED = 7;
      await wideTable({ books: manyBooks(200) }, { platform });
      await scrollToRow(40);
      const focusedRow = () =>
        Number(document.activeElement?.closest("tr")?.ariaRowIndex);
      const edgeRow = rowsShown().at(edge);
      const first = Number(edgeRow?.ariaRowIndex);
      const letFramesGo = holdFrames();
      edgeRow?.querySelector<HTMLElement>("[role=checkbox]")?.focus();
      const passed = [focusedRow()];

      while (passed.length < ROWS_PASSED) {
        await userEvent.keyboard(keys);
        if (focusedRow() !== passed.at(-1)) {
          passed.push(focusedRow());
        }
      }
      letFramesGo();

      expect(passed).toEqual(
        Array.from({ length: ROWS_PASSED }, (_, index) => first + index * step),
      );
    });
  }
}

test("marks the book just read on Linux until the page is left", async () => {
  const [first, second] = BOOKS;
  if (first === undefined || second === undefined) {
    throw new Error("the table has no books");
  }
  const read = { ...first, reading: { state: "read" } as const };
  await linuxTable({ books: [read, second], justRead: read.id });

  const words = cellsOf(0).map((cell) => cell.textContent);
  expect([words[1], words[4]]).toEqual([
    expect.stringContaining("Just read"),
    expect.stringContaining("Read just now"),
  ]);
  expect(cellsOf(1)[4]?.textContent).not.toContain("just now");
});

for (const textScale of [1, 1.2, 1.35, 2]) {
  test(`keeps every column's words off the next on Linux with text at ${String(textScale * 100)}%`, async () => {
    const [first] = BOOKS;
    if (first === undefined) {
      throw new Error("the table has no books");
    }
    await linuxTable(
      {
        books: [
          { ...first, addedAtMs: Date.UTC(2026, 9, 28), pageCount: 1888 },
        ],
      },
      textScale,
    );

    const cells = cellsOf(0).filter(
      (cell) => cell.getBoundingClientRect().width > 0,
    );
    for (const [place, cell] of cells.slice(1, -2).entries()) {
      const next = cells[place + 2];
      expect(rightOfWords(cell)).toBeLessThanOrEqual(
        next?.getBoundingClientRect().left ?? 0,
      );
    }
    expect(document.querySelector("tbody tr")?.textContent).toContain(
      "Oct 28, 2026",
    );
  });
}

test("leaves no room for the dropped columns in a long Linux list with large text", async () => {
  await linuxTable(
    {
      books: Array.from({ length: 200 }, (_, index) => bookNumbered(index + 1)),
    },
    2,
  );

  const table = page.getByRole("table").element().getBoundingClientRect();
  const last = page
    .getByRole("columnheader", { name: "Actions" })
    .element()
    .getBoundingClientRect();

  await expect
    .poll(() => document.querySelectorAll("tbody tr[aria-hidden]").length)
    .toBeGreaterThan(0);
  expect(last.right).toBeCloseTo(table.right, 0);
});

test("moves the added date and the pages under the book's name on Linux once large text leaves no room", async () => {
  await linuxTable({}, 2);

  expect(headerWords()).toEqual(["", "Book", "Progress", "Actions"]);
  await expect
    .element(page.getByText(/1970 · 180 pages/).first())
    .toBeVisible();
});

test("names the first column after the chapters when a Linux table lists nothing else", async () => {
  const chapters = BOOKS.map((book) => ({
    ...book,
    kind: "chapter" as const,
    section: "chapters" as const,
  }));
  await linuxTable({ books: chapters });
  expect(headerWords()[1]).toBe("Chapter");

  document.body.replaceChildren();
  await linuxTable({ books: [] });
  expect(headerWords()[1]).toBe("Book");

  document.body.replaceChildren();
  await linuxTable({ books: [...chapters, bookNumbered(5)] });
  expect(headerWords()[1]).toBe("Book");
});

test("greys a read book's bookmark with its name on Linux, and not an unread one's", async () => {
  const [first, second] = BOOKS;
  if (first === undefined || second === undefined) {
    throw new Error("the table has no books");
  }
  await linuxTable({
    books: [
      { ...first, reading: { state: "read" }, isBookmarked: true },
      { ...second, isBookmarked: true },
    ],
  });

  const inks = page
    .getByRole("img", { name: "Bookmarked" })
    .elements()
    .map((mark) => getComputedStyle(mark).color);

  expect(inks).toEqual([
    resolvedColour("--color-muted", "color"),
    resolvedColour("--color-foreground", "color"),
  ]);
});
