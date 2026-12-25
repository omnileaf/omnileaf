import type { BrowserContext, Locator, Page } from "@playwright/test";

import type { Platform, ReadingDirection } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxesOverlap,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  isUncovered,
  onPlatform,
  openFakeApp,
  test,
} from "./fixtures.ts";
import {
  cropDialog,
  croppingBackend,
  GENERATION,
  openCrop,
  openMore,
  openReview,
  PNG_BASE64,
  reviewDialog,
  TOKEN,
} from "./panel-export.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";
import { stopTheClock } from "./stopped-clock.ts";

type Preview = Awaited<ReturnType<FakeBackend["previewPanelExport"]>>;
type Outcome = Awaited<ReturnType<FakeBackend["savePanelExport"]>>;

const ALL_BOOKS = "omnileaf.readerSettings.all";
const commandKey = (platform: Platform | undefined): string =>
  platform === "ios" ? "Meta" : "Control";
const pressScreenshotMode = (
  page: Page,
  platform: Platform | undefined,
): Promise<void> => page.keyboard.press(`${commandKey(platform)}+Shift+H`);
const READY: Preview = { kind: "ready", token: TOKEN, pngBase64: PNG_BASE64 };
const FIRST_CROP = {
  path: `page/v1/${BOOK_ID}/1/0`,
  generation: GENERATION,
  pageWidth: PAGE_WIDTH,
  pageHeight: PAGE_HEIGHT,
  x: 225,
  y: 337,
  width: 1350,
  height: 2026,
  turn: "upright",
};
const FRAMES_MS = 50;
const LOCKED_WITHIN_MS = 500;
const SEEN_MS = 1000;
const LONG_AWAY_MS = 30_000;
const OLD_FILE_GONE =
  "The image couldn't be saved, and the old one is gone. Try again.";
const WIDE = { width: 1001, height: 700 };

type Asked = [command: string, ...given: unknown[]][];

/** A backend that notes every command it is asked, in order. */
function noting(backend: FakeBackend, asked: Asked): FakeBackend {
  return Object.fromEntries(
    Object.entries(backend).map(([name, answer]) => [
      name,
      typeof answer === "function"
        ? (...given: unknown[]) => {
            asked.push([name, ...given]);
            return Reflect.apply(answer, undefined, given) as unknown;
          }
        : answer,
    ]),
  ) as unknown as FakeBackend;
}

const askedOf = (asked: Asked, command: keyof FakeBackend): unknown[] =>
  asked.filter(([name]) => name === command).map(([, given]) => given);

/** The pages the reader told the core were on screen, which is what moves the saved place. */
const pagesShown = (asked: Asked): unknown[] => [
  ...new Set(
    asked.filter(([name]) => name === "pageShown").map(([, , page]) => page),
  ),
];

interface Reading {
  readonly page: Page;
  readonly asked: Asked;
}

interface OpeningFixtures {
  readonly context: BrowserContext;
  readonly platform: Platform | undefined;
}

function reading(
  answers: Partial<FakeBackend> = {},
  look: object = {},
): (opening: OpeningFixtures) => Promise<Reading> {
  return async ({ context, platform }) => {
    const asked: Asked = [];
    const page = await openFakeApp(
      context,
      noting(
        {
          ...croppingBackend(
            platform === undefined
              ? DEFAULT_BACKEND
              : onPlatform(platform).backend,
          ),
          ...answers,
        },
        asked,
      ),
    );
    await page.addInitScript(
      ([key, value]) => {
        localStorage.setItem(key, value);
      },
      [ALL_BOOKS, JSON.stringify(look)] as const,
    );
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    return { page, asked };
  };
}

function pageImage(page: Page, number: number): Locator {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

const artwork = (dialog: Locator): Locator =>
  dialog.locator("[data-panel-crop-surface]");

async function pointOn(
  dialog: Locator,
  across: number,
  down: number,
): Promise<{ x: number; y: number }> {
  const box = await boxOf(artwork(dialog));
  return { x: box.x + box.width * across, y: box.y + box.height * down };
}

async function dragOver(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}

function readingWidePages(
  readingDirection: ReadingDirection,
): (opening: OpeningFixtures) => Promise<Reading> {
  return async (opening) => {
    const read = await reading({
      openBook: () => {
        const book = readerBook(NOT_STARTED);
        return {
          ...book,
          generation: GENERATION,
          readingDirection,
          pages: book.pages.map((entry) => ({ ...entry, size: WIDE })),
        };
      },
    })(opening);
    await read.page.route(/\/page\/v1\//u, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDE.width)}" height="${String(WIDE.height)}"><rect width="100%" height="100%" fill="blue"/></svg>`,
      }),
    );
    await read.page.evaluate((key) => {
      localStorage.setItem(key, "seen");
    }, `omnileaf.directionFound.${BOOK_SERIES_ID}`);
    await read.page.reload();
    return read;
  };
}

