import type { Locator, Page } from "@playwright/test";

import { inflateSync } from "node:zlib";

import {
  CommandFailure,
  fakeProtocolPath,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  lengthOf,
  selectByLongPress,
  settle,
  tabTo,
  targetOf,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { wordsInsetOf } from "./words-inset.ts";

const LIBRARY = sampleSeries(6);
const BAR_BUTTON = 40;
const BAR_EDGE_TO_BUTTON = 8;
const BUTTON_TO_TITLE = 4;
const BUTTON_TO_TITLE_WORDS = 8;
const TOP_APP_BAR = 64;
const ACTION_ROW = 64;
const DOCKED_CORNER = "28px";
const TOUCH_TARGET = 48;
const MARK_FAILED = "Couldn’t mark the series as read";

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function topBar(page: Page): Locator {
  return page.locator("[data-page-toolbar]");
}

function actionBar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

async function startSelecting(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesList(page).getByRole("listitem")).toHaveCount(
    LIBRARY.length,
  );
  await selectByLongPress(page, seriesList(page).getByRole("listitem").nth(1));
  await expect(page.getByText("1 selected").first()).toBeVisible();
  await settle(page.locator("body"));
}

test.describe(
  "the selection bars while selecting series on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material top bar");
    });

    test("sets a 40px close button 8px in from the edge, the count 4px after it, on a 64px bar under the status bar", async ({
      page,
    }) => {
      await startSelecting(page);

      const [bar, close, count, safeTop] = await Promise.all([
        boxOf(topBar(page)),
        boxOf(page.getByRole("button", { name: "Cancel selecting" })),
        boxOf(topBar(page).getByText("1 selected")),
        lengthOf(page, "--spacing-safe-top"),
      ]);

      expect(bar.height).toBeCloseTo(TOP_APP_BAR + safeTop, 0);
      expect([close.width, close.height]).toEqual([BAR_BUTTON, BAR_BUTTON]);
      expect(close.x).toBeCloseTo(BAR_EDGE_TO_BUTTON, 0);
      expect(count.x - (close.x + close.width)).toBeCloseTo(BUTTON_TO_TITLE, 0);
    });

    test("starts the count's words 8px after the close button, as Material's small top app bar sets its title", async ({
      page,
    }) => {
      await startSelecting(page);

      const [close, wordsX] = await Promise.all([
        boxOf(page.getByRole("button", { name: "Cancel selecting" })),
        topBar(page)
          .getByText("1 selected")
          .evaluate((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return range.getBoundingClientRect().x;
          }),
      ]);

      expect(wordsX - (close.x + close.width)).toBeCloseTo(
        BUTTON_TO_TITLE_WORDS,
        0,
      );
    });

    test("ends the bar with Select all and Invert the selection as 40px icons, the last 8px from the edge", async ({
      page,
    }) => {
      await startSelecting(page);
      const selectAll = topBar(page).getByRole("button", {
        name: "Select all",
      });
      const invert = topBar(page).getByRole("button", {
        name: "Invert the selection",
      });

      const [all, inverted] = await Promise.all([
        boxOf(selectAll),
        boxOf(invert),
      ]);

      await expect(selectAll).toHaveText("");
      await expect(invert).toHaveText("");
      expect([all.width, all.height]).toEqual([BAR_BUTTON, BAR_BUTTON]);
      expect([inverted.width, inverted.height]).toEqual([
        BAR_BUTTON,
        BAR_BUTTON,
      ]);
      expect(inverted.x).toBeGreaterThan(all.x);
      expect(
        viewportOf(page).width - (inverted.x + inverted.width),
      ).toBeCloseTo(BAR_EDGE_TO_BUTTON, 0);
    });

    test("inverts the selection among the series shown", async ({ page }) => {
      await startSelecting(page);
      const boxes = seriesList(page).getByRole("checkbox");

      await topBar(page)
        .getByRole("button", { name: "Invert the selection" })
        .click();

      await expect(page.getByText("5 selected").first()).toBeVisible();
      await expect(boxes.nth(1)).not.toBeChecked();
      await expect(boxes.nth(0)).toBeChecked();
    });

    test("gives Select all and Invert the selection 48px touch targets", async ({
      page,
    }) => {
      await startSelecting(page);

      for (const name of ["Select all", "Invert the selection"]) {
        expect(
          await targetOf(topBar(page).getByRole("button", { name })),
        ).toMatchObject({ width: TOUCH_TARGET, height: TOUCH_TARGET });
      }
    });

    test("inverts the selection from the keyboard", async ({ page }) => {
      await startSelecting(page);
      const invert = topBar(page).getByRole("button", {
        name: "Invert the selection",
      });

      await tabTo(page, invert);
      await page.keyboard.press("Enter");

      await expect(page.getByText("5 selected").first()).toBeVisible();
    });

    test("comes back to the series first picked when inverted twice", async ({
      page,
    }) => {
      await startSelecting(page);
      const invert = topBar(page).getByRole("button", {
        name: "Invert the selection",
      });
      const boxes = seriesList(page).getByRole("checkbox");

      await invert.click();
      await invert.click();

      await expect(page.getByText("1 selected").first()).toBeVisible();
      await expect(boxes.nth(1)).toBeChecked();
      await expect(boxes.nth(0)).not.toBeChecked();
    });

    test("picks every series when inverted with none picked, and the actions wake", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        LIBRARY.length,
      );
      await page.getByRole("button", { name: "More for the library" }).click();
      await page.getByRole("menuitem", { name: "Select series" }).click();
      await expect(page.getByText("0 selected").first()).toBeVisible();

      await topBar(page)
        .getByRole("button", { name: "Invert the selection" })
        .click();

      await expect(page.getByText("6 selected").first()).toBeVisible();
      await expect(
        actionBar(page).getByRole("button", { name: "Mark as read" }),
      ).toBeEnabled();
    });

    test("leaves none picked when inverted with everything picked, and the actions sleep", async ({
      page,
    }) => {
      await startSelecting(page);
      await topBar(page).getByRole("button", { name: "Select all" }).click();
      await expect(page.getByText("6 selected").first()).toBeVisible();

      await topBar(page)
        .getByRole("button", { name: "Invert the selection" })
        .click();

      await expect(page.getByText("0 selected").first()).toBeVisible();
      await expect(
        actionBar(page).getByRole("button", { name: "Mark as read" }),
      ).toBeDisabled();
    });

    test("rounds the docked action bar's top corners and centres its buttons in a 64px row", async ({
      page,
    }) => {
      await startSelecting(page);
      const bar = actionBar(page);

      const [barBox, button] = await Promise.all([
        boxOf(bar),
        boxOf(bar.getByRole("button", { name: "Tags" })),
      ]);

      await expect(bar).toHaveCSS("border-top-left-radius", DOCKED_CORNER);
      await expect(bar).toHaveCSS("border-top-right-radius", DOCKED_CORNER);
      expect(button.y + button.height / 2).toBeCloseTo(
        barBox.y + ACTION_ROW / 2,
        0,
      );
    });

    test("docks the action bar to the screen's bottom edge over the system bar when every series fits on the screen", async ({
      page,
    }) => {
      await startSelecting(page);
      await page.evaluate(() => {
        document.documentElement.style.setProperty(
          "--system-inset-bottom",
          "24px",
        );
      });

      await expect(async () => {
        const bar = await boxOf(actionBar(page));
        expect(bar.y + bar.height).toBeCloseTo(viewportOf(page).height, 0);
      }).toPass({ timeout: 5_000 });
    });

    test.describe("when marking the series fails", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: () => ({ series: LIBRARY, next: null }),
          librarySeriesCount: () => LIBRARY.length,
          markSeriesRead: () => {
            throw new CommandFailure({
              code: "internal",
              message: "something went wrong inside the app",
            });
          },
        },
      });

      test("says so in a notice clear of the docked action bar", async ({
        page,
      }) => {
        await startSelecting(page);

        await actionBar(page)
          .getByRole("button", { name: "Mark as read" })
          .click();

        const failure = page
          .getByRole("region", { name: /^Notifications/u })
          .getByText(MARK_FAILED);
        await expect(failure).toBeVisible();
        await expect(async () => {
          const line = await boxOf(failure);
          const bar = await boxOf(actionBar(page));
          expect(line.y + line.height).toBeLessThanOrEqual(bar.y);
        }).toPass({ timeout: 5_000 });
      });
    });
  },
);

