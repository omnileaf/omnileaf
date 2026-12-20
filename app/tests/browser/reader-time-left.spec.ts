import type { FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  openLongStrip,
  readerBackend,
  readerBook,
  servePages,
  tallStripBook,
} from "./reader-book.ts";

const SECONDS_PER_PAGE = 15;
const SECONDS_PER_PAGE_FOR_HOURS = 459;
const SECONDS_PER_PAGE_FOR_WHOLE_HOURS = 424;
const SECONDS_PER_PAGE_JUST_UNDER_HALF_PAST = 317;
const STARTED_ON_14 = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;

const VOLUME_3 = { kind: "volume", numbers: { first: 3, last: 3 } } as const;

function backendTiming(
  secondsPerPage: number | null,
  named: Pick<ReturnType<typeof readerBook>, "kind" | "numbers"> = {
    kind: null,
    numbers: null,
  },
): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND, STARTED_ON_14),
    openBook: () => ({
      ...readerBook(STARTED_ON_14),
      ...named,
      secondsPerPage,
    }),
  };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  });
  await servePages(page);
});

test.describe("once the library times reading", () => {
  test.use({ backend: backendTiming(SECONDS_PER_PAGE) });

  test("says about how long the rest of the book takes", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
    ).toBeAttached();

    await expect(
      page.getByText("About 4 min left in this book"),
    ).toBeAttached();
    await page.keyboard.press("End");

    await expect(
      page.getByText("Less than a minute left in this book"),
    ).toBeAttached();
  });
});

test.describe("once the rest takes an hour or more", () => {
  test.use({ backend: backendTiming(SECONDS_PER_PAGE_FOR_HOURS, VOLUME_3) });

  test("says it in hours and minutes", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByText("About 2 h 10 min left in this volume"),
    ).toBeAttached();
  });
});

test.describe("once the rest takes whole hours", () => {
  test.use({ backend: backendTiming(SECONDS_PER_PAGE_FOR_WHOLE_HOURS) });

  test("says it in hours alone", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(page.getByText("About 2 h left in this book")).toBeAttached();
  });
});

test.describe("once the rest takes part of a minute past whole ones", () => {
  test.use({ backend: backendTiming(SECONDS_PER_PAGE_JUST_UNDER_HALF_PAST) });

  test("counts only whole minutes, as History does", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByText("About 1 h 29 min left in this book"),
    ).toBeAttached();
  });
});

test.describe("before the library times reading", () => {
  test.use({ backend: backendTiming(null) });

  test("says nothing of the time left", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
    ).toBeAttached();

    await expect(page.getByText(/left in this/)).toHaveCount(0);
  });
});

test.describe("in a numbered volume", { tag: "@native" }, () => {
  test.use({ backend: backendTiming(SECONDS_PER_PAGE, VOLUME_3) });

  test("names the volume", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByText("About 4 min left in this volume"),
    ).toBeAttached();
    await page.keyboard.press("End");

    await expect(
      page.getByText("Less than a minute left in this volume"),
    ).toBeAttached();
  });
});

test.describe("in a numbered chapter", () => {
  test.use({
    backend: backendTiming(SECONDS_PER_PAGE, {
      kind: "chapter",
      numbers: { first: 12, last: 12 },
    }),
  });

  test("names the chapter", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByText("About 4 min left in this chapter"),
    ).toBeAttached();
  });
});

test.describe("in a special", () => {
  test.use({
    backend: backendTiming(SECONDS_PER_PAGE, {
      kind: "special",
      numbers: { first: 1, last: 1 },
    }),
  });

  test("calls it a book", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByText("About 4 min left in this book"),
    ).toBeAttached();
  });
});

test.describe("in a long strip volume", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => ({ ...tallStripBook(SECONDS_PER_PAGE), ...VOLUME_3 }),
    },
  });

  test("names the volume under the strip's controls", async ({ page }) => {
    await openLongStrip(page);

    await expect(
      page.getByText("About 7 min left in this volume"),
    ).toBeAttached();
  });
});
