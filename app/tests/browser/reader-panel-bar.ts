import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import { expect, type Locator, type Page } from "@playwright/test";

import type { ReadingDirection } from "../../src/lib/ipc/bindings.ts";
import { type FakeBackend, fakeProtocolRoute } from "./fake-backend.ts";
import { DEFAULT_BACKEND, settle } from "./fixtures.ts";
import {
  BOOK_ID,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  readerBook,
  servePages,
} from "./reader-book.ts";

const PAGE_COUNT = 172;
export const OPENED_ON = 148;
export const BAR = "main [role=group]:has([role=status])";
const WORDS = { en: english, "en-XA": pseudo } as const;
export type Language = keyof typeof WORDS;
export type PartView = "reader_guided_panels" | "reader_split_spread";
const SPREAD = { width: 2 * PAGE_WIDTH, height: PAGE_HEIGHT };

const BOOK = readerBook(
  {
    reading: { state: "started", page: OPENED_ON },
    startPage: OPENED_ON - 1,
  },
  PAGE_COUNT,
);

/** A book read one panel or one half of a spread at a time, opened on its page 148 of 172. */
export function readInParts(
  view: PartView,
  readingDirection: ReadingDirection = "leftToRight",
): FakeBackend {
  const pages =
    view === "reader_split_spread"
      ? BOOK.pages.map((page) => ({ ...page, size: SPREAD }))
      : BOOK.pages;
  return {
    ...DEFAULT_BACKEND,
    openBook: () => ({ ...BOOK, readingDirection, pages }),
    pagePanels: () => ({
      kind: "panels",
      size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
      panels: [
        { x: 0, y: 0, width: 700, height: 900 },
        { x: 900, y: 300, width: 800, height: 1200 },
      ],
    }),
  };
}

export const statusIn = (page: Page): Locator =>
  page.locator(BAR).getByRole("status");
export const positionIn = (page: Page): Locator =>
  page.locator("[data-page-position]");

async function serveSpreads(page: Page): Promise<void> {
  await page.route(fakeProtocolRoute("omni"), (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(SPREAD.width)}" height="${String(SPREAD.height)}"><rect width="100%" height="100%" fill="gray"/></svg>`,
    }),
  );
}

/** Turns the view on from More, and waits for More to leave since it closes over the bar. */
export async function openIn(
  page: Page,
  view: PartView,
  language: Language = "en",
): Promise<void> {
  const words = WORDS[language];
  await page.addInitScript((chosen) => {
    localStorage.setItem("omnileaf.language", chosen);
  }, language);
  await (view === "reader_split_spread"
    ? serveSpreads(page)
    : servePages(page));
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-reader-preview]")).toBeAttached();
  await page
    .getByRole("button", { name: words.series_book_more.split("{")[0] ?? "" })
    .click();
  await settle(page.getByRole("dialog").or(page.getByRole("menu")).first());
  await page.getByText(words[view], { exact: true }).click();
  await expect(statusIn(page)).toContainText("2");
  await expect(page.locator("[role=dialog], [role=menu]")).toHaveCount(0);
}
