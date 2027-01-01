import type { JSHandle, Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import {
  appPageShown,
  expect,
  framesPassed,
  selectByLongPress,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { clickLinkTo, followInApp } from "./follow-in-app.ts";
import {
  countHistoryBacks,
  countPressesLeftToTheWebview,
} from "./history-backs.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  pressControl,
  pressMouseBack,
  READER_MORE,
  waitForTheBook,
  waitForTheOpeningScreen,
} from "./reader-book.ts";
import {
  freshSampleLibraryOn,
  sampleLibraryOn,
  serveSampleArt,
} from "./screens.ts";

const LIBRARY = "/";
const HISTORY = "/history";
const SERIES = sampleSeriesId(4);
const SERIES_TITLE = "Sample Series 04";
const SERIES_PAGE = `/series/${SERIES}`;
const READER = `/read/${sampleBookId(4, 3)}`;
const NEXT_READER = `/read/${sampleBookId(4, 4)}`;
const ANY_READER = /\/read\/[^/]+$/;
const VOLUME_SERIES_PAGE = `/series/${sampleSeriesId(21)}`;
const VOLUME_PAGE = `${VOLUME_SERIES_PAGE}/volume/2`;
const SETTINGS = "/settings";
const APPEARANCE = "/settings/appearance";
const ABOUT = "/settings/about";

const BOOK_THAT_CANNOT_BE_READ = sampleBookId(4, 3);
const SEARCH_WITH_QUERY = "/search?q=Sample";
const TABLET = { width: 820, height: 1180 };

async function pressLink(
  link: Locator,
  platform: Platform | undefined,
): Promise<void> {
  if (platform !== "ios") {
    await pressControl(link);
    return;
  }
  const touch = { pointerType: "touch", pointerId: 7, isPrimary: true };
  await link.dispatchEvent("pointerdown", touch);
  await link.dispatchEvent("pointerup", touch);
  await link.dispatchEvent("click");
}

async function askForBookFrom(
  page: Page,
  platform: Platform | undefined,
  origin: string,
): Promise<void> {
  await openLibrary(page);
  await followInApp(page, origin);
  await pressLink(
    page.locator(`a[href="${READER}"]`).filter({ visible: true }).first(),
    platform,
  );
  await expect(page).toHaveURL(READER);
}

async function openFrom(
  page: Page,
  platform: Platform | undefined,
  origin: string,
): Promise<void> {
  await askForBookFrom(page, platform, origin);
  await waitForTheBook(page);
}

function openFromHistory(
  page: Page,
  platform: Platform | undefined,
): Promise<void> {
  return openFrom(page, platform, HISTORY);
}

/** Lets the timers already due run, as one started later with no delay ends after them. */
async function startedTimersEnd(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      }),
  );
}

async function followToBook(page: Page, path: string): Promise<void> {
  await followInApp(page, path);
  await waitForTheBook(page);
}

async function holdHistoryBacks(page: Page): Promise<JSHandle<() => void>> {
  return page.evaluateHandle(() => {
    const goBack = history.back.bind(history);
    const held: (() => void)[] = [];
    history.back = () => {
      held.push(goBack);
    };
    return () => {
      history.back = goBack;
      for (const back of held.splice(0)) {
        back();
      }
    };
  });
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto(LIBRARY);
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
}

async function selectASeries(page: Page): Promise<void> {
  await openLibrary(page);
  await selectByLongPress(
    page,
    page.getByRole("list", { name: "Series" }).getByRole("listitem").nth(1),
  );
  await expect(page.getByText("1 selected").first()).toBeVisible();
}

async function openFromQuickOpen(page: Page): Promise<void> {
  await page.keyboard.press("Control+k");
  await panelAtRest(page);
  const quickOpen = page.getByRole("dialog", { name: "Quick open" });
  await quickOpen.locator("input").fill(SERIES_TITLE);
  await quickOpen
    .getByRole("option", { name: new RegExp(SERIES_TITLE) })
    .first()
    .click();
  await expect(page).toHaveURL(ANY_READER);
  await waitForTheBook(page);
}

async function openFromSeriesPage(page: Page): Promise<void> {
  await openLibrary(page);
  await followInApp(page, SERIES_PAGE);
  await page
    .locator(`a[href="${READER}"]`)
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(READER);
  await waitForTheBook(page);
}

