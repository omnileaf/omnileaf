import { afterEach, expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { pageShownScript } from "./page-shown.ts";
import {
  BACK_TO_THE_SERIES,
  goBackToTheLibrary,
  NEXT_PAGE,
  openSampleBook,
} from "./sample-book.ts";
import { xpath } from "./webdriver.ts";

const PAGE_READ_TO = 2;
const BOOK_READ = 2;
const LIBRARY_HEADING = xpath("//h1[normalize-space()='Library']");
const FILTER = `{ adult: "any", bookmarked: "any", finished: "any", formats: [], languages: [], smart: [], started: "any", tags: [], unread: "any" }`;
const INVOKE = "window.__TAURI_INTERNALS__.invoke";

const searched = (detail: string): string =>
  `return ${INVOKE}("library_search", { after: null, search: { text: "series 01", filter: ${FILTER} }, detail: ${JSON.stringify(detail)} }).then((page) => JSON.stringify(page.series.map((found) => ({ title: found.series.title, matched: found.matched, place: found.place === null ? null : { title: found.place.title, position: found.place.position, page: found.place.page } }))));`;

const SERIES_PAGE_PLACE = `return ${INVOKE}("library_search", { after: null, search: { text: "series 01", filter: ${FILTER} }, detail: "titlesOnly" }).then((page) => ${INVOKE}("series_overview", { id: page.series[0].series.id })).then((overview) => JSON.stringify(overview.upNext === null ? null : { title: overview.upNext.title, position: overview.upNext.position, page: overview.upNext.reading.page }));`;

const CHAPTER_VOLUMES = `return ${INVOKE}("library_search_chapters", { search: { text: "series 01 v03", filter: ${FILTER} }, after: null }).then((page) => JSON.stringify(page.hits.map((hit) => [hit.title, hit.volume])));`;

const appSession = useAppSession();

afterEach(async () => {
  await goBackToTheLibrary(appSession());
  await appSession().waitFor(LIBRARY_HEADING);
});

async function readBookTo(page: number): Promise<void> {
  await openSampleBook(appSession(), BOOK_READ);
  await appSession().waitUntil(pageShownScript(1), "the first page shown");
  for (let shown = 2; shown <= page; shown += 1) {
    await (await appSession().waitFor(NEXT_PAGE)).click();
    await appSession().waitUntil(
      pageShownScript(shown),
      `page ${String(shown)} shown`,
    );
  }
}

test("says through the engine what matched a series, where its reading stands and the volume of a chapter, and leaves them out for titles alone", async () => {
  await readBookTo(PAGE_READ_TO);
  await (await appSession().waitFor(BACK_TO_THE_SERIES)).click();

  const found = async (detail: string): Promise<unknown> =>
    JSON.parse(String(await appSession().run(searched(detail))));

  const seriesPagePlace = JSON.parse(
    String(await appSession().run(SERIES_PAGE_PLACE)),
  ) as unknown;
  expect(seriesPagePlace).not.toBeNull();
  await expect
    .poll(() => found("reasons"), { timeout: 5000 })
    .toEqual([
      {
        title: "Sample Series 01",
        matched: [{ field: "title" }],
        place: seriesPagePlace,
      },
    ]);
  expect(await found("titlesOnly")).toEqual([
    { title: "Sample Series 01", matched: [], place: null },
  ]);
  expect(JSON.parse(String(await appSession().run(CHAPTER_VOLUMES)))).toEqual([
    ["Sample Series 01 v03", null],
  ]);
});
