import { afterEach, expect, test } from "vitest";

import { adbShell } from "./android-settings.ts";
import { describeOnEmulator } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { pushNoisyPage } from "./noisy-page.ts";
import { ON_THE_BOOK, pageCountOf } from "./sample-book.ts";
import { pollUntil, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 120_000;
const LEAVES_THE_READER_MS = 30_000;
const BACK_KEY = 4;
const GAINS_A_PAGE = "Sample Series 90";
const BECOMES_A_FILE = "Sample Series 91";
const BOOK_FILE = "Sample Series 01/Sample Series 01 v01.cbz";
const PAGES_IN_THE_FILE = 8;
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");

describeOnEmulator("a book opened again", (appSession) => {
  let library = "";

  useSampleLibraryFromFiles(appSession, async (folder) => {
    library = folder;
    await pushNoisyPage(bookOf(GAINS_A_PAGE), { width: 60, height: 90 });
    await pushNoisyPage(bookOf(BECOMES_A_FILE), { width: 70, height: 100 });
  });

  function bookOf(series: string): string {
    return `${library}/${series}/${series} v01`;
  }

  async function open(series: string): Promise<void> {
    const cover = `//ul[@aria-label='Series']//a[.//*[normalize-space()='${series}']]`;
    await (await appSession().waitFor(xpath(cover))).click();
    await openTheBook();
  }

  async function openTheBook(): Promise<void> {
    await (await appSession().waitFor(FIRST_BOOK)).click();
    await appSession().waitUntil(ON_THE_BOOK, "the reader");
  }

  async function leaveTheReader(): Promise<void> {
    await pollUntil(
      async () => {
        if ((await appSession().run(ON_THE_BOOK)) !== true) {
          return true;
        }
        await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
        return undefined;
      },
      LEAVES_THE_READER_MS,
      "out of the reader",
    );
  }

  async function shownPages(count: number): Promise<string> {
    return (await appSession().waitFor(pageCountOf(count))).text();
  }

  afterEach(leaveTheReader);

  test(
    "shows a page added to a folder read a moment ago",
    async () => {
      await open(GAINS_A_PAGE);
      const before = await shownPages(1);
      await leaveTheReader();

      const book = bookOf(GAINS_A_PAGE);
      await adbShell(`cp '${book}/001.png' '${book}/002.png'`);
      await openTheBook();

      expect(before).toBe("1 / 1");
      expect(await shownPages(2)).toBe("1 / 2");
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "opens the file put in place of a folder of the same name",
    async () => {
      await open(BECOMES_A_FILE);
      const before = await shownPages(1);
      await leaveTheReader();

      const book = bookOf(BECOMES_A_FILE);
      await adbShell(`rm -r '${book}'`);
      await adbShell(`cp '${library}/${BOOK_FILE}' '${book}'`);
      await openTheBook();

      expect(before).toBe("1 / 1");
      expect(await shownPages(PAGES_IN_THE_FILE)).toBe(
        `1 / ${String(PAGES_IN_THE_FILE)}`,
      );
    },
    TEST_TIMEOUT_MS,
  );
});