async function expectBackAndGestureAgree(
  page: Page,
  origin: string,
  label: string,
): Promise<void> {
  const shown = page.url();
  const back = page.getByRole("link", { name: label, exact: true });

  await pressControl(back);
  await expect(page).toHaveURL(origin);
  await page.goForward();
  await expect(page).toHaveURL(shown);
  await waitForTheBook(page);
  await page.goBack();
  await expect(page).toHaveURL(origin);
}

/** A narrow window's sheet lists it as a link and every other menu as one of its items. */
function libraryInTheBooksMenu(page: Page): Locator {
  const name = "Back to the library";
  return page
    .getByRole("menuitem", { name })
    .or(page.getByRole("link", { name }));
}

async function openTheBooksMenu(page: Page): Promise<void> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  await panelAtRest(page);
  await expect(libraryInTheBooksMenu(page)).toBeVisible();
}

/** Makes both in one task, so the tap's own move has yet to arrive when Back is made. */
async function tapLibraryThenBack(page: Page): Promise<void> {
  await libraryInTheBooksMenu(page).evaluate((link: HTMLElement) => {
    link.click();
    history.back();
  });
}

/** Outlives the frame a link's own move could still be waiting for. */
async function expectToStayOn(page: Page, url: string): Promise<void> {
  await expect(page).toHaveURL(url);
  await appPageShown(page);
  await framesPassed(page);
  await expect(page).toHaveURL(url);
}

async function tapPageBack(page: Page): Promise<void> {
  await page
    .getByRole("main")
    .locator("a[data-back-link]")
    .filter({ visible: true })
    .first()
    .click();
}

async function expectPageBackAndGestureAgree(
  page: Page,
  open: () => Promise<void>,
  origin: string,
): Promise<void> {
  await open();
  await tapPageBack(page);
  await expect(page).toHaveURL(origin);

  await open();
  await page.goBack();
  await expect(page).toHaveURL(origin);
}

const onAndroid = freshSampleLibraryOn("android");
const onLinux = freshSampleLibraryOn("linux");

test.use({ backend: onAndroid.backend });

test.beforeEach(() => {
  onAndroid.startAfresh();
  onLinux.startAfresh();
});

