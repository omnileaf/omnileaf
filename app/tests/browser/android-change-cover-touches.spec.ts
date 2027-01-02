import type { CDPSession, Locator, Page } from "@playwright/test";

import { sampleBookId } from "../../src/lib/sample-library/sample-library.ts";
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
} from "./change-cover.ts";
import { CommandFailure } from "./fake-backend.ts";
import { boxOf, expect, framesPassed, test } from "./fixtures.ts";
import {
  pressControl,
  READER_MORE,
  tapForTheControls,
  waitForTheBook,
} from "./reader-book.ts";
import { pressBack } from "./shell-backs.ts";
import { devToolsFinger, type Point } from "./touch-finger.ts";

const PHONE = { width: 412, height: 892 };
const TABLETS = [
  { name: "a tablet on its side", viewport: { width: 1280, height: 800 } },
  { name: "an upright tablet", viewport: { width: 800, height: 1280 } },
] as const;
const READ_BOOK = sampleBookId(4, 3);
/** Slow enough for a screen that closes to be tapped again on its way out. */
const SLOWED = 0.02;
const QUICK_TAP_MS = 120;
const APP_LOCKED = "omnileaf-panel-export-revoked";

async function middleOf(target: Locator): Promise<Point> {
  const { x, y, width, height } = await boxOf(target);
  return { x: x + width / 2, y: y + height / 2 };
}

/** Slows every animation down for as long as its session is open. */
async function slowDown(page: Page): Promise<CDPSession> {
  const session = await page.context().newCDPSession(page);
  await session.send("Animation.enable");
  await session.send("Animation.setPlaybackRate", { playbackRate: SLOWED });
  return session;
}

/** Taps with a real touch stamped with when the finger moved, however late the page handles it. */
async function tapAt(
  session: CDPSession,
  at: Point,
  fingerAtMs: number,
): Promise<void> {
  const timestamp = fingerAtMs / 1_000;
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at],
    timestamp,
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
    timestamp,
  });
}

async function zoomIn(page: Page): Promise<void> {
  const larger = page.getByRole("button", { name: "Zoom in" });
  await larger.tap();
  await larger.tap();
}

