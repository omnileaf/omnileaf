import type { Locator, Page } from "@playwright/test";

import type { LibraryView, OnCovers } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  type Box,
  boxesOverlap,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const UPRIGHT = { width: 800, height: 1280 } as const;
const SIDEWAYS = { width: 1280, height: 800 } as const;
const KEYBOARD_HEIGHT = 700;
const COVERS_PER_ROW = 5;
const COVERS_PER_ROW_AT_LARGEST_TEXT = 2;
const COVER_GAP = 8;
const PAGE_EDGE = 16;
const WIDEST_SHEET = 640;
const MANY_SERIES = 120;
const HELD = ":root[data-phone-form]";
const PICKED = ["Sample Series 04", "Sample Series 07", "Sample Series 06"];

const EVERY_MARK: OnCovers = {
  showsUnreadCount: true,
  showsVolumeAndChapterCounts: true,
  showsLanguage: true,
  showsReadingProgress: true,
  showsDownloaded: true,
  showsContinueButton: true,
};

function libraryWith(
  change: Partial<LibraryView>,
  content?: "designs",
): FakeBackend {
  const backend = sampleLibraryOn(
    "android",
    content === undefined ? {} : { content },
  );
  return {
    ...backend,
    libraryView: async () => ({ ...(await backend.libraryView()), ...change }),
  };
}

function navigation(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

function tiles(page: Page): Locator {
  return page.locator("main [data-series-id]");
}

function tile(page: Page, title: string): Locator {
  return tiles(page).filter({ hasText: title }).first();
}

function coverOf(series: Locator): Locator {
  return series.locator(".aspect-cover").first();
}

async function openLibrary(page: Page): Promise<void> {
  await serveSampleArt(page);
  await page.goto("/");
  await expect(tiles(page).first()).toBeVisible();
  await settle(page.locator("main"));
}

async function choose(page: Page, titles: readonly string[]): Promise<void> {
  await page.getByRole("button", { name: "More for the library" }).click();
  await page.getByRole("menuitem", { name: "Select series" }).click();
  for (const title of titles) {
    await tile(page, title).click();
  }
  await expect(pickedTiles(page)).toHaveCount(titles.length);
}

function pickedTiles(page: Page): Locator {
  return page.locator("main").getByRole("checkbox", { checked: true });
}

/** The height of each part and how far down it starts from the first of them. */
function placesOf(parts: Locator): Promise<{ top: number; height: number }[]> {
  return parts.evaluateAll((elements) => {
    const boxes = elements.map((element) => element.getBoundingClientRect());
    return boxes.map(({ top, height }) => ({
      top: top - (boxes[0]?.top ?? 0),
      height,
    }));
  });
}

function style(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

/** The spoken names of the control in focus and of those Tab moves to after it. */
async function namesFrom(page: Page, count: number): Promise<string[]> {
  const names: string[] = [];
  while (names.length < count) {
    const inFocus = page.locator(":focus");
    names.push((await inFocus.getAttribute("aria-label")) ?? "");
    await page.keyboard.press("Tab");
  }
  return names;
}

function bottom({ y, height }: Box): number {
  return y + height;
}

function end({ x, width }: Box): number {
  return x + width;
}

async function turn(
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  await page.setViewportSize(size);
  await settle(page.locator("main"));
}

/** Shortens the window as Android does for its keyboard and leaves the device its own height, which `setViewportSize` would shorten too. */
async function shortenWindow(page: Page, by: number): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    ...UPRIGHT,
    height: UPRIGHT.height - by,
    screenWidth: UPRIGHT.width,
    screenHeight: UPRIGHT.height,
    deviceScaleFactor: 0,
    mobile: true,
  });
}

function showKeyboard(page: Page, isShown: boolean): Promise<void> {
  return page.evaluate((shown) => {
    document.documentElement.toggleAttribute("data-keyboard-shown", shown);
  }, isShown);
}