test.describe(
  "going back from the reader on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's back gesture");
      await serveSampleArt(page);
    });

    test("returns to the series page the book was opened from", async ({
      page,
    }) => {
      await openFromSeriesPage(page);

      await page.goBack();

      await expect(page).toHaveURL(SERIES_PAGE);
    });

    test("leaves no reader under the series page when Back is tapped", async ({
      page,
    }) => {
      await openFromSeriesPage(page);
      await pressControl(page.getByRole("link", { name: /^Back to / }));
      await expect(page).toHaveURL(SERIES_PAGE);

      await page.goBack();

      await expect(page).toHaveURL(LIBRARY);
    });

    test("takes Back and the gesture to the series page it was opened from", async ({
      page,
    }) => {
      await openFromSeriesPage(page);

      await expectBackAndGestureAgree(
        page,
        SERIES_PAGE,
        `Back to ${SERIES_TITLE}`,
      );
    });

    test("takes Back and the gesture to the library a book was continued from", async ({
      page,
    }) => {
      await openLibrary(page);
      await followToBook(page, READER);

      await expectBackAndGestureAgree(page, LIBRARY, "Back to the library");
    });

    test("takes Back and the gesture to History", async ({ page }) => {
      await openLibrary(page);
      await followInApp(page, HISTORY);
      await page
        .locator(`a[href="${READER}"]`)
        .filter({ visible: true })
        .first()
        .click();
      await expect(page).toHaveURL(READER);
      await waitForTheBook(page);

      await expectBackAndGestureAgree(page, HISTORY, "Back to History");
    });

    test("still goes back to History after a visit to the series page and back", async ({
      page,
    }) => {
      await openLibrary(page);
      await followInApp(page, HISTORY);
      await page
        .locator(`a[href="${READER}"]`)
        .filter({ visible: true })
        .first()
        .click();
      await expect(page).toHaveURL(READER);
      await waitForTheBook(page);
      await followInApp(page, SERIES_PAGE);
      await page.goBack();
      await expect(page).toHaveURL(READER);
      await waitForTheBook(page);

      await expectBackAndGestureAgree(page, HISTORY, "Back to History");
    });

    test("takes Back and the gesture to History after jumping to another book", async ({
      page,
    }) => {
      await openFrom(page, "android", HISTORY);
      await page.keyboard.press("g");
      await panelAtRest(page);
      await page
        .getByRole("dialog")
        .locator(`a[href="${NEXT_READER}"]`)
        .click();
      await expect(page).toHaveURL(NEXT_READER);
      await waitForTheBook(page);

      await expectBackAndGestureAgree(page, HISTORY, "Back to History");
    });

    test("takes Back and the gesture to the page Quick open was opened over", async ({
      page,
    }) => {
      await openLibrary(page);
      await openFromQuickOpen(page);

      await expectBackAndGestureAgree(page, LIBRARY, "Back to the library");
    });

    test("leaves no extra Back step under a book opened from Quick open", async ({
      page,
    }) => {
      await openLibrary(page);
      await followInApp(page, HISTORY);
      await openFromQuickOpen(page);

      await page.goBack();
      await expect(page).toHaveURL(HISTORY);
      await page.goBack();

      await expect(page).toHaveURL(LIBRARY);
    });

    test("takes Back and the gesture to the series page after moving on to the next chapter", async ({
      page,
    }) => {
      await openFromSeriesPage(page);
      await pressControl(page.getByRole("link", { name: /^Next chapter/ }));
      await expect(page).toHaveURL(NEXT_READER);
      await waitForTheBook(page);

      await expectBackAndGestureAgree(
        page,
        SERIES_PAGE,
        `Back to ${SERIES_TITLE}`,
      );
    });

    test("puts the series page in the reader's place when the app opened straight into the book", async ({
      page,
    }) => {
      await page.goto(READER);
      await waitForTheBook(page);
      await pressControl(
        page.getByRole("link", {
          name: `Back to ${SERIES_TITLE}`,
          exact: true,
        }),
      );
      await expect(page).toHaveURL(SERIES_PAGE);

      await page.goBack();

      await expect(page).not.toHaveURL(READER);
    });

    test("leaves no selection step under a book linked to while series are selected", async ({
      page,
    }) => {
      await selectASeries(page);

      await followToBook(page, READER);
      await page.goBack();
      await expect(page).toHaveURL(LIBRARY);
      await page.goBack();

      expect(page.url()).toBe("about:blank");
    });

    test("leaves no extra Back step under a book linked to while the last selection's step back is on its way", async ({
      page,
    }) => {
      await selectASeries(page);
      const releaseBacks = await holdHistoryBacks(page);
      await page.getByRole("button", { name: "Cancel selecting" }).click();
      await expect(page.getByText("1 selected")).toHaveCount(0);
      await selectByLongPress(
        page,
        page.getByRole("list", { name: "Series" }).getByRole("listitem").nth(1),
      );
      await expect(page.getByText("1 selected").first()).toBeVisible();

      await clickLinkTo(page, READER);
      await releaseBacks.evaluate((release) => {
        release();
      });
      await expect(page).toHaveURL(READER);
      await waitForTheBook(page);
      await page.goBack();
      await expect(page).toHaveURL(LIBRARY);
      await page.goBack();

      expect(page.url()).toBe("about:blank");
    });

    test("leaves no selection or Quick open step under a book opened from Quick open while series are selected", async ({
      page,
    }) => {
      await selectASeries(page);

      await openFromQuickOpen(page);
      await page.goBack();
      await expect(page).toHaveURL(LIBRARY);
      await page.goBack();

      expect(page.url()).toBe("about:blank");
    });
  },
);

test.describe(
  "the back gesture and Back on Android's other pages",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's back gesture");
      await serveSampleArt(page);
    });

    test("agree on a series page", async ({ page }) => {
      await expectPageBackAndGestureAgree(
        page,
        async () => {
          await openLibrary(page);
          await followInApp(page, SERIES_PAGE);
        },
        LIBRARY,
      );
    });

    test("agree on a volume page", async ({ page }) => {
      await expectPageBackAndGestureAgree(
        page,
        async () => {
          await openLibrary(page);
          await followInApp(page, VOLUME_SERIES_PAGE);
          await followInApp(page, VOLUME_PAGE);
        },
        VOLUME_SERIES_PAGE,
      );
    });

    test("agree on a Settings page", async ({ page }) => {
      await expectPageBackAndGestureAgree(
        page,
        async () => {
          await openLibrary(page);
          await followInApp(page, SETTINGS);
          await followInApp(page, APPEARANCE);
        },
        SETTINGS,
      );
    });
  },
);

