import { setTimeout as delay } from "node:timers/promises";

import type { Locator, Page } from "@playwright/test";

import type { LibraryDisplay } from "../../src/lib/ipc/bindings.ts";
import { defaultLibraryView } from "../../src/lib/library/library-view.ts";
import { boxOf, expect, test, tokenColour } from "./fixtures.ts";
import { CommandFailure, emitFakeEvent } from "./fake-backend.ts";
import { answeringLikeAPhone } from "./library-frames.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const BAR_UNDER_ACTIONS = 12;
const SETTLE_MS = 300;
const SLOW_READ_MS = 1500;
const TAB_ROW_HEIGHT = 48;
const BAR_ACTIONS: BarActions = {
  search: [294, 12, 40, 40],
  more: [342, 12, 40, 40],
  targets: ["48px 48px", "48px 48px"],
};
const OFFERED_WITHOUT_SERIES = [
  "Edit categories",
  "Manage tags",
  "Library settings",
];
const OFFERED_WITHOUT_LABELS = ["Edit categories", "Library settings"];

function firstCover(page: Page): Locator {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .first()
    .getByRole("link")
    .first();
}

async function roomAround(
  page: Page,
  lastAction: Locator,
): Promise<readonly [number, number]> {
  const header = await boxOf(page.locator("main header").first());
  const icon = await boxOf(
    page.locator("[data-slot=empty] :is(svg, [data-icon])").first(),
  );
  const action = await boxOf(lastAction);
  const navigation = await boxOf(
    page.getByRole("navigation", { name: "Main" }),
  );
  return [
    Math.round(icon.y - (header.y + header.height)),
    Math.round(navigation.y - (action.y + action.height)),
  ];
}

interface Place {
  readonly top: number;
  readonly height: number;
}

interface HeadFrame {
  readonly header: Place | undefined;
  readonly count: Place | undefined;
  readonly countText: string;
  readonly head: Place | undefined;
  readonly hasTabs: boolean;
  readonly covers: number;
}

declare global {
  interface Window {
    __omnileafHeadFrames?: HeadFrame[];
  }
}

function recordHeadFrames(): void {
  window.__omnileafHeadFrames = [];
  const placeOf = (element: Element | null): Place | undefined => {
    const box = element?.getBoundingClientRect();
    return box === undefined ? undefined : { top: box.top, height: box.height };
  };
  const record = (): void => {
    const header = document.querySelector("main header");
    if (header !== null) {
      const count = header.querySelector("[data-slot=series-count]");
      window.__omnileafHeadFrames?.push({
        header: placeOf(header),
        count: placeOf(count),
        countText: count?.textContent.trim() ?? "",
        head: placeOf(document.querySelector("[data-library-head]")),
        hasTabs: document.querySelector("main [role=tablist]") !== null,
        covers: document.querySelectorAll("main a[href^='/series/']").length,
      });
    }
    requestAnimationFrame(record);
  };
  requestAnimationFrame(record);
}

async function headFramesUntilCovers(page: Page): Promise<HeadFrame[]> {
  await expect(firstCover(page)).toBeVisible();
  await page.evaluate(
    (settle) =>
      new Promise((done) => {
        setTimeout(done, settle);
      }),
    SETTLE_MS,
  );
  return page.evaluate(() => window.__omnileafHeadFrames ?? []);
}

function framesThatMoved(frames: readonly HeadFrame[]): HeadFrame[] {
  const last = frames.at(-1);
  const same = (one: Place | undefined, other: Place | undefined): boolean =>
    one?.top === other?.top && one?.height === other?.height;
  return frames.filter(
    (frame) =>
      !same(frame.header, last?.header) ||
      !same(frame.count, last?.count) ||
      !same(frame.head, last?.head) ||
      (frame.countText !== "" && frame.countText !== last?.countText),
  );
}

interface BarActions {
  readonly search: readonly number[];
  readonly more: readonly number[];
  readonly targets: readonly string[];
}