test.describe("the Library on an Android tablet", { tag: "@native" }, () => {
  testOnlyInItsWebview("android");
  test.use({
    platform: "android",
    viewport: UPRIGHT,
    backend: libraryWith({ onCovers: EVERY_MARK }, "designs"),
  });

  for (const { width, height, isHeld } of [
    { width: 599, height: 1280, isHeld: false },
    { width: 600, height: 1280, isHeld: true },
    { width: 700, height: 840, isHeld: true },
    { width: 839, height: 1280, isHeld: true },
    { width: 840, height: 1280, isHeld: false },
    { width: 844, height: 390, isHeld: false },
    { width: 1280, height: 800, isHeld: false },
  ]) {
    test(`${isHeld ? "takes" : "leaves"} the phone's form at ${String(width)} by ${String(height)}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });

      await openLibrary(page);

      await expect(page.locator(HELD)).toHaveCount(isHeld ? 1 : 0);
    });
  }

  for (const { where, width, height, covers } of [
    { where: "a phone on its side", width: 640, height: 400, covers: 3 },
    { where: "a tablet on its side", width: 1180, height: 800, covers: 6 },
  ]) {
    test(`keeps ${String(covers)} covers a row on ${where}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openLibrary(page);

      const [first, ...others] = await Promise.all(
        (await tiles(page).all()).map((one) => boxOf(one)),
      );

      expect(others.filter(({ y }) => y === first?.y)).toHaveLength(covers - 1);
    });
  }

  test("heads the page with the phone's bar beside the rail", async ({
    page,
  }) => {
    await openLibrary(page);
    const title = page.getByRole("heading", { level: 1, name: "Library" });
    const actions = [
      page.getByRole("link", { name: "Search the library" }),
      ...["Sort and filter", "View options", "More for the library"].map(
        (name) => page.getByRole("button", { name }),
      ),
    ];

    const [rail, titleBox, count, ...buttons] = await Promise.all([
      boxOf(navigation(page)),
      boxOf(title),
      boxOf(page.getByRole("paragraph").filter({ hasText: "12 series" })),
      ...actions.map(boxOf),
    ]);

    expect(rail.height).toBe(UPRIGHT.height);
    expect(titleBox.x).toBe(end(rail) + PAGE_EDGE);
    expect(await style(title, "font-size")).toBe("24px");
    expect(count.y).toBeGreaterThanOrEqual(bottom(titleBox) - 1);
    expect(buttons.every((button) => bottom(button) <= titleBox.y)).toBe(true);
    expect(
      await Promise.all(
        actions.map(
          async (button) =>
            (await boxOf(button.locator("svg, [data-icon]"))).width,
        ),
      ),
    ).toEqual([24, 24, 24, 24]);
  });

  test("starts the category tabs at the rail, marked in green, with only an arrow at their end", async ({
    page,
  }) => {
    await openLibrary(page);
    const all = page.getByRole("tab", { name: "All" });
    const arrow = page.getByRole("button", { name: "Every category" });

    const [rail, first, arrowBox] = await Promise.all([
      boxOf(navigation(page)),
      boxOf(all),
      boxOf(arrow),
    ]);

    expect(first.x).toBe(end(rail));
    expect(await style(all, "color")).toBe(
      await tokenColour(page, "--color-accent"),
    );
    expect(arrowBox.width).toBeLessThanOrEqual(48);
    await expect(arrow).toHaveText("");
  });

  test("draws five covers to a row with the phone's marks", async ({
    page,
  }) => {
    await openLibrary(page);
    const [first, second] = [
      tile(page, "Sample Series 01"),
      tile(page, "Sample Series 04"),
    ];
    const cover = coverOf(first);

    const [rail, one, other, unread, downloaded] = await Promise.all([
      boxOf(navigation(page)),
      boxOf(cover),
      boxOf(coverOf(second)),
      boxOf(first.locator("[role=img][aria-label$=unread]")),
      boxOf(first.locator("[role=img][aria-label^=Downloaded]")),
    ]);
    const room = UPRIGHT.width - rail.width - 2 * PAGE_EDGE;

    expect(one.width).toBeCloseTo(
      (room - (COVERS_PER_ROW - 1) * COVER_GAP) / COVERS_PER_ROW,
      0,
    );
    expect(other.x - end(one)).toBeCloseTo(COVER_GAP, 1);
    expect(await style(cover, "border-radius")).toBe("4px");
    expect(await style(cover, "border-top-width")).toBe("0px");
    expect([unread.height, unread.x - one.x, unread.y - one.y]).toEqual([
      16, 4, 4,
    ]);
    expect(downloaded.width).toBe(20);
    await expect(first).toContainText("3 volumes");
  });

  test("says what a cover marks as downloaded", async ({ page }) => {
    await openLibrary(page);

    await expect(
      tile(page, "Sample Series 01").getByRole("link"),
    ).toHaveAccessibleName(/Downloaded chapters/);
  });

  test("keeps the rail while series are picked, over the phone's header and bar", async ({
    page,
  }) => {
    await openLibrary(page);

    await choose(page, PICKED);

    const bar = page.getByRole("group", { name: "Selected series" });
    const [rail, barBox] = await Promise.all([
      boxOf(navigation(page)),
      boxOf(bar),
    ]);
    await expect(page.getByText("3 selected")).toBeVisible();
    await expect(page.getByRole("button", { name: "Select all" })).toHaveText(
      "",
    );
    await expect(
      page.getByRole("button", { name: "Invert the selection" }),
    ).toHaveText("");
    await expect(bar.getByRole("button")).toHaveCount(3);
    expect(barBox.x).toBe(end(rail));
    expect(end(barBox)).toBe(UPRIGHT.width);
    expect(bottom(barBox)).toBe(UPRIGHT.height);
  });

  test("sets a notice above the bar for the picked series", async ({
    page,
  }) => {
    await openLibrary(page);
    await choose(page, PICKED);
    await page
      .getByRole("group", { name: "Selected series" })
      .getByRole("button", { name: "Mark as read" })
      .click();
    const notice = page.locator("[data-sonner-toast]");
    await expect(notice).toBeVisible();

    await choose(page, PICKED);

    await expect(async () => {
      const [noticeBox, bar] = await Promise.all([
        boxOf(notice),
        boxOf(page.getByRole("group", { name: "Selected series" })),
      ]);
      expect(bottom(noticeBox)).toBeLessThanOrEqual(bar.y);
    }).toPass();
  });

  test("opens Sort and filter as a sheet no wider than Material's widest", async ({
    page,
  }) => {
    await openLibrary(page);

    await page.getByRole("button", { name: "Sort and filter" }).click();
    const sheet = page.getByRole("dialog", { name: "Sort and filter" });
    await settle(sheet);

    const box = await boxOf(sheet);
    expect(box.width).toBe(WIDEST_SHEET);
    expect(box.x).toBe((UPRIGHT.width - WIDEST_SHEET) / 2);
    expect(bottom(box)).toBe(UPRIGHT.height);
  });

  test("gives the page back its own form on Settings", async ({ page }) => {
    await openLibrary(page);

    await navigation(page).getByRole("link", { name: "Settings" }).click();

    await expect(
      page.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();
    await expect(page.locator(HELD)).toHaveCount(0);
  });

  test("keeps the phone's form while the keyboard shortens the window", async ({
    page,
  }) => {
    await openLibrary(page);

    await showKeyboard(page, true);
    await shortenWindow(page, KEYBOARD_HEIGHT);
    await expect
      .poll(() => page.evaluate(() => innerHeight))
      .toBe(UPRIGHT.height - KEYBOARD_HEIGHT);

    await expect(page.locator(HELD)).toHaveCount(1);
  });

  test("leaves the phone's form in a window made low beside another app", async ({
    page,
  }) => {
    await openLibrary(page);

    await shortenWindow(page, KEYBOARD_HEIGHT);

    await expect(page.locator(HELD)).toHaveCount(0);
  });

  test("keeps every part whole and reachable at the largest text", async ({
    page,
  }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openLibrary(page);

    const [title, count, ...covers] = await Promise.all([
      boxOf(page.getByRole("heading", { level: 1, name: "Library" })),
      boxOf(page.getByRole("tablist")),
      ...(await tiles(page).all()).map((one) => boxOf(one)),
    ]);
    const firstRow = covers.filter(
      ({ x, y }) => x < UPRIGHT.width && y === covers[0]?.y,
    );

    expect(firstRow).toHaveLength(COVERS_PER_ROW_AT_LARGEST_TEXT);
    expect(await sidewaysOverflow(page, "body")).toEqual([]);
    expect(boxesOverlap(title, count)).toBe(false);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("breaks no accessibility rule, with series picked and without", async ({
    page,
  }) => {
    await openLibrary(page);
    const whileReading = await accessibilityViolations(page);

    await choose(page, PICKED);

    expect([whileReading, await accessibilityViolations(page)]).toEqual([
      [],
      [],
    ]);
  });

  test("keeps the picks through a turn and back", async ({ page }) => {
    await openLibrary(page);
    await choose(page, PICKED);
    const last = pickedTiles(page).last();
    await last.focus();

    await turn(page, SIDEWAYS);
    const sideways = await pickedTiles(page).count();
    await expect(last).toBeFocused();
    await turn(page, UPRIGHT);

    expect([sideways, await pickedTiles(page).count()]).toEqual([3, 3]);
    await expect(last).toBeFocused();
    await expect(page.getByText("3 selected")).toBeVisible();
  });

  test("keeps Select all focused through a turn and back", async ({ page }) => {
    await openLibrary(page);
    await choose(page, PICKED);
    const selectAll = page.getByRole("button", {
      name: "Select all",
      exact: true,
    });
    await selectAll.focus();

    await turn(page, SIDEWAYS);
    await expect(selectAll).toBeFocused();
    await turn(page, UPRIGHT);

    await expect(selectAll).toBeFocused();
  });

  test("keeps a half-typed search and its focus through a turn and back", async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByRole("link", { name: "Search the library" }).click();
    const field = page.getByRole("main").locator("input[type=search]");
    await expect(field).toBeFocused();
    await field.pressSequentially("Sample Ser");
    await expect(field).toHaveValue("Sample Ser");

    await turn(page, SIDEWAYS);
    await expect(field).toHaveValue("Sample Ser");
    await expect(field).toBeFocused();
    await turn(page, UPRIGHT);

    await expect(field).toHaveValue("Sample Ser");
    await expect(field).toBeFocused();
  });

  test("moves the keyboard through the header in the order it is drawn", async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByRole("link", { name: "Search the library" }).focus();

    const reading = await namesFrom(page, 4);
    await choose(page, PICKED);
    await page.getByRole("button", { name: "Cancel selecting" }).focus();
    const picking = await namesFrom(page, 3);

    expect([reading, picking]).toEqual([
      [
        "Search the library",
        "Sort and filter",
        "View options",
        "More for the library",
      ],
      ["Cancel selecting", "Select all", "Invert the selection"],
    ]);
  });

  test("keeps Sort and filter open, with what was chosen in it, through a turn and back", async ({
    page,
  }) => {
    await openLibrary(page);
    await page.getByRole("button", { name: "Sort and filter" }).click();
    const sheet = page.getByRole("dialog");
    const unread = sheet.getByRole("radio", { name: "Unread" });
    await unread.click();
    await expect(unread).toBeChecked();

    await turn(page, SIDEWAYS);
    await expect(unread).toBeChecked();
    await expect(sheet.locator(":focus")).toHaveCount(1);
    await turn(page, UPRIGHT);

    await expect(unread).toBeChecked();
    await expect(sheet.locator(":focus")).toHaveCount(1);
    expect((await boxOf(page.getByRole("dialog"))).width).toBe(WIDEST_SHEET);
  });
});