test.describe(
  "going back from the reader on every platform",
  { tag: "@native" },
  () => {
    test.use({ backend: onLinux.backend });

    test.beforeEach(async ({ page }) => {
      await serveSampleArt(page);
    });

    test("goes back to History from a book returned to through its series and another book", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      await followInApp(page, SERIES_PAGE);
      await pressLink(
        page.locator(`a[href="${READER}"]`).filter({ visible: true }).first(),
        platform,
      );
      await expect(page).toHaveURL(READER);
      await waitForTheBook(page);
      await expect(
        page.getByRole("link", { name: `Back to ${SERIES_TITLE}` }),
      ).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(SERIES_PAGE);
      await page.goBack();
      await expect(page).toHaveURL(READER);
      await waitForTheBook(page);

      const back = page.getByRole("link", { name: "Back to History" });
      await expect(back).toHaveAttribute("href", HISTORY);
      await pressLink(back, platform);

      await expect(page).toHaveURL(HISTORY);
    });

    test("goes back one page when Back is activated twice in a row", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      const backs = await countHistoryBacks(page);
      const back = page.getByRole("link", { name: "Back to History" });

      await back.evaluate((link: HTMLElement) => {
        link.click();
        link.click();
      });

      await expect(page).toHaveURL(HISTORY);
      expect(await backs.evaluate(({ count }) => count)).toBe(1);
    });

    test("goes back to History when Back follows a tap on Back to the library at once", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      await openTheBooksMenu(page);

      await tapLibraryThenBack(page);

      await expectToStayOn(page, HISTORY);
    });

    test("returns to the book from the library opened in it", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      await openTheBooksMenu(page);
      await libraryInTheBooksMenu(page).click();
      await expect(page).toHaveURL(LIBRARY);
      await appPageShown(page);

      await page.goBack();

      await expect(page).toHaveURL(READER);
      await waitForTheBook(page);
    });

    test("goes back one page when Escape is pressed twice in a row", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      const backs = await countHistoryBacks(page);

      await Promise.all([
        page.keyboard.press("Escape"),
        page.keyboard.press("Escape"),
      ]);

      await expect(page).toHaveURL(HISTORY);
      expect(await backs.evaluate(({ count }) => count)).toBe(1);
    });

    test("goes back to History from the end of a book", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      await page.keyboard.press("End");
      const finished = page.getByRole("heading", {
        level: 2,
        name: / finished$/,
      });
      await expect(async () => {
        await page.keyboard.press("ArrowRight");
        await expect(finished).toBeVisible({ timeout: 1000 });
      }).toPass();

      const backs = await countHistoryBacks(page);
      const back = page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: "Back to History" });
      await pressLink(back, platform);

      await expect(page).toHaveURL(HISTORY);
      expect(await backs.evaluate(({ count }) => count)).toBe(1);
    });

    test("goes back to the search results with their query", async ({
      page,
      platform,
    }) => {
      await page.goto(SEARCH_WITH_QUERY);
      await expect(
        page.getByRole("heading", { level: 1, name: "Search" }),
      ).toBeAttached();
      await followToBook(page, READER);

      const backs = await countHistoryBacks(page);
      await pressLink(
        page.getByRole("link", { name: "Back", exact: true }),
        platform,
      );

      await expect(page).toHaveURL(SEARCH_WITH_QUERY);
      expect(await backs.evaluate(({ count }) => count)).toBe(1);
    });

    test("goes back to the book another book was opened over", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      await followToBook(page, NEXT_READER);

      const back = page.getByRole("link", { name: "Back", exact: true });
      await expect(back).toHaveAttribute("href", READER);
      await pressLink(back, platform);

      await expect(page).toHaveURL(READER);
    });

    test("tries again when going back starts no navigation", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      await page.evaluate(() => {
        const goBack = history.back.bind(history);
        history.back = () => {
          history.back = goBack;
          const state: unknown = history.state;
          dispatchEvent(new PopStateEvent("popstate", { state }));
        };
      });
      const back = page.getByRole("link", { name: "Back to History" });
      await pressLink(back, platform);
      await startedTimersEnd(page);

      await pressLink(back, platform);

      await expect(page).toHaveURL(HISTORY);
    });

    test("puts the series page in the reader's place when nothing is beneath it", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);
      await page.evaluate(() => {
        history.back = () => undefined;
      });

      await pressLink(
        page.getByRole("link", { name: "Back to History" }),
        platform,
      );

      await expect(page).toHaveURL(SERIES_PAGE);
    });

    test("names the Back to History row in the keyboard shortcuts", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);

      await page.keyboard.press("?");

      await expect(
        page.getByRole("dialog").getByText("Back to History", { exact: true }),
      ).toBeVisible();
    });
  },
);

