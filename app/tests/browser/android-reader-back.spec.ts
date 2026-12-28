import type { Page } from "@playwright/test";

import type { InterfaceError } from "../../src/lib/ipc/bindings.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  NOT_STARTED,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const READER_URL = /\/read\//;
const SERIES_URL = new RegExp(`/series/${SERIES_ID}$`);
const HALFWAY = 0.5;
const UNREAD = { state: "notStarted" } as const;
const shelf = new FakeShelf([UNREAD, UNREAD, UNREAD]);
const backSwipes = new BackSwipes();
const interfaceErrors: InterfaceError[] = [];

test.use({
  platform: "android",
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    librarySeries: () => ({
      series: sampleSeries(1).map((series) => ({
        ...series,
        id: SERIES_ID,
        title: SERIES_TITLE,
      })),
      next: null,
    }),
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    openBook: (id) => ({
      ...readerBook(NOT_STARTED),
      id,
      series: SERIES_ID,
      seriesTitle: SERIES_TITLE,
    }),
    watchBackSwipes: backSwipes.watch,
    offerInterfaceErrorReport: (error) => {
      interfaceErrors.push(error);
      return { details: error.message, origin: "interface" };
    },
  },
});

test.beforeEach(() => {
  backSwipes.forget();
  interfaceErrors.length = 0;
});

function seriesHeading(page: Page) {
  return page.getByRole("heading", { level: 1, name: SERIES_TITLE });
}

async function openSeries(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/series/${SERIES_ID}`);
  await expect(seriesHeading(page)).toBeVisible();
}

async function openBook(page: Page, index = 0): Promise<void> {
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(shelf.titleOf(index)) })
    .first()
    .click();
  await expect(page).toHaveURL(READER_URL);
  await expect(seriesHeading(page)).toBeHidden();
  await waitForTheBook(page);
}

async function backToSeries(page: Page): Promise<void> {
  await page.goBack();
  await expect(page).toHaveURL(SERIES_URL);
  await expect(seriesHeading(page)).toBeVisible();
  await framesPassed(page);
}

test("shows no error, keeps the book and goes back to the series when a back gesture is made in the reader", async ({
  page,
}) => {
  await openSeries(page);
  await openBook(page);

  await backSwipes.send(started(), moved(HALFWAY));

  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(interfaceErrors).toEqual([]);
  await expect(page).toHaveURL(READER_URL);
  await expect(page.getByRole("main")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(SERIES_URL);
});

test("shows the Library behind a back gesture on the series after coming back from the reader", async ({
  page,
}) => {
  await servePages(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(SERIES_TITLE) })
    .first()
    .click();
  await expect(seriesHeading(page)).toBeVisible();
  await openBook(page);
  await backToSeries(page);

  await backSwipes.send(started(), moved(HALFWAY));

  await expect(page.locator("[data-previous-screen] h1").first()).toHaveText(
    "Library",
  );
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(interfaceErrors).toEqual([]);
});

test("steps back to the Library from the series' way back after the reader, leaving no series behind it", async ({
  page,
}) => {
  await servePages(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(SERIES_TITLE) })
    .first()
    .click();
  await expect(seriesHeading(page)).toBeVisible();
  await openBook(page);
  await backToSeries(page);

  await page.locator("a[data-back-link]:visible").first().click();
  await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
  await page.goBack();

  await expect(page).not.toHaveURL(SERIES_URL);
});

test("reuses the Back channel across books, Reading settings and the shell", async ({
  page,
}) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
  await servePages(page);
  await page.goto("/");
  await page
    .getByRole("link", { name: new RegExp(SERIES_TITLE) })
    .first()
    .click();
  await expect(page).toHaveURL(SERIES_URL);
  const settings = page.getByRole("dialog", { name: "Reading settings" });
  const behind = page.locator("[data-previous-screen]");

  for (const volume of [0, 1, 2, 0]) {
    await openBook(page, volume);
    await expect(page).toHaveURL(new RegExp(`/read/${shelf.idOf(volume)}$`));
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .click();
    await expect(settings).toBeVisible();
    await backSwipes.send(started(), moved(HALFWAY));
    await expect(settings).toHaveAttribute("data-back", "held");
    await expect(behind).toHaveCount(0);
    await backSwipes.send({ kind: "cancelled" });
    await expect(settings).not.toHaveAttribute("data-back", /./);
    await page.goBack();
    await expect(settings).toBeHidden();
    await expect(page).toHaveURL(READER_URL);
    await backToSeries(page);
  }

  expect(backSwipes.watchers).toBe(1);
  await backSwipes.send(started(), moved(HALFWAY));
  await expect(behind).toHaveCount(1);
  await backSwipes.send({ kind: "cancelled" });
  await expect(behind).toHaveCount(0);
  await expect(page).toHaveURL(SERIES_URL);
  await backSwipes.send(started(), moved(HALFWAY));
  await page.goBack();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(interfaceErrors).toEqual([]);
  expect(backSwipes.watchers).toBe(1);
});