for (const covers of [7, 8]) {
  test.describe(
    `${String(covers)} covers to a row on an upright Android tablet`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        viewport: UPRIGHT,
        backend: libraryWith(
          {
            onCovers: EVERY_MARK,
            fitsCoversToWidth: false,
            coversPerRow: { phone: 3, tablet: covers, desktop: 6 },
          },
          "designs",
        ),
      });

      test("follow the tablet's own number, with the downloaded mark under the count", async ({
        page,
      }) => {
        await openLibrary(page);

        const boxes = await Promise.all(
          (await tiles(page).all()).map((one) => boxOf(one)),
        );
        const first = tile(page, "Sample Series 01");
        const [unread, downloaded, language] = await Promise.all([
          boxOf(first.locator("[role=img][aria-label$=unread]")),
          boxOf(first.locator("[role=img][aria-label^=Downloaded]")),
          boxOf(first.locator("[role=img][aria-label=Japanese]")),
        ]);

        const firstRow = boxes.filter(
          ({ x, y }) => x < UPRIGHT.width && y === boxes[0]?.y,
        );
        expect(firstRow).toHaveLength(covers);
        expect(downloaded.y).toBeGreaterThanOrEqual(bottom(unread));
        expect(downloaded.x).toBe(unread.x);
        expect(
          [unread, downloaded].some((mark) => boxesOverlap(mark, language)),
        ).toBe(false);
      });
    },
  );
}

