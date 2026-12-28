import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import { emitFakeEvent, type FakeChannel } from "./fake-backend.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { sampleLibraryOn } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  pixelAt,
  screenshotPixels,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";

const SMALLEST_SCALE = 0.85;
const CORNER_PX = 45;
const LIFT = "rgba(0, 0, 0, 0.15) 0px 4px 8px 3px";
const A_THIRD = 1 / 3;
const EDGE_MARGIN_PX = 8;
const PRIVACY = "/settings/privacy";
const PERMISSIONS = "/settings/privacy/permissions";
const COMMIT_MS = 450;
const BEFORE_THE_COMMIT_ENDS_MS = COMMIT_MS - 50;
const PAST_THE_COMMIT_MS = 100;
const COMMIT_PLAYED_MS = COMMIT_MS + PAST_THE_COMMIT_MS;
const SETTINGS = "/settings";
const SETTINGS_TITLE = "Settings";
const PRIVACY_TITLE = "Privacy and security";
const LIGHT_SCRIM = "rgba(0, 0, 0, 0.32)";
const PRIVACY_ONLY_TEXT = "Crash reports";
const PHONE = { width: 412, height: 700 };
const VOLUMES_SERIES = `/series/${sampleSeriesId(21)}`;
const VOLUME_PAGE = `${VOLUMES_SERIES}/volume/2`;
const SEARCH = "/search?q=Sample";
const LIBRARY = "/";
const CREDITED_SERIES = `/series/${sampleSeriesId(4)}`;
const SERIES_DOWN = 250;
const LIBRARY_DOWN = 900;
const SCROLL_SLACK_PX = 2;
const LONG_LIBRARY = sampleSeries(400);

const SPRING_BACK_SETTLED_MS = 400;
const PAUSED_AFTER_MS = 1000;
const EDITED_TITLE = "Sample Series Renamed";
const SERIES_DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;
const backSwipes = new BackSwipes();
let systemReducedMotions: FakeChannel<boolean> | undefined;

test.use({
  platform: "android",
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    watchBackSwipes: backSwipes.watch,
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

test.beforeEach(() => {
  backSwipes.forget();
  systemReducedMotions = undefined;
});

async function reportSystemReducedMotion(isReduced: boolean): Promise<void> {
  await expect.poll(() => systemReducedMotions).toBeDefined();
  await systemReducedMotions?.send(isReduced);
}

async function expectNoPreviewLeft(page: Page): Promise<void> {
  const main = page.getByRole("main");
  await expect(main).toHaveCSS("transform", "none");
  await expect(main).toHaveCSS("border-top-left-radius", "0px");
  await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
  await expect(page.locator("[data-leaving-screen]")).toHaveCount(0);
}

async function expectArrivedAt(
  page: Page,
  path: string,
  heading: string,
): Promise<void> {
  await expect(page).toHaveURL(path);
  await expect(
    page
      .getByRole("main")
      .getByRole("heading", { level: 1, name: heading, exact: true }),
  ).toBeFocused();
}

async function pauseTheClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.clock.pauseAt(
    (await page.evaluate(() => Date.now())) + PAUSED_AFTER_MS,
  );
}

async function openInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page).toHaveURL(path);
}

async function openFromSettings(page: Page, path: string): Promise<void> {
  test.skip(
    viewportOf(page).width >= EXPANDED_MIN_WIDTH,
    "Settings opens its pages beside the list on a wide screen",
  );
  await page.goto(SETTINGS);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await openInApp(page, path);
}

async function openPrivacyFromSettings(page: Page): Promise<void> {
  await openFromSettings(page, PRIVACY);
}

async function widthOf(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => main.clientWidth);
}

