import type { Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  targetOf,
  test as base,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const TYPED_TITLE = "A different title";

const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: "", edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;

const NARROW_SCREEN = { width: 320, height: 844 };
const DIALOG_MARGIN = 24;

const test = base.extend({
  backend: async ({ backend }, use) => {
    const shelf = new FakeShelf([{ state: "notStarted" }]).backend();
    await use({
      ...backend,
      seriesOverview: shelf.seriesOverview,
      seriesBooks: shelf.seriesBooks,
      keepsDetailEdits: () => true,
      seriesDetails: () => DETAILS,
    });
  },
});

test.describe(
  "a confirmation dialog on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material dialog");
    });

    async function openDiscard(page: Page, words = english) {
      await page.goto(`/series/${SERIES_ID}`);
      await page
        .getByRole("button", {
          name: words.series_book_more.replace("{title}", SERIES_TITLE),
          exact: true,
        })
        .click();
      await page
        .getByRole("menuitem", {
          name: words.edit_details_menu,
        })
        .click();
      await page
        .getByRole("textbox", { name: words.edit_details_title })
        .fill(TYPED_TITLE);
      await page
        .getByRole("button", { name: words.edit_details_close })
        .click();
      const dialog = page.getByRole("alertdialog", {
        name: words.edit_details_discard_title,
      });
      await expect(dialog).toBeVisible();
      return dialog;
    }

    test("draws the dialog on the dialog surface with 28px corners and 24px of padding", async ({
      page,
    }) => {
      const dialog = await openDiscard(page);

      await expect(dialog).toHaveCSS("border-top-left-radius", "28px");
      await expect(dialog).toHaveCSS("padding-left", "24px");
      await expect(dialog).toHaveCSS("padding-top", "24px");
      await expect(dialog).toHaveCSS(
        "background-color",
        await tokenColour(page, "--dialog-surface"),
      );
    });

    test("sets the title at 24px on a 32px line, starting at the left,", async ({
      page,
    }) => {
      const dialog = await openDiscard(page);
      const title = dialog.getByRole("heading", {
        name: "Discard your changes?",
      });

      await expect(title).toHaveCSS("font-size", "24px");
      await expect(title).toHaveCSS("line-height", "32px");
      await expect(title).toHaveCSS("font-weight", "400");
      expect((await boxOf(title)).x - (await boxOf(dialog)).x).toBeCloseTo(
        24,
        0,
      );
    });

    test("ends the dialog with Keep editing and Discard as text buttons, with their boxes 24px from the end", async ({
      page,
    }) => {
      const dialog = await openDiscard(page);
      const keep = dialog.getByRole("button", { name: "Keep editing" });
      const discard = dialog.getByRole("button", { name: "Discard" });
      const accent = await tokenColour(page, "--native-color-on-button-plain");

      await expect(keep).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(discard).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(keep).toHaveCSS("color", accent);
      await expect(discard).toHaveCSS("color", accent);
      const dialogBox = await boxOf(dialog);
      const discardBox = await boxOf(discard);
      expect(
        dialogBox.x + dialogBox.width - (discardBox.x + discardBox.width),
      ).toBeCloseTo(24, 0);
      expect((await boxOf(keep)).x).toBeLessThan(discardBox.x);
    });

    test("sets the dialog 24px in from both edges of the screen when its text is long", async ({
      page,
    }) => {
      const dialog = await openDiscard(page);
      await settle(dialog);
      const box = await boxOf(dialog);

      expect(box.x).toBeCloseTo(24, 0);
      expect(viewportOf(page).width - (box.x + box.width)).toBeCloseTo(24, 0);
    });

    test("keeps 24px margins on a 320px phone", async ({ page }) => {
      await page.setViewportSize(NARROW_SCREEN);
      const dialog = await openDiscard(page);
      await settle(dialog);

      const box = await boxOf(dialog);
      expect(box.x).toBe(DIALOG_MARGIN);
      expect(NARROW_SCREEN.width - box.x - box.width).toBe(DIALOG_MARGIN);
    });

    test("wraps localized actions within the dialog at 200% text", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_SCREEN);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.language", "en-XA");
      });
      const dialog = await openDiscard(page, pseudo);
      await settle(dialog);
      const keep = dialog.getByRole("button", {
        name: pseudo.edit_details_keep_editing,
      });
      const discard = dialog.getByRole("button", {
        name: pseudo.edit_details_discard,
        exact: true,
      });

      const panel = await boxOf(dialog);
      const first = await boxOf(keep);
      const second = await boxOf(discard);
      expect(first.y).toBeGreaterThanOrEqual(second.y + second.height);
      for (const button of [first, second]) {
        expect(button.x).toBeGreaterThanOrEqual(panel.x + DIALOG_MARGIN);
        expect(button.x + button.width).toBeLessThanOrEqual(
          panel.x + panel.width - DIALOG_MARGIN,
        );
      }
      for (const action of [keep, discard]) {
        await action.scrollIntoViewIfNeeded();
        await expect(action).toBeInViewport({ ratio: 1 });
      }
    });

    test("sets the note at 14px on a 20px line in muted", async ({ page }) => {
      const dialog = await openDiscard(page);
      const note = dialog.getByText(
        "The details stay as they were before you opened Edit details.",
      );

      await expect(note).toHaveCSS("font-size", "14px");
      await expect(note).toHaveCSS("line-height", "20px");
      await expect(note).toHaveCSS("font-weight", "400");
      await expect(note).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
    });

    test("sets Keep editing and Discard at 14px/500 on a 40px button with a 48px touch area", async ({
      page,
    }) => {
      const dialog = await openDiscard(page);

      for (const name of ["Keep editing", "Discard"]) {
        const button = dialog.getByRole("button", { name });

        await expect(button).toHaveCSS("font-size", "14px");
        await expect(button).toHaveCSS("line-height", "20px");
        await expect(button).toHaveCSS("font-weight", "500");
        await expect(button).toHaveCSS("padding-left", "12px");
        await expect(button).toHaveCSS("height", "40px");
        expect((await targetOf(button)).height).toBe(48);
      }
    });

    test("sets the series card's title at 16px/400 and what changed at 14px/400 on a 20px line", async ({
      page,
    }) => {
      const dialog = await openDiscard(page);
      const series = dialog.getByText(TYPED_TITLE, { exact: true });
      const changed = dialog.getByText("Title changed", { exact: true });

      await expect(series).toHaveCSS("font-size", "16px");
      await expect(series).toHaveCSS("font-weight", "400");
      await expect(changed).toHaveCSS("font-size", "14px");
      await expect(changed).toHaveCSS("line-height", "20px");
      await expect(changed).toHaveCSS("font-weight", "400");
    });

    test("draws the series card on the raised surface with a 40px cover, 16px above the note and the actions 24px under it", async ({
      page,
    }) => {
      const dialog = await openDiscard(page);
      await settle(dialog);
      const series = dialog.getByText(TYPED_TITLE, { exact: true });
      const card = series.locator("xpath=../..");
      const cover = card.locator("xpath=./span[1]");
      const note = dialog.getByText(
        "The details stay as they were before you opened Edit details.",
      );
      const cardBox = await boxOf(card);
      const noteBox = await boxOf(note);

      await expect(card).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-card"),
      );
      await expect(cover).toHaveCSS("width", "40px");
      expect(noteBox.y - (cardBox.y + cardBox.height)).toBeCloseTo(16, 0);
      expect(
        (await boxOf(dialog.getByRole("button", { name: "Discard" }))).y -
          (noteBox.y + noteBox.height),
      ).toBeCloseTo(24, 0);
    });
  },
);
