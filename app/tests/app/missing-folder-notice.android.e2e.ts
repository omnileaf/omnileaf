import { expect, test } from "vitest";

import { restartAppAsAndroidWould } from "./app-in-background.ts";
import { describeOnEmulator } from "./app-session.ts";
import {
  addSampleLibraryFromFiles,
  useSampleLibraryFromFiles,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import { unlinkEveryFolder } from "./linked-folder.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import { xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;
const LAUNCHES = 3;
const NOTICE = xpath("//main//*[@data-folder-notice-id]");
/** Tells each move of the covers since the page began, those from before this ran too, as where they were and where they went. */
const COVER_MOVES = `return new Promise((tell) => {
  const moves = [];
  new PerformanceObserver((shifts) => {
    for (const { node, previousRect, currentRect } of shifts.getEntries().flatMap(({ sources }) => sources)) {
      const covers = document.querySelector("ul[aria-label='Series']");
      if (node !== null && covers !== null && (node.contains(covers) || covers.contains(node)) && previousRect.top !== currentRect.top) {
        moves.push([previousRect.top, currentRect.top]);
      }
    }
  }).observe({ type: "layout-shift", buffered: true });
  setTimeout(() => tell(moves), 100);
});`;

describeOnEmulator(
  "a folder the library knows is missing",
  (appSession) => {
    useSampleLibraryFromFiles(appSession);

    test(
      "has its notice in place at launch before the covers of the other folders show",
      { timeout: TEST_TIMEOUT_MS },
      async () => {
        const session = appSession();
        await withSampleLibraryOnDevice((sample) =>
          addSampleLibraryFromFiles(session, sample),
        );

        await restartAppAsAndroidWould(session);
        await session.waitFor(NOTICE);

        const moves: unknown[] = [];
        for (let launch = 0; launch < LAUNCHES; launch += 1) {
          await restartAppAsAndroidWould(session);
          await session.waitFor(FIRST_SERIES_COVER);
          await session.waitFor(NOTICE);
          moves.push(await session.run(COVER_MOVES));
        }

        expect(moves).toEqual(Array.from({ length: LAUNCHES }, () => []));
      },
    );
  },
  unlinkEveryFolder,
);