interface Placement {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

async function placementOf(
  page: Page,
  screen: Locator = page.getByRole("main"),
): Promise<Placement> {
  return screen.evaluate((element) => {
    const { a, e, f } = new DOMMatrixReadOnly(
      getComputedStyle(element).transform,
    );
    return { scale: a, x: e, y: f };
  });
}

async function colourAt(page: Page, x: number, y: number): Promise<number[]> {
  const clip = { x: Math.round(x), y: Math.round(y), width: 1, height: 1 };
  return pixelAt(await screenshotPixels(page, clip), 0, 0);
}

async function shadowOf(screen: Locator): Promise<string> {
  return screen.evaluate((element) => getComputedStyle(element).boxShadow);
}

test("shrinks a page swiped from the left to 85% and moves it to 8 px from the right edge, lifted and with round corners", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  const width = await widthOf(page);
  await backSwipes.send(started());

  await backSwipes.send(moved(1));

  const shift = (width - width * SMALLEST_SCALE) / 2 - EDGE_MARGIN_PX;
  await expect.poll(async () => (await placementOf(page)).x).toBeCloseTo(shift);
  expect((await placementOf(page)).scale).toBeCloseTo(SMALLEST_SCALE);
  await expect(page.getByRole("main")).toHaveCSS(
    "border-top-left-radius",
    `${String(CORNER_PX)}px`,
  );
  expect(await shadowOf(page.getByRole("main"))).toContain(LIFT);
});

test("has shrunk most of the way, with its corners fully round, a third into the swipe", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await backSwipes.send(started());

  await backSwipes.send(moved(A_THIRD));

  await expect(page.getByRole("main")).toHaveCSS(
    "border-top-left-radius",
    `${String(CORNER_PX)}px`,
  );
  expect((await placementOf(page)).scale).toBeCloseTo(0.885, 2);
});

test("moves a page swiped from the right toward the left edge", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  const width = await widthOf(page);
  await backSwipes.send(started({ edge: "right" }));

  await backSwipes.send(moved(1, { edge: "right" }));

  const shift = EDGE_MARGIN_PX - (width - width * SMALLEST_SCALE) / 2;
  await expect.poll(async () => (await placementOf(page)).x).toBeCloseTo(shift);
  expect((await placementOf(page)).scale).toBeCloseTo(SMALLEST_SCALE);
});

test("follows the finger down the screen", async ({ page }) => {
  await openPrivacyFromSettings(page);
  await backSwipes.send(started());

  await backSwipes.send(moved(1, { touchY: 0.9 }));

  await expect.poll(async () => (await placementOf(page)).y).toBeGreaterThan(0);
});

test("shows the page it goes back to behind the shrinking page, dimmed", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await backSwipes.send(started());

  await backSwipes.send(moved(0.5));

  const behind = page.locator("[data-previous-screen]");
  await expect(behind.locator("h1")).toHaveText(SETTINGS_TITLE);
  await expect(behind).not.toContainText(PRIVACY_ONLY_TEXT);
  await expect(behind.locator("div").last()).toHaveCSS(
    "background-color",
    LIGHT_SCRIM,
  );
});

test("keeps the page behind still and full size from the start of the swipe to the end", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await settle(page.getByRole("main"));
  const place = await page.getByRole("main").boundingBox();
  const copy = page.locator("[data-previous-screen] [data-screen-copy]");

  await backSwipes.send(started());
  await expect.poll(() => copy.boundingBox()).toEqual(place);
  await backSwipes.send(moved(1));

  await expect
    .poll(async () => (await placementOf(page)).scale)
    .toBeCloseTo(SMALLEST_SCALE);
  expect(await copy.boundingBox()).toEqual(place);
});

test("springs the page back and takes the page behind away when the gesture is cancelled", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await pauseTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));

  await backSwipes.send({ kind: "cancelled" });
  await page.clock.runFor(SPRING_BACK_SETTLED_MS);

  await expect(page.getByRole("main")).toHaveCSS("transform", "none");
  await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
});