test.describe("going back from a book while another page is on its way", () => {
  let overview: Promise<void> | undefined;
  let whatsNew: Promise<void> | undefined;
  let isAboutAsked = false;
  test.use({
    backend: {
      ...onLinux.backend,
      seriesOverview: async (id) => {
        await overview;
        return onLinux.backend.seriesOverview(id);
      },
      whatsNew: async () => {
        isAboutAsked = whatsNew !== undefined;
        await whatsNew;
        return onLinux.backend.whatsNew();
      },
    },
  });

  test.beforeEach(() => {
    overview = undefined;
    whatsNew = undefined;
    isAboutAsked = false;
  });

  test("goes back one page when Back is activated twice", async ({ page }) => {
    await serveSampleArt(page);
    await openLibrary(page);
    await followInApp(page, SERIES_PAGE);
    await page
      .locator(`a[href="${READER}"]`)
      .filter({ visible: true })
      .first()
      .click();
    await expect(page).toHaveURL(READER);
    await waitForTheBook(page);
    const backs = await countHistoryBacks(page);
    const seriesAnswers = Promise.withResolvers<undefined>();
    overview = seriesAnswers.promise;
    whatsNew = new Promise(() => undefined);
    await clickLinkTo(page, ABOUT);
    await expect.poll(() => isAboutAsked).toBe(true);

    await page.evaluate(async (title) => {
      const taskEnds = (): Promise<void> =>
        new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      const pressBack = (): void => {
        [...document.querySelectorAll<HTMLElement>("main a[href]")]
          .find((link) => link.ariaLabel?.startsWith(`Back to ${title}`))
          ?.click();
      };
      const arrived = new Promise((resolve) => {
        addEventListener("popstate", resolve, { once: true });
      });
      pressBack();
      await arrived;
      await taskEnds();
      await taskEnds();
      pressBack();
    }, SERIES_TITLE);
    seriesAnswers.resolve(undefined);

    await expect(
      page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
    ).toBeVisible();
    await expect(page).toHaveURL(SERIES_PAGE);
    expect(await backs.evaluate(({ count }) => count)).toBe(1);
  });
});

test.describe(
  "going back from the reader on an iPad",
  { tag: "@native" },
  () => {
    testOnlyInItsWebview("ios");

    test.use({
      backend: sampleLibraryOn("ios"),
      platform: "ios",
      viewport: TABLET,
      hasTouch: true,
      isMobile: true,
    });

    test.beforeEach(async ({ page }) => {
      await serveSampleArt(page);
    });

    test("leaves the series name out of Back when the book was opened from its series page", async ({
      page,
      platform,
    }) => {
      await openFrom(page, platform, SERIES_PAGE);

      await expect(
        page
          .getByRole("link", { name: `Back to ${SERIES_TITLE}`, exact: true })
          .getByText(SERIES_TITLE),
      ).toHaveCount(0);
      await expect(
        page
          .getByRole("button", { name: /Jump to a book/ })
          .getByText(SERIES_TITLE),
      ).toBeVisible();
    });

    test("leaves the series name out of Back when the book was opened from History", async ({
      page,
      platform,
    }) => {
      await openFromHistory(page, platform);

      await expect(
        page.getByRole("link", { name: "Back to History", exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("link", { name: "Back to History", exact: true })
          .getByText(SERIES_TITLE),
      ).toHaveCount(0);
    });
  },
);

const SAMPLE_BACKEND = sampleLibraryOn("linux");

function refusing(failure: CommandFailure): FakeBackend {
  return {
    ...SAMPLE_BACKEND,
    openBook: (id, undecodable) => {
      if (id === BOOK_THAT_CANNOT_BE_READ) {
        throw failure;
      }
      return SAMPLE_BACKEND.openBook(id, undecodable);
    },
    bookFile: () => ({ name: "Sample Series 04 v03.cbr", fileType: "cbr" }),
  };
}

function problemHeading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name });
}