const WORDS_IN_FRAME = 8;
const COVER_IN_FRAME = 2;
const FRAMES_ACROSS = 8;
const FRAME_CORNER = "8px";
const COVERS_UNDER_BAR = 8;

interface ChosenFrame {
  readonly frame: DOMRect;
  readonly cover: DOMRect;
  readonly tile: DOMRect;
  readonly corner: string;
}

function chosenFrameOf(tile: Locator): Promise<ChosenFrame> {
  return tile.evaluate((element) => {
    const tileBox = element.getBoundingClientRect();
    const frame = getComputedStyle(element, "::before");
    const cover = element.querySelector(":scope > div");
    if (cover === null) {
      throw new Error("the tile drew no cover");
    }
    return {
      frame: new DOMRect(
        tileBox.x + Number.parseFloat(frame.left),
        tileBox.y + Number.parseFloat(frame.top),
        Number.parseFloat(frame.width),
        Number.parseFloat(frame.height),
      ).toJSON() as DOMRect,
      cover: cover.getBoundingClientRect().toJSON() as DOMRect,
      tile: tileBox.toJSON() as DOMRect,
      corner: frame.borderTopLeftRadius,
    };
  });
}

test.describe(
  "a chosen cover and the covers' start while selecting on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material selection");
    });

    test("frames a chosen tile on its own edges with an 8px corner, its cover 2px inside the frame", async ({
      page,
    }) => {
      await startSelecting(page);

      const { frame, cover, tile, corner } = await chosenFrameOf(
        seriesList(page).getByRole("checkbox", { checked: true }),
      );

      expect(tile.left - frame.left).toBeCloseTo(0, 0);
      expect(frame.right - tile.right).toBeCloseTo(0, 0);
      expect(frame.bottom - tile.bottom).toBeCloseTo(0, 0);
      expect(cover.left - frame.left).toBeCloseTo(COVER_IN_FRAME, 0);
      expect(frame.right - cover.right).toBeCloseTo(COVER_IN_FRAME, 0);
      expect(cover.top - frame.top).toBeCloseTo(COVER_IN_FRAME, 0);
      expect(corner).toBe(FRAME_CORNER);
    });

    test("starts a chosen cover's words 8px in from its frame, and the words beside it at the tile's edge", async ({
      page,
    }) => {
      await startSelecting(page);
      const titleIn = (tile: Locator) => tile.locator("p").first();

      const chosen = await wordsInsetOf(
        titleIn(seriesList(page).getByRole("checkbox", { checked: true })),
      );
      const beside = await wordsInsetOf(
        titleIn(
          seriesList(page).getByRole("checkbox", { checked: false }).first(),
        ),
      );

      expect(chosen.start).toBeCloseTo(WORDS_IN_FRAME, 0);
      expect(chosen.end).toBeGreaterThanOrEqual(WORDS_IN_FRAME - 0.5);
      expect(beside.start).toBeCloseTo(0, 0);
    });

    test("leaves 8px between two chosen covers' frames side by side", async ({
      page,
    }) => {
      await startSelecting(page);
      await topBar(page).getByRole("button", { name: "Select all" }).click();
      await expect(page.getByText("6 selected").first()).toBeVisible();

      const [first, second] = await Promise.all([
        chosenFrameOf(seriesList(page).getByRole("checkbox").nth(0)),
        chosenFrameOf(seriesList(page).getByRole("checkbox").nth(1)),
      ]);

      expect(second.frame.left - first.frame.right).toBeCloseTo(
        FRAMES_ACROSS,
        0,
      );
    });

    test("draws a chosen cover inside its frame, the shape of the covers beside it", async ({
      page,
    }) => {
      await startSelecting(page);

      const [chosen, beside] = await Promise.all([
        chosenFrameOf(
          seriesList(page).getByRole("checkbox", { checked: true }),
        ),
        chosenFrameOf(
          seriesList(page).getByRole("checkbox", { checked: false }).first(),
        ),
      ]);

      expect(chosen.cover.width).toBeCloseTo(
        beside.cover.width - 2 * COVER_IN_FRAME,
        0,
      );
      expect(chosen.cover.height / chosen.cover.width).toBeCloseTo(
        beside.cover.height / beside.cover.width,
        1,
      );
    });

    test("tints a held chosen tile over its whole frame, with the frame's corner", async ({
      page,
    }) => {
      await startSelecting(page);
      const chosen = seriesList(page).getByRole("checkbox", { checked: true });
      const box = await boxOf(chosen);
      const pressed = await tokenColour(page, "--native-color-row-pressed");
      const layers = () =>
        chosen.evaluate((element) => {
          const frame = getComputedStyle(element, "::before");
          const press = getComputedStyle(element, "::after");
          return {
            tint: press.backgroundColor,
            press: [press.left, press.top, press.width, press.height],
            frame: [frame.left, frame.top, frame.width, frame.height],
            corners: [press.borderTopLeftRadius, frame.borderTopLeftRadius],
          };
        });

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await expect.poll(async () => (await layers()).tint).toBe(pressed);
      const held = await layers();
      await page.mouse.up();

      expect(held.press).toEqual(held.frame);
      expect(held.corners).toEqual([FRAME_CORNER, FRAME_CORNER]);
    });

    test("starts the first row 8px under the selection bar", async ({
      page,
    }) => {
      await startSelecting(page);

      const [bar, row] = await Promise.all([
        boxOf(topBar(page)),
        boxOf(seriesList(page).getByRole("listitem").first()),
      ]);

      expect(row.y - (bar.y + bar.height)).toBeCloseTo(COVERS_UNDER_BAR, 0);
    });
  },
);