test("lets the page leave and settles the page behind in its place once back goes through", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await pauseTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));
  await expect
    .poll(async () => (await placementOf(page)).scale)
    .toBeCloseTo(SMALLEST_SCALE);
  const leftByTheGesture = await placementOf(page);

  await page.goBack();

  await expectArrivedAt(page, SETTINGS, SETTINGS_TITLE);
  await expect(page.getByRole("main")).toHaveCSS("transform", "none");
  await expect(page.locator("[data-leaving-screen] h1").first()).toHaveText(
    PRIVACY_TITLE,
  );
  const leaving = page.locator("[data-leaving-screen] > div").last();
  expect(await placementOf(page, leaving)).toEqual(leftByTheGesture);
  await expect(leaving).toHaveCSS(
    "border-top-left-radius",
    `${String(CORNER_PX)}px`,
  );
  expect(await shadowOf(leaving)).toContain(LIFT);
  await page.clock.runFor(BEFORE_THE_COMMIT_ENDS_MS);
  await expect(page.locator("[data-leaving-screen]")).toBeAttached();
  await page.clock.runFor(PAST_THE_COMMIT_MS);
  await expectNoPreviewLeft(page);
});

test("shows the page before the one gone back to behind a second gesture that starts as the leave plays", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await openInApp(page, PERMISSIONS);
  await pauseTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(1));
  await page.goBack();
  await expect(page).toHaveURL(PRIVACY);
  await expect(page.locator("[data-leaving-screen]")).toBeAttached();

  await backSwipes.send(started());
  await backSwipes.send(moved(0.5));

  await expect(page.locator("[data-previous-screen] h1").first()).toHaveText(
    SETTINGS_TITLE,
  );
});

test("neither shrinks nor moves the page when reduced motion is on", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPrivacyFromSettings(page);
  await backSwipes.send(started());

  await backSwipes.send(moved(1, { touchY: 0.9 }));

  await expect(page.getByRole("main")).toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
  await expect(page.getByRole("main")).toHaveCSS(
    "border-top-left-radius",
    "0px",
  );
});

test("neither shrinks nor moves the page once the phone removes animations with the app open", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await reportSystemReducedMotion(true);
  await backSwipes.send(started());

  await backSwipes.send(moved(1, { touchY: 0.9 }));

  await expect(page.getByRole("main")).toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
  await expect(page.getByRole("main")).toHaveCSS(
    "border-top-left-radius",
    "0px",
  );
});

test("shrinks the page again once the phone gives animations back, though the app opened with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPrivacyFromSettings(page);
  await reportSystemReducedMotion(false);
  await backSwipes.send(started());

  await backSwipes.send(moved(1, { touchY: 0.9 }));

  await expect(page.getByRole("main")).not.toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
});

for (const { name, path, scale, cornerPx, title } of [
  {
    name: "Reduce motion",
    path: "/settings/accessibility",
    scale: 1,
    cornerPx: 0,
    title: "keeps the page full size with Reduce motion turned on in the app",
  },
  {
    name: "Navigation",
    path: "/settings/advanced/animations",
    scale: 1,
    cornerPx: 0,
    title: "keeps the page full size with Navigation turned off in the app",
  },
  {
    name: "Sheets and menus",
    path: "/settings/advanced/animations",
    scale: SMALLEST_SCALE,
    cornerPx: CORNER_PX,
    title: "shrinks the page with only Sheets and menus turned off in the app",
  },
]) {
  test(title, async ({ page }) => {
    await openFromSettings(page, path);
    const setting = page.getByRole("switch", { name });
    const wasOn = await setting.isChecked();
    await setting.click();
    await expect(setting).toBeChecked({ checked: !wasOn });
    await backSwipes.send(started());

    await backSwipes.send(moved(1, { touchY: 0.9 }));

    await expect(page.getByRole("main")).toHaveCSS(
      "border-top-left-radius",
      `${String(cornerPx)}px`,
    );
    expect((await placementOf(page)).scale).toBeCloseTo(scale, 2);
  });
}

test("puts the screen back when a finished back gesture closes something on the screen without leaving it", async ({
  page,
}) => {
  await page.goto("/settings/privacy");
  const screen = page.getByRole("main");
  await page.evaluate(() => {
    history.pushState(history.state, "", location.href);
  });
  await pauseTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send({ kind: "moved", progress: 0.3 });
  await expect(screen).not.toHaveCSS("transform", "none");

  await page.goBack();
  await page.clock.runFor(SPRING_BACK_SETTLED_MS);

  await expect(screen).toHaveCSS("transform", "none");
  await expect(screen).toHaveCSS("border-top-left-radius", "0px");
  expect(new URL(page.url()).pathname).toBe("/settings/privacy");
});