async function splitThePage(page: Page): Promise<void> {
  await openMore(page);
  await page.getByText("Split spread", { exact: true }).click();
  await expect(page.getByText("Half 1 of 2")).toBeAttached();
}

function rotateRow(page: Page): Locator {
  return page.getByRole("button", { name: "Rotate", exact: true });
}

async function openReadingSettings(page: Page): Promise<void> {
  await expect(pageImage(page, 1)).toBeVisible();
  const reveal = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await reveal.isVisible()) {
    await page.keyboard.press("m");
  }
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await expect(rotateRow(page)).toBeVisible();
}

/** Turns page 1 a quarter in Reading settings, leaving it at `angle`. */
async function rotatePage(page: Page, angle: string): Promise<void> {
  await openReadingSettings(page);
  await rotateRow(page).press("Enter");
  await expect(
    page.locator('[data-reader-preview] img[alt="Page 1"]'),
  ).toHaveCSS("rotate", angle);
  await page.keyboard.press("Escape");
  await expect(rotateRow(page)).toHaveCount(0);
}

function notice(page: Page, words: string): Locator {
  return page
    .getByRole("region", { name: "Notifications F6" })
    .getByRole("listitem")
    .filter({ hasText: words });
}

const savedNotice = (page: Page): Locator => notice(page, "Image saved.");

const bottomBar = (page: Page): Locator =>
  page
    .locator("main > div")
    .filter({ has: page.getByRole("slider", { name: "Page", exact: true }) });

async function revoke(page: Page): Promise<void> {
  await page.evaluate(() => {
    dispatchEvent(new Event("omnileaf-panel-export-revoked"));
  });
}

async function saveReviewed(page: Page): Promise<void> {
  const review = await openReview(page);
  await review.getByRole("button", { name: "Save", exact: true }).click();
}