test.describe(
  "going back from a book that cannot be opened",
  { tag: "@native" },
  () => {
    test.describe("because its type is unsupported", () => {
      test.use({
        backend: refusing(
          new CommandFailure({
            code: "bookTypeUnsupported",
            message: "the book's file is of a type this version can't read",
          }),
        ),
      });

      test("goes back to History", async ({ page, platform }) => {
        await serveSampleArt(page);
        await askForBookFrom(page, platform, HISTORY);
        await expect(
          problemHeading(page, "Omnileaf can’t open this file"),
        ).toBeVisible();

        await pressLink(
          page.getByRole("link", { name: "Back to History" }),
          platform,
        );

        await expect(page).toHaveURL(HISTORY);
      });
    });

    test.describe("because its file is missing", () => {
      test.use({
        backend: refusing(
          new CommandFailure({
            code: "bookNotFound",
            message: "the book's file is not where it was",
          }),
        ),
      });

      test("goes back to History from the bar", async ({ page, platform }) => {
        await serveSampleArt(page);
        await askForBookFrom(page, platform, HISTORY);
        await expect(
          problemHeading(page, "This book isn’t in your library"),
        ).toBeVisible();

        await pressLink(
          page.getByRole("link", { name: "Back to History" }).first(),
          platform,
        );

        await expect(page).toHaveURL(HISTORY);
      });

      test("goes back to History from its button", async ({
        page,
        platform,
      }) => {
        await serveSampleArt(page);
        await askForBookFrom(page, platform, HISTORY);
        await expect(
          problemHeading(page, "This book isn’t in your library"),
        ).toBeVisible();

        await pressLink(
          page.getByRole("link", { name: "Back to History" }).last(),
          platform,
        );

        await expect(page).toHaveURL(HISTORY);
      });
    });
  },
);

const BOOK_ASKED_FOR = sampleBookId(4, 3);

const WAYS_BACK_WHILE_OPENING: readonly {
  readonly look: Platform;
  readonly shortcut: string;
}[] = [
  { look: "linux", shortcut: "Alt+ArrowLeft" },
  { look: "windows", shortcut: "Alt+ArrowLeft" },
  { look: "macos", shortcut: "Meta+BracketLeft" },
];

for (const { look, shortcut } of WAYS_BACK_WHILE_OPENING) {
  test.describe(`going back while a book is still opening on ${look}`, () => {
    const shown = sampleLibraryOn(look);
    let opening = Promise.withResolvers<undefined>();
    let asked: string[] = [];
    let closed: string[] = [];

    test.use({
      backend: {
        ...shown,
        openBook: async (id, undecodable) => {
          asked.push(id);
          await opening.promise;
          return shown.openBook(id, undecodable);
        },
        closeBook: (id) => {
          closed.push(id);
          return null;
        },
      },
    });

    test.beforeEach(async ({ page }) => {
      opening = Promise.withResolvers<undefined>();
      asked = [];
      closed = [];
      await serveSampleArt(page);
    });

    test.afterEach(() => {
      opening.resolve(undefined);
    });

    const ways: readonly {
      readonly name: string;
      readonly goBack: (page: Page) => Promise<void>;
    }[] = [
      { name: "Escape", goBack: (page) => page.keyboard.press("Escape") },
      { name: shortcut, goBack: (page) => page.keyboard.press(shortcut) },
      { name: "the mouse's back button", goBack: pressMouseBack },
    ];

    for (const { name, goBack } of ways) {
      test(`cancels the opening and goes back once with ${name}`, async ({
        page,
        platform,
      }) => {
        await askForBookFrom(page, platform, HISTORY);
        await waitForTheOpeningScreen(page);
        await expect.poll(() => asked).toEqual([BOOK_ASKED_FOR]);
        const backs = await countHistoryBacks(page);
        const leftToTheWebview = await countPressesLeftToTheWebview(page);

        await goBack(page);

        await expect(page).toHaveURL(HISTORY);
        await expect(
          page.getByRole("heading", { level: 1, name: "History" }),
        ).toBeFocused();

        opening.resolve(undefined);

        await expect.poll(() => closed).toEqual([BOOK_ASKED_FOR]);
        await expect(page).toHaveURL(HISTORY);
        expect(await backs.evaluate(({ count }) => count)).toBe(1);
        expect(await leftToTheWebview.evaluate(({ count }) => count)).toBe(0);
        expect(asked).toEqual([BOOK_ASKED_FOR]);
      });
    }
  });
}