test("leaves no preview once back goes through, even when the gesture's last moves arrive after the page steps back", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await pauseTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(0.6));

  await page.goBack();
  await backSwipes.send(moved(0.6));
  await expectArrivedAt(page, SETTINGS, SETTINGS_TITLE);
  await page.clock.runFor(COMMIT_PLAYED_MS);

  await expectNoPreviewLeft(page);
});

test("leaves no preview once the gesture is cancelled, even when moves arrive after it", async ({
  page,
}) => {
  await openPrivacyFromSettings(page);
  await pauseTheClock(page);
  await backSwipes.send(started());
  await backSwipes.send(moved(0.6));

  await backSwipes.send({ kind: "cancelled" });
  await backSwipes.send(moved(0.3));
  await page.clock.runFor(SPRING_BACK_SETTLED_MS);

  await expectNoPreviewLeft(page);
});

test.describe("a back gesture the page keeps for itself", () => {
  const shelf = new FakeShelf([{ state: "notStarted" }]);

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo("android"),
      seriesOverview: (id) => shelf.backend().seriesOverview(id),
      seriesBooks: (id, listing, after) =>
        shelf.backend().seriesBooks(id, listing, after),
      keepsDetailEdits: () => true,
      seriesDetails: () => SERIES_DETAILS,
      editSeriesDetailsUndoable: () => null,
      watchBackSwipes: backSwipes.watch,
    },
  });

  test("shows no edit page behind a series that the edit page was closed into", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= EXPANDED_MIN_WIDTH,
      "Edit details opens as a dialog on a wide screen",
    );
    await page.goto(`/series/${SERIES_ID}/edit`);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(`/series/${SERIES_ID}`);
    await expect(
      page.getByRole("main").getByRole("heading", { level: 1 }),
    ).toHaveText(SERIES_TITLE);

    await backSwipes.send(started());
    await backSwipes.send(moved(0.5));

    await expect(page.locator("[data-previous-screen]")).toBeVisible();
    await expect(page.locator("[data-previous-screen] h1")).toHaveCount(0);
  });

  test("lets no page leave when the page keeps a finished back gesture for itself", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= EXPANDED_MIN_WIDTH,
      "Edit details opens as a dialog on a wide screen",
    );
    await page.goto(`/series/${SERIES_ID}`);
    await page
      .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Edit details…" }).click();
    await page
      .getByRole("main")
      .getByRole("textbox", { name: "Title" })
      .fill(EDITED_TITLE);
    await pauseTheClock(page);
    await backSwipes.send(started());
    await backSwipes.send(moved(0.6));

    await page.goBack();
    await page.clock.runFor(SPRING_BACK_SETTLED_MS);

    await expect(
      page.getByRole("alertdialog", { name: "Discard your changes?" }),
    ).toBeVisible();
    await expectNoPreviewLeft(page);
  });
});

