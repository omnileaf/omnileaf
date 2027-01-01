import type { Locator, Page } from "@playwright/test";

import type { PanelPreviewRequest } from "../../src/lib/ipc/bindings.ts";
import { startAutoScroll } from "./auto-scroll.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  viewportOf,
} from "./fixtures.ts";
import { openJump } from "./jump-to-page.ts";
import {
  croppingBackend,
  deliveryButton,
  openCrop,
  openReview,
  expectCropReached,
  refusingBackend,
  reviewDialog,
  TALL_PANEL,
  TOKEN,
} from "./panel-export.ts";
import {
  BOOK_ID,
  openLongStrip,
  pressControl,
  READER_MORE,
  servePages,
  tallStripBackend,
  waitForTheBook,
} from "./reader-book.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const PHONES = [
  {
    phone: "a phone",
    upright: { width: 412, height: 915 },
    sideways: { width: 915, height: 412 },
  },
  {
    phone: "a small phone",
    upright: { width: 320, height: 640 },
    sideways: { width: 640, height: 320 },
  },
] as const;
/** What Android's number keyboard leaves of a phone's window, and the least it was measured to leave on the lowest one. */
const OVER_KEYBOARDS = [
  { width: 640, height: 320, over: 136 },
  { width: 640, height: 360, over: 155 },
  { width: 800, height: 360, over: 155 },
  { width: 915, height: 412, over: 212 },
  { width: 320, height: 640, over: 394 },
] as const;
const TYPING_SCALES = [1, 1.3, LARGEST_TEXT_SCALE] as const;
const TOO_LARGE = [
  { window: "an unfolded phone", size: { width: 700, height: 840 } },
  { window: "a tablet", size: { width: 1024, height: 768 } },
] as const;
const NOTHING_ASKED = { x: NaN, y: NaN, pageWidth: 1, pageHeight: 1 };
const WIDEST_SHEET = 640;
const TARGET = 48;
const SYSTEM_BAR = 24;
const LOWEST_CROPS = [
  { width: 640, height: 360 },
  { width: 800, height: 360 },
  { width: 320, height: 568 },
] as const;
const SCALES = [1, LARGEST_TEXT_SCALE] as const;
/** A lower window, for its text, keeps the quick settings in Reading settings alone. */
const LEAST_FOR_QUICK_SETTINGS = 340;
/** How much of the window under the top bar the page to crop takes, where half of it would leave the page beside unused room. */
const PICTURE_SHARE = 0.75;

let reviewed: Omit<PanelPreviewRequest, "path">[] = [];

function keepingReviews(backend: FakeBackend): FakeBackend {
  const cropping = croppingBackend(backend);
  return {
    ...cropping,
    previewPanelExport: (request) => {
      reviewed.push(request);
      return { kind: "ready", token: TOKEN, pngBase64: TALL_PANEL };
    },
  };
}

function button(within: Page | Locator, name: string): Locator {
  return within.getByRole("button", { name, exact: true });
}

function percent(value: number): string {
  return `${String(Math.round(value * 100))}%`;
}

async function openReader(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  const more = page.getByRole("button", { name: READER_MORE });
  if (!(await more.isVisible())) {
    await page.keyboard.press("m");
  }
  await settle(more);
}

async function expectLightInReadingSettings(page: Page): Promise<void> {
  await pressControl(button(page, "Reading settings"));
  const settings = page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
  await expect(settings).toBeVisible();
  for (const name of ["Brightness", "Warmth"]) {
    const slider = settings.getByRole("slider", { name });
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toBeInViewport({ ratio: 1 });
  }
}

async function expectWholeOnScreen(
  page: Page,
  controls: readonly Locator[],
): Promise<void> {
  const { width, height } = viewportOf(page);
  for (const control of controls) {
    await expect(control).toBeInViewport({ ratio: 1 });
    const box = await boxOf(control);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  }
}

/** Turns the phone and gives back whether the element open before is the one open now. */
async function turnTo(
  page: Page,
  dialog: Locator,
  size: { width: number; height: number },
): Promise<boolean> {
  const before = await dialog.elementHandle();
  await page.setViewportSize(size);
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(size.width);
  await settle(dialog);
  return before.evaluate((element) => element.isConnected);
}