async function expectNoCropOffered(page: Page): Promise<void> {
  await openMore(page);
  await expect(page.getByText("Jump to page", { exact: true })).toBeVisible();
  await expect(page.getByText("Save a panel", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByText("Jump to page", { exact: true })).toHaveCount(0);
}

test.describe("saving a panel", { tag: "@native" }, () => {
  test("draws a crop, adjusts it with a corner and saves what was reviewed", async ({
    context,
    platform,
  }) => {
    const { page, asked } = await reading({ savePanelExport: () => "saved" })({
      context,
      platform,
    });
    const dialog = await openCrop(page);

    await dragOver(
      page,
      await pointOn(dialog, 0.25, 0.25),
      await pointOn(dialog, 0.5, 0.75),
    );
    const corner = await boxOf(
      dialog.getByRole("button", { name: "Bottom right corner" }),
    );
    const off = 5;
    const grabbed = {
      x: corner.x + corner.width / 2 + off,
      y: corner.y + corner.height / 2 + off,
    };
    const target = await pointOn(dialog, 0.75, 0.75);
    await dragOver(page, grabbed, { x: target.x + off, y: target.y + off });
    await dialog.getByRole("button", { name: "Review crop" }).click();
    const review = reviewDialog(page);
    await expect(
      review.getByRole("img", { name: "Selected panel" }),
    ).toHaveAttribute("src", `data:image/png;base64,${PNG_BASE64}`);

    const [request] = askedOf(asked, "previewPanelExport") as [
      typeof FIRST_CROP,
    ];
    const { x, y, width, height, ...rest } = request;
    expect(rest).toEqual({
      path: FIRST_CROP.path,
      generation: GENERATION,
      pageWidth: PAGE_WIDTH,
      pageHeight: PAGE_HEIGHT,
      turn: "upright",
    });
    const slack = 12;
    for (const [drawn, wanted] of [
      [x, PAGE_WIDTH / 4],
      [y, PAGE_HEIGHT / 4],
      [width, PAGE_WIDTH / 2],
      [height, PAGE_HEIGHT / 2],
    ] as const) {
      expect(Number.isInteger(drawn)).toBe(true);
      expect(Math.abs(drawn - wanted)).toBeLessThanOrEqual(slack);
    }

    await review.getByRole("button", { name: "Save", exact: true }).click();
    await expect(savedNotice(page)).toBeVisible();
    expect(askedOf(asked, "savePanelExport")).toEqual([TOKEN]);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: READER_MORE })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(pageImage(page, 2)).toBeVisible();
  });

  test("says a saved panel is saved over the page as it was", async ({
    context,
    platform,
  }) => {
    const { page, asked } = await reading(
      { savePanelExport: () => "saved" },
      { fit: "width" },
    )({ context, platform });
    await expect(pageImage(page, 1)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(pageImage(page, 2)).toBeVisible();
    const unzoomed = await boxOf(pageImage(page, 2));
    await page.keyboard.press(`${commandKey(platform)}+=`);
    await expect
      .poll(async () => (await boxOf(pageImage(page, 2))).width)
      .toBeGreaterThan(unzoomed.width);
    const before = await boxOf(pageImage(page, 2));
    const dialog = await openCrop(page, 2);
    await dialog.getByRole("button", { name: "Review crop" }).click();

    await reviewDialog(page)
      .getByRole("button", { name: "Save", exact: true })
      .click();

    await expect(savedNotice(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await boxOf(pageImage(page, 2))).toEqual(before);
    expect(pagesShown(asked).filter((shown) => shown !== 0)).toEqual([1]);
    await expect(savedNotice(page).getByRole("button")).toHaveAccessibleName(
      "Dismiss",
    );
    await expect(
      savedNotice(page).locator("xpath=ancestor::*[@aria-live='polite']"),
    ).toHaveCount(1);
  });

  test("keeps the saved notice clear of the bottom bar, and in place without it", async ({
    context,
    platform,
  }) => {
    await context.clock.install();
    const { page } = await reading({ savePanelExport: () => "saved" })({
      context,
      platform,
    });
    const review = await openReview(page);
    await stopTheClock(page);

    await review.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => {
        await page.clock.runFor(FRAMES_MS);
        return savedNotice(page).isVisible();
      })
      .toBe(true);

    await expect(
      page.getByRole("button", { name: "Hide the controls", exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        boxesOverlap(
          await boxOf(savedNotice(page)),
          await boxOf(bottomBar(page)),
        ),
      )
      .toBe(false);

    await page.keyboard.press("m");
    await expect(
      page.getByRole("button", { name: "Show the controls", exact: true }),
    ).toBeVisible();
    await expect(savedNotice(page)).toBeInViewport({ ratio: 1 });
  });

  test("says a panel is saved even when the crop is taken away as it closes", async ({
    context,
    platform,
  }) => {
    const pending = Promise.withResolvers<Outcome>();
    const { page } = await reading({
      savePanelExport: () => pending.promise,
    })({ context, platform });
    await saveReviewed(page);
    await page.evaluate(() => {
      const watcher = new MutationObserver(() => {
        if (document.querySelector('[role="dialog"][data-state="closed"]')) {
          watcher.disconnect();
          dispatchEvent(new Event("omnileaf-panel-export-revoked"));
        }
      });
      watcher.observe(document.body, { attributes: true, subtree: true });
    });

    pending.resolve("saved");

    await expect(savedNotice(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("says a panel is saved when the reader goes as the save ends, and leaves a newer crop open", async ({
    context,
    platform,
  }) => {
    const pending = Promise.withResolvers<Outcome>();
    const { page } = await reading({
      savePanelExport: () => pending.promise,
    })({ context, platform });
    await saveReviewed(page);
    await revoke(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const newer = await openCrop(page);

    pending.resolve("saved");

    await expect(page.getByText("Image saved.")).toBeAttached();
    await expect(newer).toBeVisible();
    await expect(
      newer.getByRole("button", { name: "Review crop" }),
    ).toBeEnabled();
  });

  test("says the old image is gone when the reader goes while the new one is written", async ({
    context,
    platform,
  }) => {
    const pending = Promise.withResolvers<Outcome>();
    const told = Promise.withResolvers<null>();
    const { page } = await reading({
      savePanelExport: async (_token, onWriting) => {
        await onWriting.send(null);
        told.resolve(null);
        return pending.promise;
      },
    })({ context, platform });
    await saveReviewed(page);
    await told.promise;
    await revoke(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    pending.resolve("oldFileGone");

    await expect(notice(page, OLD_FILE_GONE)).toBeVisible();
    await expect(savedNotice(page)).toHaveCount(0);
  });

  test("says the old image is gone in the crop when Back came just before the writing began", async ({
    context,
    platform,
  }) => {
    const pending = Promise.withResolvers<Outcome>();
    const { page } = await reading({
      savePanelExport: () => pending.promise,
    })({ context, platform });
    await saveReviewed(page);
    await page.keyboard.press("Escape");
    await expect(cropDialog(page)).toBeVisible();

    pending.resolve("oldFileGone");

    await expect(cropDialog(page).getByRole("status")).toHaveText(
      OLD_FILE_GONE,
    );
  });

  test.describe("once the old image is gone", () => {
    const oldFileGoneNotice = (page: Page): Locator =>
      notice(page, OLD_FILE_GONE);

    async function showPageAs(
      page: Page,
      state: DocumentVisibilityState,
    ): Promise<void> {
      await page.evaluate((shown) => {
        Object.defineProperty(document, "visibilityState", {
          value: shown,
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, state);
    }

    /** Reviews a crop with the page's clock stopped, so the words are on screen for as long as a test says. */
    async function replaceAnImage(
      opening: OpeningFixtures,
      outcomes: Outcome[] = ["oldFileGone"],
    ): Promise<{ page: Page; review: Locator }> {
      await opening.context.clock.install();
      const { page } = await reading({
        savePanelExport: () => outcomes.shift() ?? "failed",
      })(opening);
      const review = await openReview(page);
      await stopTheClock(page);
      return { page, review };
    }

    const save = (review: Locator): Promise<void> =>
      review.getByRole("button", { name: "Save", exact: true }).click();

    async function expectNoDialog(page: Page): Promise<void> {
      await expect
        .poll(async () => {
          await page.clock.runFor(FRAMES_MS);
          return page.getByRole("dialog").count();
        })
        .toBe(0);
    }

    test("says so again when the app locks as the reader comes back to it", async ({
      context,
      platform,
    }) => {
      const { page, review } = await replaceAnImage({ context, platform });
      await showPageAs(page, "hidden");
      await save(review);
      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);
      await page.clock.runFor(LONG_AWAY_MS);
      await expect(oldFileGoneNotice(page)).toHaveCount(0);

      await showPageAs(page, "visible");
      await page.clock.runFor(LOCKED_WITHIN_MS);
      await revoke(page);

      await expectNoDialog(page);
      await expect(oldFileGoneNotice(page)).toHaveCount(1);
      await page.clock.runFor(LONG_AWAY_MS);
      await expect(oldFileGoneNotice(page)).toBeVisible();
      await oldFileGoneNotice(page)
        .getByRole("button", { name: "Dismiss" })
        .click();
      await page.clock.runFor(LONG_AWAY_MS);
      await expect(oldFileGoneNotice(page)).toHaveCount(0);
    });

    test("says nothing more when the app locks after the reader saw it", async ({
      context,
      platform,
    }) => {
      const { page, review } = await replaceAnImage({ context, platform });
      await save(review);
      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);
      await page.clock.runFor(SEEN_MS);

      await revoke(page);

      await expectNoDialog(page);
      await page.clock.runFor(LONG_AWAY_MS);
      await expect(oldFileGoneNotice(page)).toHaveCount(0);
    });

    test("keeps saying so through Back until it was seen", async ({
      context,
      platform,
    }) => {
      const { page, review } = await replaceAnImage({ context, platform });
      await save(review);
      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);

      await page.keyboard.press("Escape");
      await expect(cropDialog(page).getByRole("status")).toHaveText(
        OLD_FILE_GONE,
      );
      await expect(oldFileGoneNotice(page)).toHaveCount(0);
      await page.keyboard.press("Escape");

      await expectNoDialog(page);
      await expect(oldFileGoneNotice(page)).toHaveCount(1);
    });

    test("says nothing more when Back closes the crop after the reader saw it", async ({
      context,
      platform,
    }) => {
      const { page, review } = await replaceAnImage({ context, platform });
      await save(review);
      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);
      await page.clock.runFor(SEEN_MS);

      await page.keyboard.press("Escape");
      await expect(cropDialog(page).getByRole("status")).toHaveText("");
      await page.keyboard.press("Escape");

      await expectNoDialog(page);
      await page.clock.runFor(LONG_AWAY_MS);
      await expect(oldFileGoneNotice(page)).toHaveCount(0);
    });

    test("says only that the image is saved once saving again works", async ({
      context,
      platform,
    }) => {
      const { page, review } = await replaceAnImage({ context, platform }, [
        "oldFileGone",
        "saved",
      ]);
      await save(review);
      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);

      await save(review);

      await expectNoDialog(page);
      await expect(savedNotice(page)).toHaveCount(1);
      await expect(oldFileGoneNotice(page)).toHaveCount(0);
    });

    test("says so again when Screenshot mode takes the crop away", async ({
      context,
      platform,
    }) => {
      const { page, review } = await replaceAnImage({ context, platform });
      await save(review);
      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);

      await pressScreenshotMode(page, platform);

      await expectNoDialog(page);
      await expect
        .poll(async () => {
          await page.clock.runFor(SEEN_MS);
          return oldFileGoneNotice(page).count();
        })
        .toBe(1);
    });

    test("keeps the words in the dialog when the screen turns", async ({
      context,
      platform,
    }) => {
      const { page } = await reading({
        savePanelExport: () => "oldFileGone",
      })({ context, platform });
      const review = await openReview(page);
      await showPageAs(page, "hidden");
      await save(review);
      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);
      const { width, height } = page.viewportSize() ?? WIDE;

      await page.setViewportSize({ width: height, height: width });

      await expect(review.getByRole("status")).toHaveText(OLD_FILE_GONE);
      await expect(oldFileGoneNotice(page)).toHaveCount(0);
    });
  });

  test("crops and confirms with the keyboard alone", async ({
    context,
    platform,
  }) => {
    const { page, asked } = await reading({ savePanelExport: () => "saved" })({
      context,
      platform,
    });
    const dialog = await openCrop(page);

    await expect(
      dialog.getByRole("heading", { name: "Save a panel" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      dialog.getByRole("button", { name: "Top left corner" }),
    ).toBeFocused();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("ArrowDown");
    for (const name of ["Top right", "Bottom left", "Bottom right"]) {
      await page.keyboard.press("Tab");
      await expect(
        dialog.getByRole("button", { name: `${name} corner` }),
      ).toBeFocused();
    }
    await page.keyboard.press("ArrowLeft");
    await dialog.getByRole("button", { name: "Review crop" }).press("Enter");
    await reviewDialog(page)
      .getByRole("button", { name: "Save", exact: true })
      .press("Enter");

    await expect(savedNotice(page)).toBeVisible();
    expect(askedOf(asked, "previewPanelExport")).toEqual([
      { ...FIRST_CROP, x: 235, y: 338, width: 1339, height: 2025 },
    ]);
    await expect(pageImage(page, 1)).toBeAttached();
  });

  test("takes every tap and drag while the crop is open", async ({
    context,
    platform,
    hasTouch,
  }) => {
    const { page, asked } = await reading()({ context, platform });
    const dialog = await openCrop(page);

    const point = await pointOn(dialog, 0.35, 0.35);
    if (hasTouch) {
      await page.touchscreen.tap(point.x, point.y);
    } else {
      await page.mouse.click(point.x, point.y);
    }
    await dialog.getByRole("button", { name: "Review crop" }).click();
    await expect(reviewDialog(page)).toBeVisible();

    const [{ x, y, width, height }] = askedOf(asked, "previewPanelExport") as [
      typeof FIRST_CROP,
    ];
    const slack = 12;
    expect(Math.abs(x - PAGE_WIDTH * 0.35)).toBeLessThanOrEqual(slack);
    expect(Math.abs(y - PAGE_HEIGHT * 0.35)).toBeLessThanOrEqual(slack);
    expect(x + width).toBe(FIRST_CROP.x + FIRST_CROP.width);
    expect(y + height).toBe(FIRST_CROP.y + FIRST_CROP.height);
    expect(pagesShown(asked).filter((shown) => shown !== 0)).toEqual([]);
    await expect(pageImage(page, 1)).toBeAttached();
  });

  for (const [name, look, zooms] of [
    ["at original size", { fit: "original" }, false],
    ["at a zoomed fit", { fit: "width" }, true],
  ] as const) {
    test(`crops the same page pixels ${name} and gives the view back as it was`, async ({
      context,
      platform,
    }) => {
      const { page, asked } = await reading({}, look)({ context, platform });
      await expect(pageImage(page, 1)).toBeVisible();
      if (zooms) {
        const unzoomed = await boxOf(pageImage(page, 1));
        await page.keyboard.press(`${commandKey(platform)}+=`);
        await expect
          .poll(async () => (await boxOf(pageImage(page, 1))).width)
          .toBeGreaterThan(unzoomed.width);
      }
      const before = await boxOf(pageImage(page, 1));

      const dialog = await openCrop(page);
      await dialog.getByRole("button", { name: "Review crop" }).click();
      await expect(reviewDialog(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await cropDialog(page).getByRole("button", { name: "Cancel" }).click();

      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(askedOf(asked, "previewPanelExport")).toEqual([FIRST_CROP]);
      expect(await boxOf(pageImage(page, 1))).toEqual(before);
    });
  }

  for (const [direction, half, x, width] of [
    ["leftToRight", 1, 0, 500],
    ["leftToRight", 2, 500, 501],
    ["rightToLeft", 1, 500, 501],
    ["rightToLeft", 2, 0, 500],
  ] as const) {
    test(`starts from half ${String(half)} of a split page read ${direction}`, async ({
      context,
      platform,
    }) => {
      const { page, asked } = await readingWidePages(direction)({
        context,
        platform,
      });
      await splitThePage(page);
      if (half === 2) {
        await page.keyboard.press(
          direction === "leftToRight" ? "ArrowRight" : "ArrowLeft",
        );
      }
      await expect(page.getByText(`Half ${String(half)} of 2`)).toBeAttached();

      const dialog = await openCrop(page);
      await dialog.getByRole("button", { name: "Review crop" }).click();

      await expect(reviewDialog(page)).toBeVisible();
      expect(askedOf(asked, "previewPanelExport")).toMatchObject([
        { x, y: 0, width, height: 700, pageWidth: 1001, pageHeight: 700 },
      ]);
    });
  }

  test("is offered again once a rotated page is upright", async ({
    context,
    platform,
  }) => {
    const { page, asked } = await reading()({ context, platform });
    for (const angle of ["90deg", "180deg", "270deg"]) {
      await rotatePage(page, angle);
      await expectNoCropOffered(page);
    }

    await rotatePage(page, "none");
    const dialog = await openCrop(page);
    await dialog.getByRole("button", { name: "Review crop" }).click();

    await expect(reviewDialog(page)).toBeVisible();
    expect(askedOf(asked, "previewPanelExport")).toEqual([FIRST_CROP]);
  });

  test("is not offered on a split page turned upside down", async ({
    context,
    platform,
  }) => {
    const { page } = await readingWidePages("leftToRight")({
      context,
      platform,
    });
    await splitThePage(page);
    await rotatePage(page, "90deg");
    await rotatePage(page, "180deg");
    await expect(page.getByText("Half 1 of 2")).toBeAttached();

    await expectNoCropOffered(page);
  });

  test("offers either page of a spread", async ({ context, platform }) => {
    const { page, asked } = await reading(
      {
        openBook: () => ({
          ...readerBook({ ...NOT_STARTED, startPage: 1 }),
          readingDirection: "rightToLeft",
          generation: GENERATION,
        }),
      },
      { layout: "two" },
    )({ context, platform });
    await expect(pageImage(page, 2)).toBeVisible();
    await expect(pageImage(page, 3)).toBeVisible();

    const dialog = await openCrop(page, 2);
    await dialog.getByRole("button", { name: "Page 3", exact: true }).click();
    await expect(
      dialog.getByRole("img", { name: "Page 3", exact: true }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Review crop" }).click();

    await expect(reviewDialog(page)).toBeVisible();
    expect(askedOf(asked, "previewPanelExport")).toEqual([
      { ...FIRST_CROP, path: `page/v1/${BOOK_ID}/1/2` },
    ]);
  });

  for (const [kind, message] of [
    ["tooLarge", "The crop is too large. Choose a smaller area."],
    ["unsupported", "This page can't be cropped."],
    ["expired", "The crop couldn't be prepared. Try again."],
  ] as const) {
    test(`stays on the crop when the preview is ${kind}`, async ({
      context,
      platform,
    }) => {
      const { page } = await reading({ previewPanelExport: () => ({ kind }) })({
        context,
        platform,
      });
      const dialog = await openCrop(page);
      const review = dialog.getByRole("button", { name: "Review crop" });
      const before = await boxOf(review);

      await review.click();

      await expect(dialog.getByRole("status")).toHaveText(message);
      await expect(review).toBeEnabled();
      expect(await boxOf(review)).toEqual(before);
    });
  }

  test("keeps the same preview to try again, and returns to the same crop when the picker is cancelled", async ({
    context,
    platform,
  }) => {
    const outcomes: Outcome[] = ["placeRefused", "failed", "cancelled"];
    const { page, asked } = await reading({
      savePanelExport: () => outcomes.shift() ?? "failed",
    })({ context, platform });
    const review = await openReview(page);
    const save = review.getByRole("button", { name: "Save", exact: true });

    await save.click();
    await expect(review.getByRole("status")).toHaveText(
      "Can't save here. Choose another place.",
    );
    await save.click();
    await expect(review.getByRole("status")).toHaveText(
      "The image couldn't be saved. Try again.",
    );
    expect(askedOf(asked, "discardPanelExport")).toEqual([]);
    await save.click();

    const dialog = cropDialog(page);
    await expect(dialog).toBeVisible();
    await expect
      .poll(() => askedOf(asked, "discardPanelExport"))
      .toEqual([TOKEN]);
    expect(askedOf(asked, "savePanelExport")).toEqual([TOKEN, TOKEN, TOKEN]);
    await expect(page.getByText("Image saved.")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Review crop" }).click();
    await expect(reviewDialog(page)).toBeVisible();
    expect(askedOf(asked, "previewPanelExport")).toEqual([
      FIRST_CROP,
      FIRST_CROP,
    ]);
  });

  for (const [delivery, outcome, message] of [
    ["Save", "placeRefused", "Can't save here. Choose another place."],
    ["Save", "oldFileGone", OLD_FILE_GONE],
    ["Save", "busy", "Still working on the last one."],
    ["Share", "tooManyShares", "Too many shares. Try again in a few minutes."],
    ["Share", "failed", "The image couldn't be shared. Try again."],
  ] as const) {
    test(`says why it could not ${delivery.toLowerCase()} when the answer is ${outcome}`, async ({
      context,
      platform,
    }) => {
      const { page } = await reading({
        savePanelExport: () => outcome,
        sharePanelExport: () => outcome,
      })({ context, platform });
      const review = await openReview(page);

      await review.getByRole("button", { name: delivery, exact: true }).click();

      await expect(review.getByRole("status")).toHaveText(message);
      await expect(savedNotice(page)).toHaveCount(0);
      await expect(
        review.getByRole("img", { name: "Selected panel" }),
      ).toBeVisible();
    });
  }

  test("cancelling leaves the book, its place and its bookmarks as they were", async ({
    context,
    platform,
  }) => {
    const { page, asked } = await reading()({ context, platform });
    await openReview(page);
    const before = asked.length;

    await page.keyboard.press("Escape");
    await expect(cropDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const since = asked.slice(before).map(([command]) => command);
    expect(since.filter((command) => command !== "followBackHistory")).toEqual([
      "discardPanelExport",
    ]);
    expect(pagesShown(asked).filter((shown) => shown !== 0)).toEqual([]);
    await expect(pageImage(page, 1)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`, "u"));
  });

  const HIDING = {
    "Screenshot mode": pressScreenshotMode,
    "the lock screen": revoke,
  } as const;

  for (const [name, hide] of Object.entries(HIDING)) {
    test(`${name} drops a preview still being made`, async ({
      context,
      platform,
    }) => {
      const pending = Promise.withResolvers<Preview>();
      const { page, asked } = await reading({
        previewPanelExport: () => pending.promise,
      })({ context, platform });
      const dialog = await openCrop(page);
      await dialog.getByRole("button", { name: "Review crop" }).click();
      await expect
        .poll(() => askedOf(asked, "previewPanelExport"))
        .toHaveLength(1);

      await hide(page, platform);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      pending.resolve(READY);

      await expect
        .poll(() => askedOf(asked, "discardPanelExport"))
        .toEqual([TOKEN]);
      await expect(
        page.getByRole("img", { name: "Selected panel" }),
      ).toHaveCount(0);
    });

    for (const delivery of ["save", "share"] as const) {
      test(`${name} takes back a ${delivery} still under way and shows nothing of it`, async ({
        context,
        platform,
      }) => {
        const pending = Promise.withResolvers<Outcome>();
        const { page, asked } = await reading({
          savePanelExport: () => pending.promise,
          sharePanelExport: () => pending.promise,
        })({ context, platform });
        const review = await openReview(page);
        await review
          .getByRole("button", {
            name: delivery === "save" ? "Save" : "Share",
            exact: true,
          })
          .click();
        await expect
          .poll(() =>
            askedOf(
              asked,
              delivery === "save" ? "savePanelExport" : "sharePanelExport",
            ),
          )
          .toEqual([TOKEN]);

        await hide(page, platform);

        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect
          .poll(() => askedOf(asked, "discardPanelExport"))
          .toEqual([TOKEN]);
        pending.resolve("expired");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(
          page.getByRole("img", { name: "Selected panel" }),
        ).toHaveCount(0);
      });
    }
  }

  test("cannot be opened in Screenshot mode", async ({ context, platform }) => {
    const { page } = await reading()({ context, platform });
    await expect(pageImage(page, 1)).toBeVisible();
    await pressScreenshotMode(page, platform);

    await openMore(page);

    await expect(page.getByText("Jump to page", { exact: true })).toBeVisible();
    await expect(page.getByText("Save a panel", { exact: true })).toHaveCount(
      0,
    );
  });

  test("is not offered where the app can neither save nor share a crop", async ({
    context,
    platform,
  }) => {
    const { page } = await reading({
      panelExportCapabilities: () => ({ save: false, share: false }),
    })({ context, platform });

    await openMore(page);

    await expect(page.getByText("Jump to page", { exact: true })).toBeVisible();
    await expect(page.getByText("Save a panel", { exact: true })).toHaveCount(
      0,
    );
  });

  test("a cancelled save is taken back in the app's core as well", async ({
    context,
    platform,
  }) => {
    const pending = Promise.withResolvers<Outcome>();
    const { page, asked } = await reading({
      savePanelExport: () => pending.promise,
    })({ context, platform });
    const review = await openReview(page);
    await review.getByRole("button", { name: "Save", exact: true }).click();

    await page.keyboard.press("Escape");

    await expect(cropDialog(page)).toBeVisible();
    await expect
      .poll(() => askedOf(asked, "discardPanelExport"))
      .toEqual([TOKEN]);
    pending.resolve("expired");
    await expect(
      cropDialog(page).getByRole("button", { name: "Review crop" }),
    ).toBeEnabled();
    await expect(cropDialog(page).getByRole("status")).toHaveText("");
  });

  for (const [ending, outcome] of [
    ["ends in a notice", "saved"],
    ["ends in a reason", "failed"],
  ] as const) {
    test(`a save being written keeps the dialog through Back until it ${ending}`, async ({
      context,
      platform,
    }) => {
      const pending = Promise.withResolvers<Outcome>();
      const told = Promise.withResolvers<null>();
      const { page, asked } = await reading({
        savePanelExport: async (_token, onWriting) => {
          await onWriting.send(null);
          told.resolve(null);
          return pending.promise;
        },
      })({ context, platform });
      const review = await openReview(page);
      const save = review.getByRole("button", { name: "Save", exact: true });
      await save.click();
      await told.promise;

      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      await expect(review).toBeVisible();
      await expect(save).toBeDisabled();
      expect(askedOf(asked, "discardPanelExport")).toEqual([]);
      pending.resolve(outcome);
      if (outcome === "saved") {
        await expect(savedNotice(page)).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      } else {
        await expect(review.getByRole("status")).toHaveText(
          "The image couldn't be saved. Try again.",
        );
        await page.keyboard.press("Escape");
        await expect(cropDialog(page)).toBeVisible();
      }
    });
  }
});

for (const stage of ["crop", "review"] as const) {
  test(`keeps Rotate in the settings beside it out of reach, and gives up the ${stage} if the page turns`, async ({
    context,
    platform,
  }) => {
    const { page, asked } = await reading()({ context, platform });
    await page.setViewportSize({ width: 1280, height: 800 });
    await openReadingSettings(page);
    await (stage === "crop" ? openCrop(page) : openReview(page));
    const row = page.locator("button").filter({ hasText: /^\s*Rotate\s*$/u });
    await expect(row).toBeAttached();
    await row.scrollIntoViewIfNeeded();
    expect(await isUncovered(row)).toBe(false);

    await row.dispatchEvent("click");

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.locator('[data-reader-preview] img[alt="Page 1"]'),
    ).toHaveCSS("rotate", "90deg");
    await expect(page.getByRole("img", { name: "Selected panel" })).toHaveCount(
      0,
    );
    await expect
      .poll(() => askedOf(asked, "discardPanelExport"))
      .toEqual(stage === "crop" ? [] : [TOKEN]);
    await expectNoCropOffered(page);
  });
}
