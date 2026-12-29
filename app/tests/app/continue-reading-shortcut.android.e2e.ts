import { expect, test } from "vitest";

import { describeOnEmulator, shownPage } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { chooseOnTheIcon } from "./icon-action-intent.ts";
import { followRestartedApp } from "./restarted-app.ts";
import {
  ON_THE_BOOK,
  pageCounterAt,
  readSampleBookToPage,
} from "./sample-book.ts";
import { ELEMENT_TIMEOUT_MS } from "./webdriver.ts";

const SAVED_PAGE = 3;
const BACK_KEY = 4;

describeOnEmulator("continue reading shortcut", (appSession) => {
  useSampleLibraryFromFiles(appSession);

  test("Continue reading on the icon opens the book last read at its saved page", async () => {
    await readSampleBookToPage(appSession(), SAVED_PAGE);
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
    await appSession().runMobileCommand("pressKey", { keycode: BACK_KEY });
    await shownPage(appSession(), "Library");

    await chooseOnTheIcon("continueReading");
    await followRestartedApp(appSession());

    await appSession().waitUntil(ON_THE_BOOK, "the book opened from the icon");
    expect(
      await appSession().findWithin(
        pageCounterAt(SAVED_PAGE),
        ELEMENT_TIMEOUT_MS,
      ),
    ).toBeDefined();
  });
});