test.describe(
  "touches while changing a series' cover on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ viewport: PHONE });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "only the Android phone offers it");
    });

    test("sets the cover once when Set cover is tapped again as the screen goes", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const placer = await placePage(page, 3);
      const setCover = await middleOf(
        placer.getByRole("button", { name: "Set cover" }),
      );
      const session = await slowDown(page);

      const firstTapMs = Date.now();
      await tapAt(session, setCover, firstTapMs);
      await expect.poll(() => covers.length).toBe(1);
      await expect(placer).toHaveAttribute("data-state", "closed");
      await tapAt(session, setCover, firstTapMs + QUICK_TAP_MS);
      await framesPassed(page);

      await expect(placer).toBeAttached();
      await expect(page.getByText("Cover changed", { exact: true })).toHaveText(
        "Cover changed",
      );
      expect(covers).toHaveLength(1);
      await expect(page).toHaveURL(new RegExp(`/series/${COVER_SERIES}$`, "u"));
    });

    test("has nothing to touch on the cover screen as it goes", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const placer = await placePage(page, 3);
      const setCover = placer.getByRole("button", { name: "Set cover" });
      const at = await middleOf(setCover);
      const isOnCoverScreen = () =>
        page.evaluate(
          ({ x, y }) =>
            document.elementFromPoint(x, y)?.closest("[data-cover-step]") !=
            null,
          at,
        );
      const whileOpen = await isOnCoverScreen();
      await slowDown(page);

      await setCover.tap();
      await expect.poll(() => covers.length).toBe(1);
      await expect(placer).toHaveAttribute("data-state", "closed");

      await expect(placer).toBeAttached();
      expect([whileOpen, await isOnCoverScreen()]).toEqual([true, false]);
    });

    test("closes the sheet with Back while an earlier cover is unanswered", async ({
      context,
    }) => {
      const asked = Promise.withResolvers<undefined>();
      const answer = Promise.withResolvers<undefined>();
      const { page } = await openCoverPhone(context, (backend) => ({
        changeSeriesCover: async (series, choice) => {
          asked.resolve(undefined);
          await answer.promise;
          return backend.changeSeriesCover(series, choice);
        },
      }));
      const placer = await placePage(page, 3);
      await placer.getByRole("button", { name: "Set cover" }).tap();
      await asked.promise;
      await page.evaluate((locked) => {
        dispatchEvent(new Event(locked));
      }, APP_LOCKED);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const menu = await openSeriesMenu(page);
      await menu.getByRole("menuitem", { name: "Change cover…" }).tap();
      const sheet = coverPage(page, "Change cover");
      await expect(sheet).toBeVisible();

      await pressBack(page);

      await expect(sheet).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/series/${COVER_SERIES}$`, "u"));
      answer.resolve(undefined);
      await expect(page.getByText("Cover changed", { exact: true })).toHaveText(
        "Cover changed",
      );
    });

    test("shows the picture that is set when another is picked as the last one goes", async ({
      context,
    }) => {
      const { page, covers } = await openCoverPhone(context);
      const sheet = await openCoverSheet(page);
      const pick = sheet.getByRole("button", { name: "Choose a picture" });
      await pick.tap();
      await placing(page);
      const session = await slowDown(page);
      await pressBack(page);
      await expect(page.locator("[data-cover-stage]")).toBeAttached();

      await pick.dispatchEvent("click");
      const setCover = page
        .locator('[data-state="open"]')
        .getByRole("button", { name: "Set cover" });
      await expect(setCover).toBeEnabled();
      const shown = await coverFrame(page)
        .last()
        .locator("img")
        .getAttribute("src");
      await session.send("Animation.setPlaybackRate", { playbackRate: 1 });
      await setCover.tap();

      await expect.poll(() => covers.length).toBe(1);
      const [set] = covers;
      const picture = set?.kind === "picture" ? set.picture : "no picture";
      expect(shown).toContain(picture);
    });

    test("only opens a book's pages when the book is tapped twice quickly", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      const books = await openCoverBooks(page);
      const book = await middleOf(
        books.getByRole("button", { name: /^Volume 3/u }),
      );
      const session = await page.context().newCDPSession(page);

      const firstTapMs = Date.now();
      await tapAt(session, book, firstTapMs);
      const pages = coverPage(page, "Choose a page");
      await expect(
        pages.getByRole("button", { name: "Page 1", exact: true }),
      ).toBeEnabled();
      await tapAt(session, book, firstTapMs + QUICK_TAP_MS);
      await framesPassed(page);

      await expect(pages).toBeVisible();
      await expect(coverPage(page, "Place the cover")).toHaveCount(0);
    });

    test("goes back two screens when Back is tapped twice quickly", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      const pages = await openCoverPages(page);
      await pages.getByRole("button", { name: "Page 3", exact: true }).tap();
      const placer = await placing(page);
      const back = await middleOf(placer.getByRole("button", { name: "Back" }));
      const session = await page.context().newCDPSession(page);

      const firstTapMs = Date.now();
      await tapAt(session, back, firstTapMs);
      await expect(coverPage(page, "Choose a page")).toBeVisible();
      await tapAt(session, back, firstTapMs + QUICK_TAP_MS);

      await expect(coverPage(page, "Choose a book")).toBeVisible();
    });

    test("puts the picture back where it was when the system takes the touch over", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      await placePage(page, 3);
      await zoomIn(page);
      const before = await placedPicture(page);
      const middle = await middleOf(coverStage(page));
      const at = { x: middle.x + 60, y: middle.y + 60 };
      const session = await page.context().newCDPSession(page);
      const touch = (type: "touchStart" | "touchMove", touched: Point) =>
        session.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: [touched],
        });

      await touch("touchStart", at);
      await session.send("Input.dispatchTouchEvent", {
        type: "touchCancel",
        touchPoints: [],
      });
      await framesPassed(page);
      const afterAStillTouch = await placedPicture(page);
      await touch("touchStart", at);
      await touch("touchMove", { x: at.x + 40, y: at.y + 40 });
      await expect
        .poll(async () => (await placedPicture(page)).x)
        .toBeGreaterThan(before.x + 0.05);
      await session.send("Input.dispatchTouchEvent", {
        type: "touchCancel",
        touchPoints: [],
      });

      expect(afterAStillTouch).toEqual(before);
      await expect.poll(() => placedPicture(page)).toEqual(before);
    });

    test("holds the picture still while the cover is being set, and lets the finger go", async ({
      context,
    }) => {
      const asked = Promise.withResolvers<undefined>();
      const answer = Promise.withResolvers<undefined>();
      const { page } = await openCoverPhone(context, () => ({
        changeSeriesCover: async () => {
          asked.resolve(undefined);
          await answer.promise;
          throw new CommandFailure({ code: "internal", message: "no room" });
        },
      }));
      const placer = await placePage(page, 3);
      await zoomIn(page);
      const before = await placedPicture(page);
      const middle = await middleOf(coverStage(page));

      const finger = await devToolsFinger(page, middle, { steps: 4 });
      await placer
        .getByRole("button", { name: "Set cover" })
        .dispatchEvent("click");
      await asked.promise;
      await expect(
        placer.getByRole("button", { name: "Cancel" }),
      ).toBeDisabled();
      await finger.to(60, 60);
      await finger.release();
      await framesPassed(page);
      const whileSetting = await placedPicture(page);
      answer.resolve(undefined);
      await expect(placer.getByRole("status")).toHaveText(
        "Couldn’t change the cover. Try again.",
      );
      const next = await devToolsFinger(page, middle, { steps: 8 });
      await next.to(40, 40);

      expect(whileSetting).toEqual(before);
      await expect
        .poll(async () => (await placedPicture(page)).x)
        .toBeGreaterThan(before.x + 0.05);
      await next.release();
    });

    test("moves the frame over the picture the way each button says", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context);
      const placer = await placePage(page, 3);
      await zoomIn(page);
      const start = await placedPicture(page);
      const step = 0.1;

      for (const { name, x, y } of [
        { name: "Move down", x: 0, y: -1.5 * step },
        { name: "Move right", x: -step, y: -1.5 * step },
        { name: "Move up", x: -step, y: 0 },
        { name: "Move left", x: 0, y: 0 },
      ]) {
        await placer.getByRole("button", { name }).focus();
        await page.keyboard.press("Enter");

        await expect
          .poll(async () => {
            const now = await placedPicture(page);
            return [now.x - start.x, now.y - start.y].map(
              (moved) => Math.round(moved * 100) / 100 + 0,
            );
          }, name)
          .toEqual([x, Math.round(y * 100) / 100]);
      }
    });

    test("says that a cover wasn't set when the app was locked meanwhile", async ({
      context,
    }) => {
      const answer = Promise.withResolvers<undefined>();
      const { page } = await openCoverPhone(context, () => ({
        changeSeriesCover: async () => {
          await answer.promise;
          throw new CommandFailure({ code: "internal", message: "no room" });
        },
      }));
      const placer = await placePage(page, 3);
      await placer.getByRole("button", { name: "Set cover" }).tap();
      await expect(
        placer.getByRole("button", { name: "Cancel" }),
      ).toBeDisabled();

      await page.evaluate((locked) => {
        dispatchEvent(new Event(locked));
      }, APP_LOCKED);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      answer.resolve(undefined);

      await expect(
        page.getByText("Couldn’t change the cover. Try again."),
      ).toBeVisible();
    });

    test("takes the offer of another picture away with the series' page", async ({
      context,
    }) => {
      const { page } = await openCoverPhone(context, () => ({
        pickCoverPicture: () => ({ kind: "cannotBeOpened" }),
      }));
      await page.goto("/");
      await page
        .locator(`a[href$="/series/${COVER_SERIES}"]`)
        .first()
        .evaluate((link: HTMLAnchorElement) => {
          link.click();
        });
      const menu = await openSeriesMenu(page);
      await menu.getByRole("menuitem", { name: "Change cover…" }).tap();
      await coverPage(page, "Change cover")
        .getByRole("button", { name: "Choose a picture" })
        .tap();
      const another = page.getByRole("button", { name: "Choose another" });
      await expect(another).toBeVisible();

      await pressBack(page);

      await expect(page).toHaveURL(/\/$/u);
      await expect(another).toHaveCount(0);
    });

    test("goes back to the original cover after one was saved while typing went on", async ({
      context,
    }) => {
      const answer = Promise.withResolvers<undefined>();
      const sent: unknown[] = [];
      const { page } = await openCoverPhone(context, (backend) => ({
        editSeriesDetailsUndoable: async (series, submission) => {
          sent.push(submission.cover);
          if (sent.length === 1) {
            await answer.promise;
          }
          return backend.editSeriesDetailsUndoable(series, submission);
        },
      }));
      await page.goto(`/series/${COVER_SERIES}/edit`);
      const field = page.getByRole("group", { name: "Cover" });
      await field.getByRole("button", { name: "Change cover" }).tap();
      await coverPage(page, "Change cover")
        .getByRole("button", { name: "Choose a picture" })
        .tap();
      const placer = await placing(page);
      await placer.getByRole("button", { name: "Set cover" }).tap();
      await expect(placer).toHaveCount(0);
      const save = page.getByRole("button", { name: "Save" });
      await save.tap();
      await expect.poll(() => sent.length).toBe(1);
      await page
        .getByRole("textbox", { name: "Title" })
        .fill("The Harbour Gate");
      answer.resolve(undefined);
      await expect(page.getByText("Details saved")).toBeVisible();

      await field.getByRole("button", { name: "Use the original cover" }).tap();
      await expect(field.getByText("Edited")).toHaveCount(0);
      await save.tap();

      await expect(page).not.toHaveURL(/edit/u);
      expect(sent).toMatchObject([{ kind: "picture" }, { kind: "original" }]);
    });
  },
);

test.describe(
  "changing a series' cover on an Android tablet",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "these tests are about Android");
    });

    for (const { name, viewport } of TABLETS) {
      test(`is offered nowhere on ${name}`, async ({ context }) => {
        const { page } = await openCoverPhone(context);
        await page.setViewportSize(viewport);

        await page.goto(`/series/${COVER_SERIES}`);
        const menu = await openSeriesMenu(page);
        await expect(
          menu.getByRole("menuitem", { name: "Edit details" }),
        ).toBeVisible();
        await expect(
          menu.getByRole("menuitem", { name: "Change cover…" }),
        ).toHaveCount(0);

        await menu.getByRole("menuitem", { name: "Edit details" }).tap();
        await expect(
          page.getByRole("textbox", { name: "Title" }),
        ).toBeVisible();
        await expect(page.getByRole("group", { name: "Cover" })).toHaveCount(0);

        await page.goto(`/read/${READ_BOOK}`);
        await waitForTheBook(page);
        await tapForTheControls(page);
        await pressControl(
          page.getByRole("button", { name: READER_MORE }),
          "tap",
        );
        const more = page.getByRole("menu");
        await expect(more.getByRole("menuitem").first()).toBeVisible();
        await expect(
          more.getByRole("menuitem", { name: "Use as cover" }),
        ).toHaveCount(0);
      });
    }
  },
);
