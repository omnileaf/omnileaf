import { expect, test } from "vitest";

import { addSampleLibrary, useAppSession } from "./app-session.ts";
import {
  BACK_TO_THE_SERIES,
  NEXT_PAGE,
  openFirstSeriesCover,
  sampleBookEntry,
  sampleBookLink,
  sampleBookTitle,
  showsVolumesAsCovers,
  showTheBooks,
} from "./sample-book.ts";
import { xpath } from "./webdriver.ts";

const SERIES_HEADING = xpath("//h1[normalize-space()='Sample Series 01']");
const FIRST_BOOK = xpath(sampleBookEntry(1));
const LAST_BOOK_CHECKBOX = xpath(
  `//*[@role='checkbox'][@aria-label='Select ${sampleBookTitle(3)}']`,
);
const MARK_READ_BUTTON = xpath(
  "//*[@role='group'][@aria-label='Selected books']//button[normalize-space()='Mark read' or @aria-label='Mark read']",
);
const ONE_READ =
  process.platform === "linux" ? "1 of 3 volumes read" : "1 of 3 read";
const READ_COUNT = xpath(`//main//p[normalize-space()='${ONE_READ}']`);
const READER_MORE = xpath("//button[starts-with(@aria-label, 'More for ')]");
const READER_MARK_READ = xpath(
  "//*[@role='menuitem'][normalize-space()='Mark read']",
);
const IS_WINDOWS = process.platform === "win32";
const BOOK_READ_THROUGH = 2;
const SHOWN_AS_READ = showsVolumesAsCovers()
  ? ".//*[@data-read-mark]"
  : ".//td[normalize-space()='Read']";
const BOOK_MARKED_READ = xpath(
  `${sampleBookEntry(BOOK_READ_THROUGH)}[${SHOWN_AS_READ}]`,
);

const appSession = useAppSession();

async function openFirstSeries(): Promise<void> {
  await addSampleLibrary(appSession());
  await openFirstSeriesCover(appSession());
  await appSession().waitFor(SERIES_HEADING);
  await showTheBooks(appSession());
}

test("opens a series of the folder added on its own page, with its books in order", async () => {
  await openFirstSeries();

  const first = await appSession().waitFor(FIRST_BOOK);

  expect(await first.text()).toMatch(new RegExp(`^${sampleBookTitle(1)}\\b`));
});

test.skipIf(showsVolumesAsCovers())(
  "marks a book of the series read",
  async () => {
    await openFirstSeries();
    await (await appSession().waitFor(LAST_BOOK_CHECKBOX)).click();

    await (await appSession().waitFor(MARK_READ_BUTTON)).click();

    const count = await appSession().waitFor(READ_COUNT);
    expect(await count.text()).toBe(ONE_READ);
  },
);

test.skipIf(IS_WINDOWS)(
  "marks a volume read from its book and shows it read on the series page",
  async () => {
    await openFirstSeries();
    await (
      await appSession().waitFor(sampleBookLink(BOOK_READ_THROUGH))
    ).click();
    await appSession().waitFor(NEXT_PAGE);
    await (await appSession().waitFor(READER_MORE)).click();

    await (await appSession().waitFor(READER_MARK_READ)).click();
    await (await appSession().waitFor(BACK_TO_THE_SERIES)).click();
    await showTheBooks(appSession());

    const entry = await appSession().waitFor(BOOK_MARKED_READ);
    expect(await entry.text()).toMatch(
      new RegExp(`^${sampleBookTitle(BOOK_READ_THROUGH)}\\b`),
    );
  },
);