test.describe("going back to a list scrolled down", () => {
  test.use({
    backend: {
      ...sampleLibraryOn("android"),
      watchBackSwipes: backSwipes.watch,
    },
  });

  function scrollTopOf(page: Page): Promise<number> {
    return page.getByRole("main").evaluate((main) => main.scrollTop);
  }

  function scrollTopBehind(page: Page): Promise<number> {
    return page
      .locator("[data-previous-screen] > div > .contents > *")
      .evaluate((copy) => copy.scrollTop);
  }

  async function scrollListDown(
    page: Page,
    down: number = SERIES_DOWN,
  ): Promise<number> {
    await expect
      .poll(() =>
        page.getByRole("main").evaluate((main, top) => {
          main.scrollTo({ top });
          return main.scrollTop;
        }, down),
      )
      .toBeGreaterThanOrEqual(down - SCROLL_SLACK_PX);
    return scrollTopOf(page);
  }

  async function clickInPlace(link: Locator): Promise<void> {
    await link.evaluate((element) => {
      if (element instanceof HTMLElement) {
        element.click();
      }
    });
  }

  async function openSeriesInView(page: Page): Promise<void> {
    await expect
      .poll(() =>
        page.getByRole("main").evaluate((main) => {
          const shown = main.getBoundingClientRect();
          const link = [
            ...main.querySelectorAll<HTMLAnchorElement>("a[href^='/series/']"),
          ].find((candidate) => {
            const box = candidate.getBoundingClientRect();
            return (
              box.height > 0 &&
              box.top > shown.top + shown.height / 3 &&
              box.bottom < shown.bottom
            );
          });
          link?.click();
          return link !== undefined;
        }),
      )
      .toBe(true);
  }

  async function openCreatorFromSeries(page: Page): Promise<void> {
    await openInApp(page, CREDITED_SERIES);
    await clickInPlace(
      page.getByRole("main").locator("a[href^='/creator/']").first(),
    );
    await expect(page).toHaveURL(/\/creator\//);
  }

  function headingShown(page: Page): Locator {
    return page.getByRole("main").locator("h1").first();
  }

  async function headingOf(page: Page): Promise<string> {
    const heading = headingShown(page);
    await expect(heading).toBeVisible();
    return ((await heading.textContent()) ?? "").trim();
  }

  interface LinkInView {
    readonly href: string;
    readonly offset: number;
  }

  function firstLinkInView(page: Page): Promise<LinkInView | undefined> {
    return page.getByRole("main").evaluate((main) => {
      const shown = main.getBoundingClientRect();
      const isPinned = (link: Element): boolean => {
        for (
          let at: Element | null = link;
          at !== null && at !== main;
          at = at.parentElement
        ) {
          if (["sticky", "fixed"].includes(getComputedStyle(at).position)) {
            return true;
          }
        }
        return false;
      };
      const link = [...main.querySelectorAll("a[href]")].find((candidate) => {
        const box = candidate.getBoundingClientRect();
        return (
          box.height > 0 &&
          box.top >= shown.top &&
          box.bottom <= shown.bottom &&
          !isPinned(candidate)
        );
      });
      return link === undefined
        ? undefined
        : {
            href: link.getAttribute("href") ?? "",
            offset: link.getBoundingClientRect().top - shown.top,
          };
    });
  }

  async function linkDrawnInView(page: Page): Promise<LinkInView> {
    await expect.poll(() => firstLinkInView(page)).toBeDefined();
    const link = await firstLinkInView(page);
    if (link === undefined) {
      throw new Error("no link stayed in view");
    }
    return link;
  }

  function offsetOfLink(page: Page, href: string): Promise<number> {
    return page.getByRole("main").evaluate((main, wanted) => {
      const shown = main.getBoundingClientRect();
      const offsets = [...main.querySelectorAll("a[href]")]
        .filter((link) => link.getAttribute("href") === wanted)
        .map((link) => link.getBoundingClientRect().top - shown.top);
      return offsets.reduce(
        (nearest, offset) =>
          Math.abs(offset) < Math.abs(nearest) ? offset : nearest,
        Number.POSITIVE_INFINITY,
      );
    }, href);
  }

  test("shows no Library behind once the library has changed since it was left", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto(LIBRARY);
    await headingOf(page);
    await scrollListDown(page, LIBRARY_DOWN);
    await openSeriesInView(page);
    await expect(page).not.toHaveURL(LIBRARY);
    await headingOf(page);

    await emitFakeEvent(page, "library-changed");
    await backSwipes.send(started());
    await backSwipes.send(moved(0.5));

    await expect(page.locator("[data-previous-screen]")).toBeVisible();
    await expect(page.locator("[data-previous-screen] h1")).toHaveCount(0);
  });

  for (const way of [
    {
      path: "a series",
      open: openSeriesInView,
      arrivesOn: (page: Page, opened: string) =>
        page.getByRole("main").locator(`a[href="${opened}"]:focus`),
    },
    {
      path: "a volume",
      open: (page: Page) => openInApp(page, VOLUME_PAGE),
      arrivesOn: headingShown,
    },
    {
      path: "History and on to a series",
      open: async (page: Page) => {
        await openInApp(page, "/history");
        await openInApp(page, VOLUMES_SERIES);
      },
      arrivesOn: headingShown,
    },
    {
      path: "search results and on to a series",
      open: async (page: Page) => {
        await openInApp(page, SEARCH);
        await openInApp(page, VOLUMES_SERIES);
      },
      arrivesOn: headingShown,
    },
    {
      path: "a series and on to a creator",
      open: openCreatorFromSeries,
      arrivesOn: headingShown,
    },
  ]) {
    test(`shows the Library behind, where it was left, going back from ${way.path} opened from it`, async ({
      page,
    }) => {
      await page.setViewportSize(PHONE);
      await page.goto(LIBRARY);
      const heading = await headingOf(page);
      const leftAt = await scrollListDown(page, LIBRARY_DOWN);
      const shownLink = await linkDrawnInView(page);
      await way.open(page);
      await expect(page).not.toHaveURL(LIBRARY);
      const opened = new URL(page.url()).pathname;
      await pauseTheClock(page);
      await backSwipes.send(started());
      await backSwipes.send(moved(0.6));
      await expect(
        page.locator("[data-previous-screen] h1").first(),
      ).toHaveText(heading);
      await expect.poll(() => scrollTopBehind(page)).toBe(leftAt);

      await page.goBack();

      await expect(page).toHaveURL(LIBRARY);
      await expect(headingShown(page)).toHaveText(heading);
      await expect(way.arrivesOn(page, opened)).toBeFocused();
      await page.clock.runFor(COMMIT_PLAYED_MS);
      await expectNoPreviewLeft(page);
      await page.clock.resume();
      await expect
        .poll(async () =>
          Math.abs(
            (await offsetOfLink(page, shownLink.href)) - shownLink.offset,
          ),
        )
        .toBeLessThanOrEqual(SCROLL_SLACK_PX);
    });
  }

  test("dims the whole Library behind a series, its row of tabs too", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto(LIBRARY);
    const tabs = await boxOf(page.getByRole("tablist", { name: "Categories" }));
    await openInApp(page, VOLUMES_SERIES);
    await settle(page.getByRole("main"));
    await backSwipes.send(started());

    await backSwipes.send(moved(1));

    await expect
      .poll(async () => (await placementOf(page)).scale)
      .toBeCloseTo(SMALLEST_SCALE);
    const tabRow = await colourAt(page, 4, tabs.y + tabs.height / 2);
    expect(tabRow).toEqual(await colourAt(page, 4, tabs.y / 2));
  });

  test("keeps the navigation bar above the shadow of a page that starts to shrink", async ({
    page,
  }) => {
    await page.goto(LIBRARY);
    await openInApp(page, VOLUMES_SERIES);
    await settle(page.getByRole("main"));
    const bar = await boxOf(page.locator("[data-app-navigation]"));
    const besideThePage =
      viewportOf(page).width < MEDIUM_MIN_WIDTH
        ? { x: 4, y: bar.y + 3 }
        : { x: bar.x + bar.width - 3, y: bar.y + bar.height / 2 };
    const atRest = await colourAt(page, besideThePage.x, besideThePage.y);
    await backSwipes.send(started());

    await backSwipes.send(moved(0.02));

    await expect
      .poll(async () => (await placementOf(page)).scale)
      .toBeLessThan(1);
    expect(await colourAt(page, besideThePage.x, besideThePage.y)).toEqual(
      atRest,
    );
  });

  test.describe("with a library long enough for a fast-scroll handle", () => {
    test.use({
      backend: {
        ...sampleLibraryOn("android"),
        librarySeries: pagedSeries(() => LONG_LIBRARY),
        librarySeriesCount: () => LONG_LIBRARY.length,
        watchBackSwipes: backSwipes.watch,
      },
    });

    test("keeps the fast-scroll handle where it was, going back to the Library", async ({
      page,
    }) => {
      await page.setViewportSize(PHONE);
      await page.goto(LIBRARY);
      const heading = await headingOf(page);
      await scrollListDown(page, LIBRARY_DOWN);
      const handle = page.locator("[data-fast-scroll-handle]");
      await expect(handle).toBeAttached();
      const leftAt = await handle.boundingBox();
      await openInApp(page, "/history");
      await pauseTheClock(page);
      await backSwipes.send(started());
      await backSwipes.send(moved(0.6));

      await page.goBack();

      await expectArrivedAt(page, LIBRARY, heading);
      await page.clock.runFor(COMMIT_PLAYED_MS);
      await expectNoPreviewLeft(page);
      await page.clock.resume();
      await expect
        .poll(async () => {
          const box = await handle.boundingBox();
          return Math.max(
            Math.abs((box?.x ?? 0) - (leftAt?.x ?? 0)),
            Math.abs((box?.y ?? 0) - (leftAt?.y ?? 0)),
          );
        })
        .toBeLessThanOrEqual(SCROLL_SLACK_PX);
    });
  });
});

