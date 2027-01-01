import { inject } from "vitest";

import { addSampleLibrary, hasNativeScreen } from "./app-session.ts";
import type { AppUnderTest } from "./app-under-test.ts";
import { scrollPage } from "./scroll-page.ts";
import { type Locator, type Session, xpath } from "./webdriver.ts";

export const NEXT_PAGE = xpath("//button[@aria-label='Next page']");
export const BACK_TO_THE_LIBRARY = xpath(
  "//main//a[@href='/'] | //nav//a[normalize-space()='Library']",
);
export const BACK_TO_THE_SERIES = xpath(
  "//main//a[starts-with(@aria-label, 'Back to ')]",
);
export const ON_THE_BOOK = "return location.pathname.startsWith('/read/');";
export const FIRST_SERIES_COVER = xpath(
  "//ul[@aria-label='Series']//a[.//*[normalize-space()='Sample Series 01']]",
);

const PICKS_COVERS_ON_CLICK = process.platform === "darwin";
const GUIDE_TIMEOUT_MS = 3_000;
const READER_PAGE_COUNT =
  "//main//span[@data-reader-count or @data-reader-resting-count]";
const GOT_IT = xpath("//*[@role='note']//button[normalize-space()='Got it']");

const VOLUME_COVERS = "ul[aria-label='Volumes']";
const BOOKS_TABLE = "table[aria-label='Books']";

/** Phones and tablets draw covers whatever computer drives them; of the desktop apps only the Mac's does. */
export function drawsVolumesAsCovers(
  app: AppUnderTest,
  computer: NodeJS.Platform,
): boolean {
  return hasNativeScreen(app) || computer === "darwin";
}

export function showsVolumesAsCovers(): boolean {
  return drawsVolumesAsCovers(inject("appUnderTest"), process.platform);
}

export function sampleBookEntry(position: number): string {
  return showsVolumesAsCovers()
    ? `//ul[@aria-label='Volumes']/li[${String(position)}]//a[@data-book-link]`
    : `//table[@aria-label='Books']//tr[@aria-rowindex='${String(position + 1)}']`;
}

export function sampleBookTitle(position: number): string {
  return `Volume ${String(position)}`;
}

export function sampleBookLink(position: number): Locator {
  const title = sampleBookTitle(position);
  return xpath(
    showsVolumesAsCovers()
      ? `${sampleBookEntry(position)}[.//span[normalize-space()='${title}']]`
      : `${sampleBookEntry(position)}//a[starts-with(normalize-space(), '${title}')]`,
  );
}

export async function showTheBooks(session: Session): Promise<void> {
  const books = showsVolumesAsCovers() ? VOLUME_COVERS : BOOKS_TABLE;
  await scrollPage(session, {
    element: `document.querySelector(${JSON.stringify(books)})`,
    block: "start",
    tapped: "a",
    what: "the series' books in view",
  });
}

/** Opens the series from its cover, with Return on a Mac, where a click only selects it. */
export async function openFirstSeriesCover(session: Session): Promise<void> {
  const cover = await session.waitFor(FIRST_SERIES_COVER);
  await (PICKS_COVERS_ON_CLICK ? cover.pressReturn() : cover.click());
}

export async function showSampleSeries(session: Session): Promise<void> {
  await openFirstSeriesCover(session);
  await showTheBooks(session);
}

export async function openSampleSeries(session: Session): Promise<void> {
  await addSampleLibrary(session);
  await showSampleSeries(session);
}

export async function openSampleBook(
  session: Session,
  position: number,
): Promise<void> {
  await openSampleSeries(session);
  await (await session.waitFor(sampleBookLink(position))).click();
  await session.waitFor(NEXT_PAGE);
}

export async function goBackToTheLibrary(session: Session): Promise<void> {
  await (
    await session.waitFor(
      xpath(`${BACK_TO_THE_SERIES.value} | ${BACK_TO_THE_LIBRARY.value}`),
    )
  ).click();
  await (await session.waitFor(BACK_TO_THE_LIBRARY)).click();
}

export function shownPageCount(page: number, count: number): Locator {
  return xpath(
    `${READER_PAGE_COUNT}[normalize-space()='${String(page)} / ${String(count)}']`,
  );
}

export function pageCountOf(count: number): Locator {
  return xpath(
    `${READER_PAGE_COUNT}[contains(normalize-space(), ' / ${String(count)}')]`,
  );
}

export function pageCounterAt(page: number): Locator {
  return xpath(
    `${READER_PAGE_COUNT}[starts-with(normalize-space(), '${String(page)} / ')]`,
  );
}

export async function readSampleBookToPage(
  session: Session,
  page: number,
): Promise<void> {
  await showSampleSeries(session);
  await (await session.waitFor(sampleBookLink(1))).click();
  const guide = await session.findWithin(GOT_IT, GUIDE_TIMEOUT_MS);
  await guide?.click();
  for (let turned = 1; turned < page; turned += 1) {
    await (await session.waitFor(NEXT_PAGE)).click();
  }
  await session.waitFor(pageCounterAt(page));
}
