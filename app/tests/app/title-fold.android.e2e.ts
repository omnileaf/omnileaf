import { beforeEach, describe, expect, test } from "vitest";

import { adbShell } from "./android-settings.ts";
import { bringAppBack, putAppInTheBackground } from "./app-in-background.ts";
import {
  describeOnEmulator,
  openLibraryPage,
  openSettingsPage,
  shownPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { listOf } from "./json.ts";
import { openFirstSeriesCover } from "./sample-book.ts";
import { ELEMENT_TIMEOUT_MS, type Session } from "./webdriver.ts";

const SWIPE_MS = 1_000;
/** Begins above any notice, which would take the finger for itself. */
const UP_THE_SCREEN = [0.55, 0.25] as const;
/** Further than the way up, so the page is sure to be back at its top. */
const DOWN_THE_SCREEN = [0.25, 0.75] as const;
/** Room to scroll, since a tall screen can hold a whole page. */
const MAKE_THE_PAGE_LONG = `const room = document.createElement("div");
room.style.flex = "none";
room.style.height = "150vh";
document.querySelector("main").append(room);`;
const SCROLL_PAST_THE_TITLE = `document.querySelector("main").scrollTop = innerHeight;`;
const SCROLL_TO_THE_TOP = `document.querySelector("main").scrollTop = 0;`;
const SCREEN =
  "return [innerWidth, innerHeight].map((side) => side * devicePixelRatio);";
/** How much of the title shows on the page and how much in the top bar. */
const TITLE_SHOWN = `const page = document.querySelector("main");
const large = page.querySelector("h1");
const inBar = page.querySelector(":is(header, [data-title-bar]) > span[aria-hidden='true']");
return [large, inBar].map((title) => getComputedStyle(title).opacity);`;
const ON_THE_PAGE = ["1", "0"];
const IN_THE_BAR = ["0", "1"];

const PAGES = [
  {
    title: "Library",
    open: (session: Session) => openLibraryPage(session),
  },
  {
    title: "Accessibility",
    open: (session: Session) => openSettingsPage(session, "Accessibility"),
  },
  {
    title: "Sample Series 01",
    open: async (session: Session) => {
      await openLibraryPage(session);
      await openFirstSeriesCover(session);
    },
  },
] as const;

/** Drags a finger between two heights, each a share of the screen. */
async function swipe(
  session: Session,
  [from, to]: readonly [number, number],
): Promise<void> {
  const [width = 0, height = 0] = listOf(await session.run(SCREEN)).map(Number);
  await adbShell(
    "input",
    "swipe",
    ...[width / 2, height * from, width / 2, height * to, SWIPE_MS].map(
      (place) => String(Math.round(place)),
    ),
  );
}

describeOnEmulator("a page's large title", (appSession) => {
  useSampleLibraryFromFiles(appSession);

  const titleShown = (): Promise<unknown> => appSession().run(TITLE_SHOWN);
  const expectTitle = (shown: readonly string[]): Promise<void> =>
    expect.poll(titleShown, { timeout: ELEMENT_TIMEOUT_MS }).toEqual(shown);

  describe.each(PAGES)("on $title", ({ title, open }) => {
    beforeEach(async () => {
      await open(appSession());
      await shownPage(appSession(), title);
      await appSession().run(MAKE_THE_PAGE_LONG);
      expect(await titleShown()).toEqual(ON_THE_PAGE);
    });

    test("goes into the top bar under a finger, and comes back", async () => {
      await swipe(appSession(), UP_THE_SCREEN);
      await expectTitle(IN_THE_BAR);

      await swipe(appSession(), DOWN_THE_SCREEN);
      await expectTitle(ON_THE_PAGE);
    });

    test("is back once the page went to its top behind another app", async () => {
      await appSession().run(SCROLL_PAST_THE_TITLE);
      await expectTitle(IN_THE_BAR);

      await putAppInTheBackground(appSession());
      await appSession().run(SCROLL_TO_THE_TOP);
      await bringAppBack(appSession());

      await expectTitle(ON_THE_PAGE);
    });
  });
});