test.describe("going back to a page that takes a while to load", () => {
  const reads: HeldReads = { isHolding: false, waiting: [] };

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo("android"),
      libraryFolders: async () => {
        await answerOnceReleased(reads);
        return { folders: [], next: null };
      },
      watchBackSwipes: backSwipes.watch,
    },
  });

  test.beforeEach(() => {
    releaseEvery(reads);
  });

  test("keeps the page and the page behind as the gesture left them until the page behind arrives, then plays the whole leave", async ({
    page,
  }) => {
    await openPrivacyFromSettings(page);
    await openInApp(page, PERMISSIONS);
    await pauseTheClock(page);
    await backSwipes.send(started());
    await backSwipes.send(moved(0.6));
    const leftByTheGesture = await placementOf(page);
    reads.isHolding = true;

    await page.goBack();

    await expect.poll(() => reads.waiting.length).toBeGreaterThan(0);
    await page.clock.runFor(COMMIT_PLAYED_MS);
    expect(await placementOf(page)).toEqual(leftByTheGesture);
    await expect(page.locator("[data-previous-screen]")).toBeVisible();
    await expect(page.locator("[data-leaving-screen]")).toHaveCount(0);

    releaseEvery(reads);
    await expectArrivedAt(page, PRIVACY, PRIVACY_TITLE);
    await expect(page.locator("[data-leaving-screen]")).toBeAttached();
    await page.clock.runFor(BEFORE_THE_COMMIT_ENDS_MS);
    await expect(page.locator("[data-leaving-screen]")).toBeAttached();
    await page.clock.runFor(PAST_THE_COMMIT_MS);
    await expectNoPreviewLeft(page);
  });

  test("shows the page before the one being gone back to behind a gesture that starts while it loads", async ({
    page,
  }) => {
    await openPrivacyFromSettings(page);
    await openInApp(page, PERMISSIONS);
    await pauseTheClock(page);
    await backSwipes.send(started());
    await backSwipes.send(moved(0.6));
    reads.isHolding = true;
    await page.goBack();
    await expect.poll(() => reads.waiting.length).toBeGreaterThan(0);

    await backSwipes.send(started());
    await backSwipes.send(moved(0.3));

    await expect(page.locator("[data-previous-screen] h1").first()).toHaveText(
      SETTINGS_TITLE,
    );
  });

  test("follows a gesture that starts while the page behind loads, and plays no leave for the first one", async ({
    page,
  }) => {
    await openPrivacyFromSettings(page);
    await openInApp(page, PERMISSIONS);
    await pauseTheClock(page);
    await backSwipes.send(started());
    await backSwipes.send(moved(0.6));
    reads.isHolding = true;
    await page.goBack();
    await expect.poll(() => reads.waiting.length).toBeGreaterThan(0);
    await backSwipes.send(started());
    await backSwipes.send(moved(0.3));
    const placedBySecond = await placementOf(page);

    releaseEvery(reads);

    await expect(
      page.getByRole("main").getByRole("heading", { level: 1 }),
    ).toHaveText(PRIVACY_TITLE);
    await expect(page.locator("[data-leaving-screen]")).toHaveCount(0);
    expect(await placementOf(page)).toEqual(placedBySecond);
  });
});