test.describe("an Android phone's reader", { tag: "@native" }, () => {
  test.use({ backend: keepingReviews(DEFAULT_BACKEND) });
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "a phone's own forms are Android's");
    reviewed = [];
  });

  test.describe("saving a panel in a low window", () => {
    test.use({ backend: refusingBackend(DEFAULT_BACKEND) });

    for (const size of LOWEST_CROPS) {
      test(`reaches every button of the crop at ${String(size.width)} by ${String(size.height)} and 200% text`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await page.addInitScript((foot) => {
          document.addEventListener("DOMContentLoaded", () => {
            document.documentElement.style.setProperty(
              "--system-inset-bottom",
              `${String(foot)}px`,
            );
          });
        }, SYSTEM_BAR);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openReader(page);

        await expectCropReached(page, SYSTEM_BAR);
      });
    }
  });

  for (const { phone, upright, sideways } of PHONES) {
    test.describe(`${phone} on its side`, () => {
      test.use({ viewport: sideways });

      for (const scale of SCALES) {
        test.describe(`with text at ${percent(scale)}`, () => {
          test.beforeEach(async ({ page }) => {
            await setTextScale(page, scale);
            await openReader(page);
          });

          test("Jump to page comes up from the bottom as a sheet no wider than Android allows", async ({
            page,
          }) => {
            const sheet = await openJump(page);
            await settle(sheet);

            const box = await boxOf(sheet);
            expect(box.width).toBe(Math.min(WIDEST_SHEET, sideways.width));
            expect(box.x).toBeCloseTo((sideways.width - box.width) / 2, 0);
            expect(box.y + box.height).toBeCloseTo(sideways.height, 0);
            await expect(button(sheet, "Close")).toBeVisible();
            await expectWholeOnScreen(page, [
              sheet.getByRole("textbox"),
              button(sheet, "Cancel"),
              button(sheet, "Jump"),
            ]);
            expect(await sidewaysOverflow(page, "body")).toEqual([]);
            expect(await textClippedUnmarked(page)).toEqual([]);
          });

          test("Save a panel fills the screen, the page as large as fits beside its button", async ({
            page,
          }) => {
            const dialog = await openCrop(page);

            expect(await boxOf(dialog)).toEqual({ x: 0, y: 0, ...sideways });
            await expect(button(dialog, "Cancel")).toHaveCount(0);
            const review = button(dialog, "Review crop");
            await expectWholeOnScreen(page, [button(dialog, "Back"), review]);
            expect((await boxOf(review)).height).toBeGreaterThanOrEqual(TARGET);
            const { y, height } = await boxOf(
              dialog.locator("[data-panel-crop-surface]"),
            );
            const underTheBar = y - TARGET / 2;
            expect(height).toBeGreaterThan(
              (sideways.height - underTheBar) * PICTURE_SHARE,
            );
            await expectWholeOnScreen(page, [
              button(dialog, "Top left corner"),
              button(dialog, "Bottom right corner"),
            ]);
            expect(await sidewaysOverflow(page, "body")).toEqual([]);
            expect(await textClippedUnmarked(page)).toEqual([]);
          });

          test("Review crop shows a tall panel, Save and Share whole", async ({
            page,
          }) => {
            const review = await openReview(page);
            await settle(review);

            expect(await boxOf(review)).toEqual({ x: 0, y: 0, ...sideways });
            await expectWholeOnScreen(page, [
              review.getByRole("img", { name: "Selected panel" }),
              deliveryButton(review, "Save"),
              deliveryButton(review, "Share"),
            ]);
            expect(await sidewaysOverflow(page, "body")).toEqual([]);
            expect(await textClippedUnmarked(page)).toEqual([]);
          });

          test("the light's panel stays on the screen and scrolls to both sliders", async ({
            page,
          }) => {
            const quickSettings = page.getByRole("group", {
              name: "Quick settings",
            });
            if (sideways.height < LEAST_FOR_QUICK_SETTINGS * scale) {
              await expect(quickSettings).toHaveCount(0);
              await expectLightInReadingSettings(page);
              return;
            }
            await pressControl(
              quickSettings.getByRole("button", { name: "Light" }),
            );
            const panel = page.getByRole("dialog", { name: /^Light/u });
            await settle(panel);

            await expectWholeOnScreen(page, [panel]);
            for (const name of ["Warmth", "Brightness"]) {
              const slider = panel.getByRole("slider", { name });
              await slider.scrollIntoViewIfNeeded();
              await expect(slider).toBeInViewport({ ratio: 1 });
            }
            await panel
              .getByText("Light, for this reader only")
              .scrollIntoViewIfNeeded();
            await expect(
              panel.getByText("Light, for this reader only"),
            ).toBeInViewport({ ratio: 1 });
          });
        });
      }

      test("Jump to page keeps the number typed, turned either way", async ({
        page,
      }) => {
        await openReader(page);
        const sheet = await openJump(page);
        const field = sheet.getByRole("textbox");
        await field.fill("12");

        for (const size of [upright, sideways]) {
          expect(await turnTo(page, sheet, size)).toBe(true);
          await expect(field).toHaveValue("12");
          await expect(field).toBeFocused();
        }
        await button(sheet, "Jump").tap();

        await expect(sheet).toHaveCount(0);
        await expect(page.getByRole("slider", { name: "Page" })).toHaveValue(
          "12",
        );
      });

      test("Save a panel keeps the crop and its review, turned either way", async ({
        page,
      }) => {
        await openReader(page);
        const dialog = await openCrop(page);
        await button(dialog, "Top left corner").press("Shift+ArrowRight");
        const selection = dialog.locator("[data-panel-crop-selection]");
        const chosen = await selection.getAttribute("style");
        const from = await selection.evaluate((element) => ({
          left: Number.parseFloat(element.style.left),
          top: Number.parseFloat(element.style.top),
        }));

        for (const size of [upright, sideways]) {
          expect(await turnTo(page, dialog, size)).toBe(true);
          await expect(selection).toHaveAttribute("style", chosen ?? "");
          expect(await boxOf(dialog)).toEqual({ x: 0, y: 0, ...size });
        }
        await button(dialog, "Review crop").tap();
        const review = reviewDialog(page);
        await expect(review.getByRole("img")).toBeVisible();
        for (const size of [upright, sideways]) {
          expect(await turnTo(page, review, size)).toBe(true);
          await expectWholeOnScreen(page, [
            review.getByRole("img", { name: "Selected panel" }),
            deliveryButton(review, "Save"),
            deliveryButton(review, "Share"),
          ]);
          const [picture, save] = await Promise.all([
            boxOf(review.getByRole("img", { name: "Selected panel" })),
            boxOf(deliveryButton(review, "Save")),
          ]);
          expect(
            size === upright
              ? picture.y + picture.height <= save.y
              : picture.x + picture.width <= save.x,
          ).toBe(true);
        }

        expect(reviewed).toHaveLength(1);
        const [{ x, y, pageWidth, pageHeight } = NOTHING_ASKED] = reviewed;
        expect((100 * x) / pageWidth).toBeCloseTo(from.left, 0);
        expect((100 * y) / pageHeight).toBeCloseTo(from.top, 0);
      });

      test.describe("while a long strip scrolls by itself", () => {
        test.use({
          backend: tallStripBackend(DEFAULT_BACKEND),
          viewport: upright,
        });

        for (const scale of SCALES) {
          test(`the speed's sheet stays a sheet with all of it in reach, with text at ${percent(scale)}`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await page.clock.install();
            await openLongStrip(page, {
              "omnileaf.readerSettings.all": JSON.stringify({
                autoScrollSpeed: "set",
              }),
            });
            await startAutoScroll(page);
            await button(page, "Auto scroll speed, 3 screens a minute").click();
            const sheet = page.getByRole("dialog", {
              name: "Auto scroll speed",
            });
            await page.clock.resume();
            await settle(sheet);
            await sheet.getByRole("slider").press("ArrowRight");

            expect(await turnTo(page, sheet, sideways)).toBe(true);

            const box = await boxOf(sheet);
            expect(box.width).toBe(Math.min(WIDEST_SHEET, sideways.width));
            expect(box.x).toBeCloseTo((sideways.width - box.width) / 2, 0);
            expect(box.y + box.height).toBeCloseTo(sideways.height, 0);
            await expect(sheet).toContainText("Screens a minute: 4");
            const last = button(sheet, "Use the default (3)");
            await last.scrollIntoViewIfNeeded();
            await expectWholeOnScreen(page, [last, button(sheet, "Close")]);
            expect(await textClippedUnmarked(page)).toEqual([]);
          });
        }
      });

      test.describe("the first time a book is opened", () => {
        test.use({ hasSeenReaderGuide: false });

        for (const scale of SCALES) {
          test(`shows how to turn pages whole, with text at ${percent(scale)}`, async ({
            page,
          }) => {
            await setTextScale(page, scale);
            await servePages(page);
            await page.goto(`/read/${BOOK_ID}`);
            const guide = page.getByRole("note", { name: /to turn pages$/u });
            await settle(guide);

            await expectWholeOnScreen(page, [guide, button(guide, "Got it")]);
            await expect(
              guide.getByText("Tap to turn pages", { exact: true }),
            ).toBeInViewport({ ratio: 1 });
            const words = guide.getByText(/^Tap the right edge/u);
            await words.evaluate((element) => {
              element.scrollIntoView({ block: "end" });
            });
            await expect(words).toBeInViewport();
            await button(guide, "Got it").tap();
            await expect(guide).toHaveCount(0);
          });
        }
      });
    });
  }

  for (const { width, height, over } of OVER_KEYBOARDS) {
    for (const scale of TYPING_SCALES) {
      test.describe(`typing in a window ${String(width)} by ${String(height)} with text at ${percent(scale)}`, () => {
        test.use({ viewport: { width, height } });

        test("Jump to page shows the number, both buttons and what is wrong over the keyboard", async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openReader(page);
          const sheet = await openJump(page);
          const field = sheet.getByRole("textbox");
          await expect(field).toBeFocused();
          const typing = [
            field,
            button(sheet, "Cancel"),
            button(sheet, "Jump"),
          ];

          await page.evaluate(() => {
            document.documentElement.dataset["keyboardShown"] = "";
          });
          await page.setViewportSize({ width, height: over });
          await settle(sheet);
          await expectWholeOnScreen(page, typing);

          await page.keyboard.type("31");
          await expectWholeOnScreen(page, typing);
          await field.evaluate((element) => {
            element.addEventListener("blur", () => {
              element.dataset["lostFocus"] = "";
            });
          });
          await button(sheet, "Jump").tap();
          const wrong = sheet.getByRole("alert");
          await expect(wrong).toHaveText(
            "Use digits to enter a page from 1 to 30.",
          );
          await expectWholeOnScreen(page, [...typing, wrong]);
          await expect(field).toBeFocused();
          await expect(field).not.toHaveAttribute("data-lost-focus");
          expect(await textClippedUnmarked(page)).toEqual([]);

          await page.keyboard.type("12");
          await expectWholeOnScreen(page, typing);
          await page.keyboard.press("Enter");
          await expect(sheet).toHaveCount(0);
        });
      });
    }
  }

  for (const { window, size } of TOO_LARGE) {
    test.describe(window, () => {
      test.use({ viewport: size });

      test("keeps Jump to page a dialog in the middle", async ({ page }) => {
        await openReader(page);
        const dialog = await openJump(page);
        await settle(dialog);

        const box = await boxOf(dialog);
        expect(box.y + box.height).toBeLessThan(size.height - TARGET);
        await expect(button(dialog, "Close")).toHaveCount(0);
      });

      test("fills the screen with Save a panel, its button under the page", async ({
        page,
      }) => {
        await openReader(page);
        const dialog = await openCrop(page);
        await settle(dialog);

        expect(await boxOf(dialog)).toEqual({ x: 0, y: 0, ...size });
        const picture = await boxOf(
          dialog.locator("[data-panel-crop-surface]"),
        );
        expect(
          (await boxOf(button(dialog, "Review crop"))).y,
        ).toBeGreaterThanOrEqual(picture.y + picture.height);
      });
    });
  }

  test("a tablet's keyboard leaves Jump to page a dialog", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openReader(page);
    const dialog = await openJump(page);

    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setDeviceMetricsOverride", {
      width: 1024,
      height: 400,
      screenWidth: 1024,
      screenHeight: 768,
      deviceScaleFactor: 1,
      mobile: true,
    });

    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(400);
    await expect(button(dialog, "Close")).toHaveCount(0);
  });
});
