import type { Locator, Page } from "@playwright/test";

import { showKeyboard } from "./android-keyboard.ts";
import {
  CAMERA,
  CAMERA_SIDES,
  keepClearOf,
  type Sides,
  sidesKept,
} from "./camera-room.ts";
import {
  COVER_SERIES,
  coverFrame,
  coverPage,
  coverStage,
  openCoverBooks,
  openCoverPages,
  openCoverPhone,
  openCoverSheet,
  openSeriesMenu,
  placedPicture,
  placePage,
  placing,
  zoomSlider,
} from "./change-cover.ts";
import { CommandFailure, emitFakeEvent } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  isUncovered,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  targetOf,
  test,
} from "./fixtures.ts";
import { sampleBookId } from "../../src/lib/sample-library/sample-library.ts";
import {
  pressControl,
  READER_MORE,
  tapForTheControls,
  waitForTheBook,
} from "./reader-book.ts";
import { pressBack } from "./shell-backs.ts";
import { devToolsFinger, twoFingersOn } from "./touch-finger.ts";

const READ_BOOK = sampleBookId(4, 3);
const BOOK_AWAY = {
  code: "bookNotConnected",
  message: "the book's folder isn't there",
} as const;
const PHONE = { width: 412, height: 892 };
const NARROW_PHONE = { width: 320, height: 640 };
const PHONE_ON_ITS_SIDE = { width: 800, height: 360 };
const TOUCH_TARGET = 48;
const COVER_HEIGHT_PER_WIDTH = 1.5;
const MOVES = ["Move up", "Move down", "Move left", "Move right"] as const;
const FULL_SCREENS = [
  { screen: "the books", open: openCoverBooks },
  { screen: "the pages", open: openCoverPages },
  { screen: "the placing", open: (page: Page) => placePage(page, 1) },
] as const;
const SCREENS = [
  { screen: "the sheet", open: openCoverSheet },
  ...FULL_SCREENS,
] as const;
const TURNS = [
  { way: "on its side", held: PHONE, turned: PHONE_ON_ITS_SIDE },
  { way: "upright", held: PHONE_ON_ITS_SIDE, turned: PHONE },
] as const;
const SCREENSHOT_MODE_ON = JSON.stringify({ activity: { kind: "on" } });

function titleField(page: Page): Locator {
  return page.getByRole("textbox", { name: "Title" });
}

async function middleOf(target: Locator): Promise<{ x: number; y: number }> {
  const { x, y, width, height } = await boxOf(target);
  return { x: x + width / 2, y: y + height / 2 };
}

async function expectClearOfTheCamera(page: Page, sides: Sides): Promise<void> {
  await keepClearOf(page, sides);
  await expect.poll(() => sidesKept(page)).toEqual(sides);
  const { width } = PHONE_ON_ITS_SIDE;
  const dialog = page.getByRole("dialog");
  const parts = await dialog
    .getByRole("button")
    .or(dialog.getByRole("heading"))
    .filter({ visible: true })
    .all();
  expect(parts.length).toBeGreaterThan(1);
  for (const part of parts) {
    const box = await boxOf(part);
    expect(box.x).toBeGreaterThanOrEqual(sides.left);
    expect(box.x + box.width).toBeLessThanOrEqual(width - sides.right);
  }
}

async function expectCoverShape(page: Page): Promise<void> {
  const { width, height } = await boxOf(coverFrame(page));
  expect(height / width).toBeCloseTo(COVER_HEIGHT_PER_WIDTH, 2);
}

/** A picture always fills its frame, so it starts at or before each edge and ends at or after it. */
async function expectFrameFilled(page: Page): Promise<void> {
  const { x, y, width } = await placedPicture(page);
  expect(x).toBeLessThanOrEqual(0.01);
  expect(y).toBeLessThanOrEqual(0.01);
  expect(x + width).toBeGreaterThanOrEqual(0.99);
}

async function expectLargeTargets(screen: Locator): Promise<void> {
  for (const button of await screen.getByRole("button").all()) {
    const { width, height } = await targetOf(button);
    const name = await button.getAttribute("aria-label");
    expect(width, name ?? "").toBeGreaterThanOrEqual(TOUCH_TARGET);
    expect(height, name ?? "").toBeGreaterThanOrEqual(TOUCH_TARGET);
  }
}