async function barActions(page: Page): Promise<BarActions> {
  const header = page.locator("[data-title-bar]");
  const search = header.getByRole("link", { name: "Search" });
  const more = header.getByRole("button", { name: "More for the library" });
  const placeOf = async (action: Locator): Promise<number[]> => {
    const box = await boxOf(action);
    return [box.x, box.y, box.width, box.height].map(Math.round);
  };
  const targetOf = (action: Locator): Promise<string> =>
    action.evaluate((element) => {
      const target = getComputedStyle(element, "::before");
      return `${target.width} ${target.height}`;
    });
  return {
    search: await placeOf(search),
    more: await placeOf(more),
    targets: [await targetOf(search), await targetOf(more)],
  };
}

async function moreOffers(page: Page): Promise<string[]> {
  await page.getByRole("button", { name: "More for the library" }).click();
  const items = page.getByRole("menuitem");
  await expect(items).not.toHaveCount(0);
  return (await items.allTextContents()).map((text) => text.trim());
}

async function pressOf(link: Locator): Promise<string> {
  return link.evaluate(
    (element) => getComputedStyle(element, "::after").backgroundColor,
  );
}

test.describe("An Android phone's library", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android phones' library");
  });

  test.describe("with series", () => {
    test.use({ backend: sampleLibraryOn("android") });

    test.beforeEach(async ({ page }) => {
      await serveSampleArt(page);
    });

    test("starts the covers 8px under the category tabs", async ({ page }) => {
      await page.goto("/");
      const tabs = await boxOf(
        page.getByRole("tablist", { name: "Categories" }),
      );

      const cover = await boxOf(firstCover(page));

      expect(cover.y - (tabs.y + tabs.height)).toBe(8);
    });

    test("tints a cover tile while it is held", async ({ page }) => {
      await page.goto("/");
      const link = firstCover(page);
      const box = await boxOf(link);
      const atRest = await pressOf(link);

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await expect
        .poll(() => pressOf(link))
        .toBe(await tokenColour(page, "--native-color-row-pressed"));
      await page.mouse.move(0, 0);
      await page.mouse.up();

      expect(atRest).toBe("rgba(0, 0, 0, 0)");
    });
  });

  test.describe("in each display", () => {
    let display: LibraryDisplay = "grid";
    const sample = sampleLibraryOn("android");
    test.use({
      backend: {
        ...sample,
        libraryView: () => ({ ...defaultLibraryView("android"), display }),
      },
    });

    test("names a compact tile with the same words in the same order as a grid tile", async ({
      page,
    }) => {
      display = "grid";
      await page.goto("/");
      const grid = await firstCover(page).ariaSnapshot();
      display = "compact";
      await page.reload();

      const compact = await firstCover(page).ariaSnapshot();

      expect(compact.split("\n")[0]).toBe(grid.split("\n")[0]);
    });

    test("starts a list's first row 8px under a 48px tab row", async ({
      page,
    }) => {
      display = "list";
      await page.goto("/");
      const row = page
        .getByRole("list", { name: "Series" })
        .getByRole("listitem")
        .first();
      await expect(row).toBeVisible();
      const tabRow = page
        .getByRole("tablist", { name: "Categories" })
        .locator("xpath=..");

      const [tabs, first] = await Promise.all([boxOf(tabRow), boxOf(row)]);

      expect(tabs.height).toBe(TAB_ROW_HEIGHT);
      expect(first.y - (tabs.y + tabs.height)).toBe(8);
    });
  });

  test.describe("while it loads", () => {
    let categoriesHeldMs = 0;
    let categoriesFail = false;
    let hasCategories = true;
    const sample = sampleLibraryOn("android");
    test.use({
      backend: answeringLikeAPhone({
        ...sample,
        libraryCategories: async () => {
          await delay(categoriesHeldMs);
          if (categoriesFail) {
            throw new CommandFailure({
              code: "internal",
              message: "the categories could not be read",
            });
          }
          return hasCategories ? sample.libraryCategories() : [];
        },
      }),
    });

    test.beforeEach(async ({ page }) => {
      categoriesHeldMs = 0;
      categoriesFail = false;
      hasCategories = true;
      await serveSampleArt(page);
      await page.addInitScript(recordHeadFrames);
    });

    test("holds the count line and the tabs still from the first frame to the covers, with no made-up count", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.getByRole("tablist")).toBeVisible();

      await page.reload();
      const frames = await headFramesUntilCovers(page);

      expect(frames.at(-1)?.hasTabs).toBe(true);
      expect(framesThatMoved(frames)).toEqual([]);
    });

    test("draws no room for tabs in a library without categories", async ({
      page,
    }) => {
      hasCategories = false;
      await page.goto("/");

      const frames = await headFramesUntilCovers(page);

      expect(frames.filter((frame) => frame.hasTabs)).toEqual([]);
      expect(framesThatMoved(frames)).toEqual([]);
    });

    test("holds the tab row still while a slow read of the categories finishes", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.getByRole("tablist")).toBeVisible();
      categoriesHeldMs = SLOW_READ_MS;

      await page.reload();
      const frames = await headFramesUntilCovers(page);
      await expect(page.getByRole("tablist")).toBeVisible();

      expect(framesThatMoved(frames)).toEqual([]);
    });

    test("keeps the remembered tab row in place when the first read of the categories fails", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.getByRole("tablist")).toBeVisible();
      categoriesFail = true;

      await page.reload();
      const frames = await headFramesUntilCovers(page);

      expect(frames.at(-1)?.head?.height).toBe(TAB_ROW_HEIGHT);
      expect(framesThatMoved(frames)).toEqual([]);
    });

    test("keeps showing tabs when a later read of the categories fails", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.getByRole("tablist")).toBeVisible();
      categoriesFail = true;

      await page.evaluate(() => {
        window.__omnileafHeadFrames = [];
      });
      await emitFakeEvent(page, "library-changed");
      const frames = await headFramesUntilCovers(page);

      expect(frames.filter((frame) => !frame.hasTabs)).toEqual([]);
      expect(framesThatMoved(frames)).toEqual([]);
    });
  });

  test.describe("when its count can't be read", () => {
    test.use({
      backend: {
        ...sampleLibraryOn("android"),
        librarySeriesCount: () => {
          throw new CommandFailure({
            code: "internal",
            message: "the series could not be counted",
          });
        },
      },
    });

    test("draws no count line", async ({ page }) => {
      await serveSampleArt(page);
      await page.goto("/");
      await expect(firstCover(page)).toBeVisible();

      await expect(
        page.locator("main header [data-slot=series-count]"),
      ).toHaveCount(0);
    });
  });

  test.describe("at large text", () => {
    test.use({ backend: sampleLibraryOn("android") });

    test("sets the title straight under the top bar's actions", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          document.documentElement.style.setProperty("--text-scale", "1.3");
        });
      });
      await page.goto("/");
      const search = await boxOf(page.getByRole("link", { name: "Search" }));

      const title = await boxOf(page.getByRole("heading", { name: "Library" }));

      expect(title.y - (search.y + search.height)).toBe(BAR_UNDER_ACTIONS);
    });
  });

  test.describe("when it is empty", () => {
    test.use({ backend: sampleLibraryOn("android", { library: "empty" }) });

    test("centres the empty state between the title and the navigation bar", async ({
      page,
    }) => {
      await page.goto("/");
      const heading = page.getByRole("heading", {
        name: "Your library is empty",
      });
      await expect(heading).toBeVisible();

      const body = await boxOf(page.getByText(/^Add a folder of comics/));
      const room = await roomAround(
        page,
        page.getByRole("button", { name: "Add a folder" }),
      );

      expect({ body: [body.x, body.width], room }).toEqual({
        body: [35, 320],
        room: [room[1], room[1]],
      });
    });

    test("keeps Search and More in the top bar, and nothing else", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: "Your library is empty" }),
      ).toBeVisible();

      const header = page.locator("[data-title-bar]");

      await expect(header.getByRole("link", { name: "Search" })).toBeVisible();
      await expect(
        header.getByRole("button", { name: "More for the library" }),
      ).toBeVisible();
      await expect(header.getByRole("button")).toHaveCount(1);
      expect(await barActions(page)).toEqual(BAR_ACTIONS);
    });

    test("leaves Select series out of More when there is nothing to select", async ({
      page,
    }) => {
      await page.goto("/");

      await page.getByRole("button", { name: "More for the library" }).click();

      await expect(page.getByRole("menuitem")).not.toHaveCount(0);
      await expect(
        page.getByRole("menuitem", { name: "Select series" }),
      ).toHaveCount(0);
    });

    test("offers the library's settings in More", async ({ page }) => {
      await page.goto("/");

      expect(await moreOffers(page)).toEqual(OFFERED_WITHOUT_SERIES);
    });
  });

  test.describe("when only its count fails", () => {
    const readable = sampleLibraryOn("android");
    test.use({
      backend: {
        ...readable,
        librarySeriesCount: () => {
          throw new CommandFailure({
            code: "internal",
            message: "the count couldn't be read",
          });
        },
      },
    });

    test("still offers to report the problem, since the page doesn't say", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).toBeVisible();
    });
  });

  test.describe("when it fails to load", () => {
    const unreadable = sampleLibraryOn("android", { library: "failed" });
    let countsRefused = 0;
    test.use({
      backend: {
        ...unreadable,
        librarySeriesCount: async (filter) => {
          try {
            return await unreadable.librarySeriesCount(filter);
          } finally {
            countsRefused += 1;
          }
        },
      },
    });

    for (const [way, open] of [
      ["opened", (page: Page) => page.goto("/")],
      [
        "reached from Settings",
        async (page: Page) => {
          await page.goto("/settings");
          await page.getByRole("heading", { name: "Settings" }).waitFor();
          await page
            .getByRole("navigation", { name: "Main" })
            .getByRole("link", { name: "Library" })
            .click();
        },
      ],
    ] as const) {
      test(`shows its own failure and no problem report over it when ${way}`, async ({
        page,
      }) => {
        countsRefused = 0;

        await open(page);

        await expect(
          page.getByRole("heading", { name: /^Couldn’t load/ }),
        ).toBeVisible();
        await expect.poll(() => countsRefused).toBeGreaterThan(0);
        await page.evaluate(
          () =>
            new Promise((done) => {
              requestAnimationFrame(() => requestAnimationFrame(done));
            }),
        );
        await expect(
          page.getByRole("heading", { name: "Something went wrong" }),
        ).toHaveCount(0);
      });
    }

    test("keeps Search and More in the top bar where the empty library has them, and nothing else", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: /^Couldn’t load/ }),
      ).toBeVisible();

      const header = page.locator("[data-title-bar]");

      await expect(header.getByRole("button")).toHaveCount(1);
      expect(await barActions(page)).toEqual(BAR_ACTIONS);
    });

    test("opens search from the top bar", async ({ page }) => {
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: /^Couldn’t load/ }),
      ).toBeVisible();

      await page
        .locator("[data-title-bar]")
        .getByRole("link", { name: "Search" })
        .click();

      await expect(page).toHaveURL(/\/search/);
    });

    test("offers the library's settings in More, and nothing that needs series", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: /^Couldn’t load/ }),
      ).toBeVisible();

      expect(await moreOffers(page)).toEqual(OFFERED_WITHOUT_LABELS);
    });

    test("sets the failure 24px in from the screen's edges", async ({
      page,
    }) => {
      await page.goto("/");
      const heading = page.getByRole("heading", {
        name: /^Couldn’t load/,
      });
      await expect(heading).toBeVisible();

      const title = await boxOf(heading);
      const room = await roomAround(
        page,
        page.getByRole("button", { name: "Try again" }),
      );

      expect({ title: [title.x, title.width], room }).toEqual({
        title: [24, 342],
        room: [room[1], room[1]],
      });
      await expect(page.getByRole("button", { name: "Try again" })).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-outline"),
      );
    });
  });
});