test.describe(
  "the first row under the selection bar in a library with categories on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: sampleLibraryOn("android") });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material selection");
    });

    test("starts the first row 8px under the bar, a chosen first-row frame whole below it", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(
        seriesList(page).getByRole("listitem").first(),
      ).toBeVisible();
      await page.getByRole("button", { name: "More for the library" }).click();
      await page.getByRole("menuitem", { name: "Select series" }).click();
      await settle(page.locator("body"));
      const chosen = seriesList(page).getByRole("checkbox").nth(1);
      await chosen.click();
      await expect(chosen).toBeChecked();
      await settle(page.locator("body"));

      const [bar, row, picked] = await Promise.all([
        boxOf(topBar(page)),
        boxOf(seriesList(page).getByRole("listitem").first()),
        chosenFrameOf(chosen),
      ]);
      const barBottom = bar.y + bar.height;

      expect(row.y - barBottom).toBeCloseTo(COVERS_UNDER_BAR, 0);
      expect(picked.frame.top).toBeGreaterThanOrEqual(barBottom);
    });
  },
);

const OPAQUE_ART = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#c0392b"/></svg>`;
const PICTURES = ["loaded", "missing", "loading", "none"] as const;
const PICTURE_SERIES = sampleSeries(PICTURES.length).map((one, index) => ({
  ...one,
  unreadCount: 0,
  cover:
    PICTURES[index] === "none" ? null : `thumb/v1/${PICTURES[index] ?? ""}/1/1`,
}));
const SAME_COLOUR = 2;