test.describe(
  "changing a series' cover on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ viewport: PHONE });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "only the Android phone offers it");
    });

    test("sets a page of a book as the cover and takes it back with Undo", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const placer = await placePage(page, 3);

      await expectCoverShape(page);
      await placer.getByRole("button", { name: "Set cover" }).tap();

      const notice = page.getByText("Cover changed", { exact: true });
      await expect(notice).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(covers).toMatchObject([{ kind: "page" }]);
      await page.getByRole("button", { name: "Undo" }).tap();
      await expect(notice).toHaveCount(0);
      const menu = await openSeriesMenu(page);
      await menu.getByRole("menuitem", { name: "Change cover…" }).tap();
      await expect(
        page.getByRole("button", { name: "Use original cover" }),
      ).toHaveCount(0);
    });

    test("puts the original cover back at once, from a third row", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const placer = await placePage(page, 3);
      await placer.getByRole("button", { name: "Set cover" }).tap();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      const sheet = await openCoverSheet(page);
      await sheet.getByRole("button", { name: "Use original cover" }).tap();

      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByText("Cover changed", { exact: true }).last(),
      ).toBeVisible();
      expect(covers.at(-1)).toEqual({ kind: "original" });
    });

    test("goes back one screen at a time, then to the button that opened it", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await placePage(page, 3);

      await pressBack(page);
      await expect(coverPage(page, "Choose a page")).toBeVisible();
      await expect(
        coverPage(page, "Choose a page").getByRole("heading", { level: 2 }),
      ).toBeFocused();
      await pressBack(page);
      await expect(coverPage(page, "Choose a book")).toBeVisible();
      await pressBack(page);
      await expect(coverPage(page, "Change cover")).toBeVisible();
      await pressBack(page);

      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^More/u }).first(),
      ).toBeFocused();
    });

    test("leaves everything with Cancel and sets nothing", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const placer = await placePage(page, 3);

      await placer.getByRole("button", { name: "Cancel" }).tap();

      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(covers).toEqual([]);
    });

    test("moves the picture under a finger and keeps the frame full", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await placePage(page, 3);
      await page.getByRole("button", { name: "Zoom in" }).tap();
      await page.getByRole("button", { name: "Zoom in" }).tap();
      const start = await placedPicture(page);
      const { width } = await boxOf(coverFrame(page));
      const middle = await middleOf(coverStage(page));

      const finger = await devToolsFinger(page, middle, { steps: 8 });
      await finger.to(width / 10, width / 10);
      const moved = await placedPicture(page);
      await finger.to(width * 2, width * 2);
      await finger.release();

      expect(moved.x - start.x).toBeCloseTo(0.1, 1);
      expect(moved.y - start.y).toBeCloseTo(0.1, 1);
      await expectFrameFilled(page);
      expect((await placedPicture(page)).x).toBeCloseTo(0, 2);
    });

    test("grows the picture between two fingers, and never past the frame", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await placePage(page, 3);
      const middle = await middleOf(coverStage(page));

      const fingers = await twoFingersOn(page, middle, 40);
      await fingers.spreadTo(80);
      await expect
        .poll(async () => (await placedPicture(page)).width)
        .toBeCloseTo(2, 1);
      await fingers.spreadTo(10);
      await fingers.release();

      await expectFrameFilled(page);
      expect((await placedPicture(page)).width).toBeCloseTo(1, 2);
      await expect(zoomSlider(page)).toHaveAttribute("aria-valuetext", "100%");
    });

    test("brings a tapped spot to the middle", async ({ context }) => {
      const { page } = await openCoverPhone(context);
      await placePage(page, 3);
      await page.getByRole("button", { name: "Zoom in" }).tap();
      await page.getByRole("button", { name: "Zoom in" }).tap();
      const start = await placedPicture(page);
      const { x, y, width, height } = await boxOf(coverFrame(page));

      await page.touchscreen.tap(x + width * 0.6, y + height / 2);

      await expect
        .poll(async () => (await placedPicture(page)).x - start.x)
        .toBeCloseTo(-0.1, 1);
    });

    test("is placed without dragging, by buttons and by keys", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const placer = await placePage(page, 3);
      for (const name of MOVES) {
        await expect(placer.getByRole("button", { name })).toBeDisabled();
      }
      await page.getByRole("button", { name: "Zoom in" }).tap();
      const start = await placedPicture(page);

      const right = placer.getByRole("button", { name: "Move right" });
      await right.focus();
      await page.keyboard.press("Enter");
      const byButton = await placedPicture(page);
      await page.keyboard.press("ArrowLeft");
      const byKey = await placedPicture(page);
      await placer.getByRole("button", { name: "Set cover" }).tap();

      expect(byButton.x).toBeLessThan(start.x);
      expect(byKey.x).toBeCloseTo(start.x, 2);
      await expect.poll(() => covers.length).toBe(1);
    });

    for (const { screen, open } of SCREENS) {
      test(`names the buttons of ${screen} and gives each room for a finger`, async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context);

        await expectLargeTargets(await open(page));

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test("says what the frame is that the picture is placed behind", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);

      await expect(
        (await placePage(page, 1)).getByRole("group"),
      ).toHaveAccessibleName("The cover as it will look");
    });

    test("dims a book whose file is gone and leaves it unchosen", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      const books = await openCoverBooks(page);

      const gone = books.getByRole("button", { name: /^Volume 6/u });
      await gone.scrollIntoViewIfNeeded();
      await expect(gone).toBeDisabled();
      await gone.tap({ force: true });

      await expect(books).toBeVisible();
      await expect(coverPage(page, "Choose a page")).toHaveCount(0);
    });

    test("goes back to the books when a book's pages can't be reached", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context, () => ({
        coverPages: () => ({ kind: "outOfReach" }),
      }));
      const books = await openCoverBooks(page);

      await books.getByRole("button", { name: /^Volume 3/u }).tap();

      const away = books.getByRole("button", { name: /^Volume 3/u });
      await expect(away).toContainText("Not connected");
      await expect(away).toBeDisabled();
    });

    test("keeps everything as placed when the cover can't be changed", async ({
      context,
    }) => {
      let refusals = 1;
      const { page } = await openCoverPhone(context, (backend) => ({
        changeSeriesCover: (series, cover) => {
          if (refusals > 0) {
            refusals -= 1;
            throw new CommandFailure({ code: "internal", message: "refused" });
          }
          return backend.changeSeriesCover(series, cover);
        },
      }));
      const placer = await placePage(page, 3);
      await page.getByRole("button", { name: "Zoom in" }).tap();
      const before = await placedPicture(page);

      await placer.getByRole("button", { name: "Set cover" }).tap();
      const failed = placer.getByText("Couldn’t change the cover. Try again.");
      await expect(failed).toBeVisible();
      expect(await isUncovered(failed)).toBe(true);
      expect(await placedPicture(page)).toEqual(before);
      await placer.getByRole("button", { name: "Set cover" }).tap();

      await expect(
        page.getByText("Cover changed", { exact: true }),
      ).toBeVisible();
    });

    test("offers another picture when the one picked can't be opened", async ({
      context,
    }) => {
      let isBroken = true;
      const { page } = await openCoverPhone(context, (backend) => ({
        pickCoverPicture: async () => {
          if (isBroken) {
            isBroken = false;
            return { kind: "cannotBeOpened" };
          }
          return backend.pickCoverPicture();
        },
      }));
      const sheet = await openCoverSheet(page);

      await sheet.getByRole("button", { name: "Choose a picture" }).tap();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByText("This picture couldn’t be opened"),
      ).toBeVisible();
      await page.getByRole("button", { name: "Choose another" }).tap();

      await placing(page);
    });

    test.describe("in Edit details", () => {
      async function placePickedCover(page: Page): Promise<Locator> {
        const field = page.getByRole("group", { name: "Cover" });
        await field.getByRole("button", { name: "Change cover" }).tap();
        await coverPage(page, "Change cover")
          .getByRole("button", { name: "Choose a picture" })
          .tap();
        const placer = await placing(page);
        await placer.getByRole("button", { name: "Set cover" }).tap();
        await expect(coverPage(page, "Place the cover")).toHaveCount(0);
        return field;
      }

      test("keeps a placed cover with the other edits, and asks before leaving them", async ({
        context,
      }) => {
        const { page, covers } = await openCoverPhone(context);
        await page.goto(`/series/${COVER_SERIES}/edit`);

        const field = await placePickedCover(page);

        await expect(field.getByText("Edited")).toBeVisible();
        await expect(page.getByText("Cover changed")).toHaveCount(0);
        expect(covers).toEqual([]);
        await page.getByRole("button", { name: "Close" }).tap();
        await expect(page.getByRole("alertdialog")).toBeVisible();
      });

      test("keeps the title typed in above the keyboard on a small phone", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context);
        await page.setViewportSize(NARROW_PHONE);
        await page.goto(`/series/${COVER_SERIES}/edit`);
        await titleField(page).tap();

        await showKeyboard(page);

        await expect(titleField(page)).toBeInViewport({ ratio: 1 });
      });

      test("saves the cover with the other edits", async ({ context }) => {
        const { page } = await openCoverPhone(context);
        await page.goto(`/series/${COVER_SERIES}/edit`);
        await titleField(page).fill("The Harbour Gate");
        await placePickedCover(page);

        await page.getByRole("button", { name: "Save" }).tap();

        await expect(page).not.toHaveURL(/edit/u);
        await page.goto(`/series/${COVER_SERIES}/edit`);
        await expect(titleField(page)).toHaveValue("The Harbour Gate");
        await expect(
          page.getByRole("group", { name: "Cover" }).getByText("Edited"),
        ).toBeVisible();
      });

      for (const { way, held, turned } of TURNS) {
        test(`keeps the Cover field and what was typed as a phone is turned ${way}`, async ({
          context,
        }) => {
          const { page } = await openCoverPhone(context);
          await page.setViewportSize(held);
          await page.goto(`/series/${COVER_SERIES}/edit`);
          const field = page.getByRole("group", { name: "Cover" });
          await expect(field).toBeVisible();
          await titleField(page).fill("The Harbour Gate");

          for (const viewport of [turned, held]) {
            await page.setViewportSize(viewport);

            await expect
              .poll(() => page.evaluate(() => innerWidth))
              .toBe(viewport.width);
            await expect(field).toBeVisible();
            await expect(titleField(page)).toHaveValue("The Harbour Gate");
          }
        });
      }

      test("offers another picture once the one placed is gone, and keeps every other edit", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context, () => ({
          editSeriesDetailsUndoable: () => {
            throw new CommandFailure({
              code: "pickedPictureGone",
              message: "gone",
            });
          },
        }));
        await page.goto(`/series/${COVER_SERIES}/edit`);
        await titleField(page).fill("The Harbour Gate");
        const field = await placePickedCover(page);

        await page.getByRole("button", { name: "Save" }).tap();

        await expect(
          page.getByText("This picture couldn’t be opened"),
        ).toBeVisible();
        await expect(field.getByText("Edited")).toHaveCount(0);
        await expect(titleField(page)).toHaveValue("The Harbour Gate");
        await page.getByRole("button", { name: "Choose another" }).tap();
        await placing(page);
      });

      test("goes back to the cover before a page no cover can be made of, and keeps every other edit", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context, () => ({
          editSeriesDetailsUndoable: () => {
            throw new CommandFailure({
              code: "coverPageUnsupported",
              message: "no cover can be drawn from that kind of page",
            });
          },
        }));
        await page.goto(`/series/${COVER_SERIES}/edit`);
        await titleField(page).fill("The Harbour Gate");
        const field = await placePickedCover(page);

        await page.getByRole("button", { name: "Save" }).tap();

        await expect(
          page.getByText("This page can’t be used as a cover."),
        ).toBeVisible();
        await expect(field.getByText("Edited")).toHaveCount(0);
        await expect(titleField(page)).toHaveValue("The Harbour Gate");
      });

      test("keeps the cover placed and every other edit while the page's book isn't connected", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context, () => ({
          editSeriesDetailsUndoable: () => {
            throw new CommandFailure(BOOK_AWAY);
          },
        }));
        await page.goto(`/series/${COVER_SERIES}/edit`);
        await titleField(page).fill("The Harbour Gate");
        const field = await placePickedCover(page);

        await page.getByRole("button", { name: "Save" }).tap();

        await expect(page.getByText("This book isn’t connected")).toBeVisible();
        await expect(field.getByText("Edited")).toBeVisible();
        await expect(titleField(page)).toHaveValue("The Harbour Gate");
      });
    });

    test("closes as the app is locked", async ({ context }) => {
      const { page } = await openCoverPhone(context);
      await placePage(page, 3);

      await page.evaluate(() => {
        dispatchEvent(new Event("omnileaf-panel-export-revoked"));
      });

      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("lists the pages again when the one placed is gone", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context, () => ({
        changeSeriesCover: () => {
          throw new CommandFailure({ code: "coverPageGone", message: "gone" });
        },
      }));
      const placer = await placePage(page, 3);

      await placer.getByRole("button", { name: "Set cover" }).tap();

      await expect(
        coverPage(page, "Choose a page").getByRole("button", {
          name: "Page 1",
          exact: true,
        }),
      ).toBeVisible();
      const notice = page.getByText("Couldn’t change the cover. Try again.");
      await expect(notice).toBeVisible();
      await expect.poll(() => isUncovered(notice)).toBe(true);
    });

    test("goes back to the pages from one no cover can be made of", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context, () => ({
        changeSeriesCover: () => {
          throw new CommandFailure({
            code: "coverPageUnsupported",
            message: "no cover can be drawn from that kind of page",
          });
        },
      }));
      const placer = await placePage(page, 3);

      await placer.getByRole("button", { name: "Set cover" }).tap();

      const pages = coverPage(page, "Choose a page");
      await expect(
        pages.getByRole("button", { name: "Page 1", exact: true }),
      ).toBeVisible();
      const notice = page.getByText("This page can’t be used as a cover.");
      await expect(notice).toBeVisible();
      await expect.poll(() => isUncovered(notice)).toBe(true);
    });

    test("says to scan the library when a book changed since it was last scanned", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context, () => ({
        coverPages: () => {
          throw new CommandFailure({
            code: "coverPageGone",
            message: "the book's file changed since the last scan",
          });
        },
      }));
      const books = await openCoverBooks(page);

      await books.getByRole("button", { name: /^Volume 1\b/u }).tap();

      const notice = page.getByText(
        "This book has changed. Rescan your library, then choose again.",
      );
      await expect(notice).toBeVisible();
      await expect.poll(() => isUncovered(notice)).toBe(true);
      await expect(coverPage(page, "Choose a book")).toBeVisible();
    });

    test("keeps the page placed while its book isn't connected, and sets it once it is", async ({
      context,
    }) => {
      const drive = { isAway: true };
      const { page } = await openCoverPhone(context, (backend) => ({
        changeSeriesCover: (series, cover) => {
          if (drive.isAway) {
            throw new CommandFailure(BOOK_AWAY);
          }
          return backend.changeSeriesCover(series, cover);
        },
      }));
      const placer = await placePage(page, 3);
      const setCover = placer.getByRole("button", { name: "Set cover" });

      await setCover.tap();
      await expect(placer.getByRole("status")).toHaveText(
        "This book isn’t connected",
      );
      drive.isAway = false;
      await setCover.tap();

      await expect(
        page.getByText("Cover changed", { exact: true }),
      ).toBeVisible();
    });

    test("closes once its series is no longer shown", async ({ context }) => {
      const shown = { isGone: false };
      const { page } = await openCoverPhone(context, (backend) => ({
        seriesOverview: (series) => {
          if (shown.isGone) {
            throw new CommandFailure({
              code: "seriesNotFound",
              message: "that series isn't in the library",
            });
          }
          return backend.seriesOverview(series);
        },
      }));
      await openCoverPages(page);

      shown.isGone = true;
      await emitFakeEvent(page, "library-changed");

      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("offers no way in while Screenshot mode is on", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await page.addInitScript((stored) => {
        window.localStorage.setItem("omnileaf.screenshotMode", stored);
      }, SCREENSHOT_MODE_ON);
      await page.goto(`/series/${COVER_SERIES}`);

      const menu = await openSeriesMenu(page);

      await expect(menu.getByRole("menuitem").first()).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Change cover…" }),
      ).toHaveCount(0);
    });

    test.describe("from the reader", () => {
      async function openReaderMore(page: Page): Promise<Locator> {
        await page.goto(`/read/${READ_BOOK}`);
        await waitForTheBook(page);
        await tapForTheControls(page);
        await pressControl(
          page.getByRole("button", { name: READER_MORE }),
          "tap",
        );
        return page.getByRole("menu");
      }

      test("places the page on screen and stays on it once the cover is set", async ({
        context,
      }) => {
        const { page, covers } = await openCoverPhone(context);
        const menu = await openReaderMore(page);

        await menu.getByRole("menuitem", { name: "Use as cover" }).tap();
        const placer = await placing(page);
        await placer.getByRole("button", { name: "Set cover" }).tap();

        await expect(
          page.getByText("Cover changed", { exact: true }),
        ).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`/read/${READ_BOOK}`, "u"));
        expect(covers).toMatchObject([{ kind: "page" }]);
      });

      test("goes back to the page with nothing set", async ({ context }) => {
        const { page, covers } = await openCoverPhone(context);
        const menu = await openReaderMore(page);
        await menu.getByRole("menuitem", { name: "Use as cover" }).tap();
        await placing(page);

        await pressBack(page);

        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page).toHaveURL(new RegExp(`/read/${READ_BOOK}`, "u"));
        expect(covers).toEqual([]);
      });

      test("offers nothing while Screenshot mode is on", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context);
        await page.addInitScript((stored) => {
          window.localStorage.setItem("omnileaf.screenshotMode", stored);
        }, SCREENSHOT_MODE_ON);

        const menu = await openReaderMore(page);

        await expect(menu.getByRole("menuitem").first()).toBeVisible();
        await expect(
          menu.getByRole("menuitem", { name: "Use as cover" }),
        ).toHaveCount(0);
      });
    });

    test.describe("on a narrow phone at the largest text", () => {
      test.use({ viewport: NARROW_PHONE });

      for (const { screen, open } of SCREENS) {
        test(`keeps the words and buttons of ${screen} within the phone`, async ({
          context,
        }) => {
          const { page } = await openCoverPhone(context);
          await setTextScale(page, LARGEST_TEXT_SCALE);

          await open(page);

          expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
        });
      }

      test("keeps the frame a cover's shape and Set cover in reach", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context);
        await setTextScale(page, LARGEST_TEXT_SCALE);

        const placer = await placePage(page, 1);

        await expectCoverShape(page);
        const set = placer.getByRole("button", { name: "Set cover" });
        await set.scrollIntoViewIfNeeded();
        await expect(set).toBeInViewport({ ratio: 1 });
      });
    });

    test.describe("on its side", () => {
      test.use({ viewport: PHONE_ON_ITS_SIDE });

      test("places the picture beside what can be tapped", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context);
        const placer = await placePage(page, 1);

        await expectCoverShape(page);
        const stage = await boxOf(coverStage(page));
        const set = placer.getByRole("button", { name: "Set cover" });
        await expect(set).toBeInViewport({ ratio: 1 });
        await expect(coverStage(page)).toBeInViewport({ ratio: 1 });
        expect((await boxOf(set)).x).toBeGreaterThanOrEqual(
          stage.x + stage.width,
        );
      });

      for (const { screen, open } of FULL_SCREENS) {
        test(`keeps the buttons and title of ${screen} clear of the camera on either side`, async ({
          context,
        }) => {
          const { page } = await openCoverPhone(context);
          await open(page);

          for (const sides of CAMERA_SIDES) {
            await expectClearOfTheCamera(page, sides);
          }
        });
      }

      test("draws the dimmed picture out to the edge behind the camera", async ({
        context,
      }) => {
        const { page } = await openCoverPhone(context);
        await placePage(page, 1);
        const wide = await boxOf(coverStage(page));

        await keepClearOf(page, { left: CAMERA, right: 0 });
        await expect
          .poll(() => sidesKept(page))
          .toEqual({
            left: CAMERA,
            right: 0,
          });

        expect(await boxOf(coverStage(page))).toMatchObject({
          x: 0,
          width: wide.width,
        });
        expect((await boxOf(coverFrame(page))).x).toBeGreaterThan(CAMERA);
      });
    });
  },
);
