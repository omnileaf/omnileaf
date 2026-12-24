import { expect, test } from "vitest";

import { bringAppBack, putAppInTheBackground } from "./app-in-background.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  openLibraryPage,
  openLibrarySettings,
} from "./app-session.ts";
import {
  addSampleLibraryFromFiles,
  fillSampleLibrary,
  pickSampleLibraryOnSdCard,
} from "./files-sample-library.ts";
import {
  folderCard,
  openFirstBook,
  openNeedsAttention,
  problemRow,
  RETURN_TIMEOUT_MS,
  SERIES_COVER,
  SERIES_TITLE,
  unlinkingFoldersAfter,
} from "./linked-folder.ts";
import { withSdCard } from "./sd-card.ts";
import { xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;
const DIMMED_COVER = xpath(
  `//ul[@aria-label='Series']//li[.//*[normalize-space()='${SERIES_TITLE}']][.//*[@data-slot='cover-dim']][.//*[normalize-space()='Not connected']]`,
);

describeOnEmulator("a linked folder on an SD card", (appSession) => {
  test(
    "says the card isn't connected while it's out, dims its covers, and opens its books again by itself once the card is back in",
    { timeout: TEST_TIMEOUT_MS },
    () =>
      withSdCard(async (card) => {
        const session = appSession();
        const sample = await fillSampleLibrary(await card.createFolder());
        const outTitle = `The drive with ${sample.name} isn’t connected`;
        await unlinkingFoldersAfter(session, async () => {
          await addSampleLibraryFromFiles(
            session,
            sample,
            pickSampleLibraryOnSdCard,
          );
          await session.waitFor(SERIES_COVER);
          await putAppInTheBackground(session);
          await card.takeOut();
          await bringAppBack(session);

          await session.waitFor(xpath(folderCard(outTitle)), RETURN_TIMEOUT_MS);
          await clickWhenShown(
            session,
            xpath(
              `${folderCard(outTitle)}//button[normalize-space()='Show them anyway']`,
            ),
          );
          await session.waitFor(DIMMED_COVER, RETURN_TIMEOUT_MS);
          await openNeedsAttention(session);
          await session.waitFor(
            xpath(problemRow(`${sample.name} isn’t connected`)),
          );
          await session.back();
          await openLibrarySettings(session);
          await session.waitFor(
            xpath(
              `//main//li[.//*[normalize-space()='${sample.name}']]//*[normalize-space()='Not available']`,
            ),
          );
          await openLibraryPage(session);

          await putAppInTheBackground(session);
          await card.putBackIn();
          await bringAppBack(session);

          await openFirstBook(session);
          expect(
            await session.run(
              `return window.__TAURI_INTERNALS__.invoke("missing_library_folders");`,
            ),
          ).toEqual([]);
        });
      }),
  );
});