/** The colour of one screen pixel, read from a 1px screenshot's only scanline. */
async function pixelAt(
  page: Page,
  x: number,
  y: number,
): Promise<readonly number[]> {
  const png = await page.screenshot({
    clip: { x, y, width: 1, height: 1 },
    animations: "disabled",
  });
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) === "IDAT") {
      chunks.push(png.subarray(at + 8, at + 8 + length));
    }
    at += length + 12;
  }
  const line = inflateSync(Buffer.concat(chunks));
  return [...line.subarray(1, 4)];
}

async function coverMiddle(
  page: Page,
  index: number,
): Promise<readonly number[]> {
  const cover = await boxOf(
    seriesList(page)
      .getByRole("checkbox")
      .nth(index)
      .locator(":scope > div")
      .first(),
  );
  return pixelAt(
    page,
    Math.round(cover.x + cover.width / 2),
    Math.round(cover.y + cover.height / 2),
  );
}

function isSameColour(a: readonly number[], b: readonly number[]): boolean {
  return a.every(
    (value, channel) => Math.abs(value - (b[channel] ?? 0)) <= SAME_COLOUR,
  );
}

test.describe(
  "a chosen cover whose picture has not drawn on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: () => ({ series: PICTURE_SERIES, next: null }),
        librarySeriesCount: () => PICTURE_SERIES.length,
      },
    });

    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(
        !["android-phone", "webkit-phone"].includes(testInfo.project.name),
        "the Android look in Chromium and in WebKit",
      );
      await page.route(fakeProtocolRoute("omni"), (route) => {
        const path = fakeProtocolPath(route.request().url(), "omni");
        if (path.includes("/loaded/")) {
          return route.fulfill({
            contentType: "image/svg+xml",
            body: OPAQUE_ART,
          });
        }
        if (path.includes("/missing/")) {
          return route.fulfill({ status: 404 });
        }
        return new Promise<void>(() => undefined);
      });
    });

    test("draws a missing or still-loading picture as the dimmed ground a cover with no picture shows, and dims a loaded one over the accent", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        PICTURES.length,
      );
      await page.getByRole("button", { name: "More for the library" }).click();
      await page.getByRole("menuitem", { name: "Select series" }).click();
      await topBar(page).getByRole("button", { name: "Select all" }).click();
      await expect(
        seriesList(page).getByRole("checkbox", { checked: true }),
      ).toHaveCount(PICTURES.length);
      await expect
        .poll(() =>
          seriesList(page)
            .locator("img")
            .first()
            .evaluate((image) => (image as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
      await page.mouse.move(0, 0);

      const [loaded, missing, loading, none] = await Promise.all(
        PICTURES.map((_, index) => coverMiddle(page, index)),
      );

      expect(isSameColour(missing ?? [], none ?? [])).toBe(true);
      expect(isSameColour(loading ?? [], none ?? [])).toBe(true);
      expect(isSameColour(loaded ?? [], none ?? [])).toBe(false);
    });
  },
);