test.describe("a long Library on an Android tablet", { tag: "@native" }, () => {
  testOnlyInItsWebview("android");
  test.use({
    platform: "android",
    viewport: UPRIGHT,
    backend: {
      ...libraryWith({}),
      librarySeries: pagedSeries(() => sampleSeries(MANY_SERIES)),
      librarySeriesCount: () => MANY_SERIES,
    },
  });

  test("keeps the series being looked at in view through a turn and back", async ({
    page,
  }) => {
    await openLibrary(page);
    const watched = tile(page, "Sample Series 0060");
    await page.mouse.move(500, 700);
    await expect(async () => {
      await page.mouse.wheel(0, 300);
      await expect(watched).toBeInViewport({ timeout: 200 });
      expect((await boxOf(watched)).y).toBeLessThan(SIDEWAYS.height / 2);
    }).toPass();

    await turn(page, SIDEWAYS);
    await expect(watched).toBeInViewport();
    await turn(page, UPRIGHT);

    await expect(watched).toBeInViewport();
  });
});

for (const viewport of [UPRIGHT, { width: 820, height: 1180 }] as const) {
  for (const [lines, ending] of [
    ["one-line", ""],
    ["two-line", " With a Long Name That Takes Two Lines"],
  ] as const) {
    test.describe(
      `${lines} names in a Library ${String(viewport.width)} wide on an Android tablet`,
      { tag: "@native" },
      () => {
        testOnlyInItsWebview("android");
        const series = sampleSeries(18).map((one) => ({
          ...one,
          title: `${one.title}${ending}`,
        }));
        test.use({
          platform: "android",
          viewport,
          backend: {
            ...libraryWith({}),
            librarySeries: () => ({ series, next: null }),
            librarySeriesCount: () => series.length,
          },
        });

        test("keep their height and the space between rows with none, one and all of a row picked", async ({
          page,
        }) => {
          await openLibrary(page);
          await choose(page, []);
          const choices = page.locator("main").getByRole("checkbox");
          const unpicked = await placesOf(choices);
          const inARow = unpicked.filter(({ top }) => top === 0).length;

          for (let index = inARow; index < 2 * inARow; index += 1) {
            await choices.nth(index).click();
            await expect(pickedTiles(page)).toHaveCount(index - inARow + 1);
            await settle(page.locator("main"));

            for (const [at, place] of (await placesOf(choices)).entries()) {
              expect(place.top).toBeCloseTo(unpicked[at]?.top ?? NaN, 1);
              expect(place.height).toBeCloseTo(unpicked[at]?.height ?? NaN, 1);
            }
          }
        });
      },
    );
  }
}
