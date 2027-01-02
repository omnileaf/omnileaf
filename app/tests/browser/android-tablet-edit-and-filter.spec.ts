import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import { ANDROID_WINDOWS } from "./android-dialogs.ts";
import { hideKeyboard, showKeyboard } from "./android-keyboard.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setAndroidFontSize,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import {
  SAMPLE_SERIES,
  freshSampleLibraryOn,
  sampleTitleOf,
  settleOnceAnswered,
} from "./screens.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const SCHEMES = ["light", "dark"] as const;
const SIDEWAYS = ANDROID_WINDOWS.sideways;
const UPRIGHT = ANDROID_WINDOWS.upright;
const TURNED = ANDROID_WINDOWS.turned;
const WIDE_PHONE = {
  held: "a long phone on its side",
  viewport: { width: 880, height: 360 },
} as const;
const EDGE = 24;
const PAGE_EDGE = 16;
const EDIT_DIALOG = 600;
const SIDE_SHEET = 360;
const ANDROID_SHADOW =
  /^(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px, )*rgba\(0, 0, 0, 0\.3\) 0px 1px 2px 0px, rgba\(0, 0, 0, 0\.15\) 0px 1px 3px 1px$/u;
const SIDE_SHEET_HEAD = 80;
const SECTION_HEADING = 44;
const OPEN_CORNER = "16px";
const DIALOG_CORNER = "28px";
const TEXT_BUTTON = 40;
const OUTLINED_FIELD = 56;
const CHIP = 32;
const LEAST_SEGMENT_PADDING = 8;
const TRANSPARENT = "rgba(0, 0, 0, 0)";
const SHADE = "rgba(0, 0, 0, 0.32)";

const LARGE_TEXTS = [
  { by: "the app's text size", isTheApps: true },
  { by: "Android's font size", isTheApps: false },
] as const;

async function shadeOver(page: Page): Promise<string> {
  return page
    .locator("[data-dialog-overlay]")
    .last()
    .evaluate((element) => getComputedStyle(element).backgroundColor);
}

function titleField(editor: Locator): Locator {
  return editor.getByRole("textbox", {
    name: english.edit_details_title,
    exact: true,
  });
}

function outlineOf(field: Locator): Locator {
  return field.locator("xpath=ancestor::*[@data-slot='outlined-field'][1]");
}

async function openEditDialog(page: Page): Promise<Locator> {
  await page.goto(`/series/${SAMPLE_SERIES}`);
  await page
    .getByRole("button", {
      name: english.series_book_more.replace("{title}", sampleTitleOf(4)),
      exact: true,
    })
    .first()
    .click();
  await page.getByRole("menuitem", { name: english.edit_details_menu }).click();
  const dialog = page.getByRole("dialog", {
    name: english.series_edit_details,
  });
  await expect(titleField(dialog)).toBeVisible();
  await settle(dialog);
  return dialog;
}

async function openEditPage(page: Page): Promise<Locator> {
  await page.goto(`/series/${SAMPLE_SERIES}/edit`);
  const editor = page.getByRole("main");
  await expect(titleField(editor)).toBeVisible();
  await settleOnceAnswered(page);
  return editor;
}

async function openFilter(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toContainText(
    sampleTitleOf(4),
  );
  await page.getByRole("button", { name: /^Sort and filter/u }).click();
  const panel = page.getByRole("dialog", {
    name: english.library_filter_and_sort,
  });
  await expect(panel).toBeVisible();
  await settle(panel);
  return panel;
}

function readStates(panel: Locator): Locator {
  return panel.getByRole("radiogroup", { name: english.library_read_state });
}

/** The segments' places, each label's room on both sides of it, and whether all of them would fit one row at the least padding. */
function segmentsOf(group: Locator) {
  return group.evaluate((element, least) => {
    const track = element.getBoundingClientRect();
    const segments = [...element.querySelectorAll("[role=radio]")].map(
      (segment) => {
        const box = segment.getBoundingClientRect();
        const label = segment.querySelector("span > span:not([aria-hidden])");
        const words = document.createRange();
        words.selectNodeContents(label ?? segment);
        const lines = [...words.getClientRects()];
        const reserved =
          segment.querySelector("[aria-hidden]")?.getBoundingClientRect()
            .width ?? 0;
        return {
          top: Math.round(box.top),
          width: Math.round(box.width),
          height: Math.round(box.height),
          lines: new Set(lines.map(({ top }) => Math.round(top))).size,
          isInside:
            box.left >= track.left - 1 &&
            box.right <= track.right + 1 &&
            lines.every(
              ({ left, right, top, bottom }) =>
                left >= box.left + least - 1 &&
                right <= box.right - least + 1 &&
                top >= box.top &&
                bottom <= box.bottom,
            ),
          reserved,
        };
      },
    );
    const gaps =
      (segments.length - 1) *
      Number.parseFloat(getComputedStyle(element).columnGap);
    const needed = segments.reduce(
      (sum, { reserved }) => sum + reserved + 2 * least,
      gaps,
    );
    return {
      height: track.height,
      fitsOneRow: needed <= track.width,
      segments: segments.map(({ top, width, height, lines, isInside }) => ({
        top,
        width,
        height,
        lines,
        isInside,
      })),
    };
  }, LEAST_SEGMENT_PADDING);
}

/** One row of 40px segments where the words fit it, or else rows of equal segments, with every label whole on a line of its own. */
async function expectTidySegments(group: Locator): Promise<void> {
  const { height, fitsOneRow, segments } = await segmentsOf(group);
  const rows = new Set(segments.map(({ top }) => top)).size;

  expect(segments.map(({ lines }) => lines)).toEqual(segments.map(() => 1));
  expect(segments.map(({ isInside }) => isInside)).toEqual(
    segments.map(() => true),
  );
  expect(new Set(segments.map((segment) => segment.height)).size).toBe(1);
  if (fitsOneRow) {
    expect(rows).toBe(1);
    expect(height).toBe(TEXT_BUTTON);
  } else {
    expect(segments.length % rows).toBe(0);
    expect(new Set(segments.map(({ width }) => width)).size).toBe(1);
  }
}

async function expectAndroidsDetailFields(editor: Locator): Promise<void> {
  const field = titleField(editor);
  const people = editor.getByRole("group", {
    name: english.edit_details_people,
  });
  const chip = people.locator("span").filter({ hasText: "Author A" }).first();
  const mark = editor.getByRole("switch", {
    name: english.edit_details_mark_adult,
  });

  await expect(outlineOf(field)).toBeVisible();
  expect((await boxOf(outlineOf(field))).height).toBe(OUTLINED_FIELD);
  await expect(
    outlineOf(
      editor.getByRole("textbox", { name: english.edit_details_summary }),
    ),
  ).toBeVisible();
  await expect(
    people.getByRole("button", { name: /^Remove Author A/u }).first(),
  ).toBeVisible();
  expect((await boxOf(chip)).height).toBe(CHIP);
  await expect(mark).toBeVisible();
}

const sample = freshSampleLibraryOn("android");

testOnlyInItsWebview("android");
test.use({ platform: "android", backend: sample.backend });
test.beforeEach(() => {
  sample.startAfresh();
});

for (const { held, viewport } of [SIDEWAYS, WIDE_PHONE]) {
  test.describe(`Edit details on ${held}`, { tag: "@native" }, () => {
    test.use({ viewport });

    test("asks in Android's dialog, with text buttons at its end", async ({
      page,
    }) => {
      const dialog = await openEditDialog(page);
      const title = dialog.getByRole("heading", {
        name: english.series_edit_details,
      });
      const surface = await boxOf(dialog);
      const cancel = dialog.getByRole("button", {
        name: english.library_cancel,
        exact: true,
      });
      const save = dialog.getByRole("button", {
        name: english.edit_details_save,
        exact: true,
      });

      await expect(title).toHaveCSS("font-size", "24px");
      await expect(title).toHaveCSS("line-height", "32px");
      await expect(title).toHaveCSS("font-weight", "400");
      await expect(dialog).toHaveCSS("border-top-left-radius", DIALOG_CORNER);
      await expect(dialog).toHaveCSS("border-top-width", "0px");
      await expect(dialog).toHaveCSS(
        "background-color",
        await tokenColour(page, "--dialog-surface"),
      );
      expect(await shadeOver(page)).toBe(SHADE);
      expect(surface.width).toBe(EDIT_DIALOG);
      expect((await boxOf(title)).x).toBeCloseTo(surface.x + EDGE, 0);
      for (const button of [cancel, save]) {
        await expect(button).toHaveCSS("background-color", TRANSPARENT);
        expect((await boxOf(button)).height).toBe(TEXT_BUTTON);
      }
      const last = await boxOf(save);
      expect((await boxOf(cancel)).x).toBeLessThan(last.x);
      expect(last.x + last.width).toBeCloseTo(
        surface.x + surface.width - EDGE,
        0,
      );
    });

    test("says what the phone's page says, and names the series to a screen reader", async ({
      page,
    }) => {
      const dialog = await openEditDialog(page);

      await expect(dialog.getByText(english.edit_details_intro)).toBeVisible();
      await expect(dialog).toHaveAccessibleDescription(
        `${sampleTitleOf(4)}. ${english.edit_details_intro}`,
      );
    });

    test("draws each detail as the phone's page does", async ({ page }) => {
      const dialog = await openEditDialog(page);
      const surface = await boxOf(dialog);

      await expectAndroidsDetailFields(dialog);

      const outline = await boxOf(outlineOf(titleField(dialog)));
      expect(outline.x).toBeCloseTo(surface.x + EDGE, 0);
      expect(outline.x + outline.width).toBeCloseTo(
        surface.x + surface.width - EDGE,
        0,
      );
    });

    test("puts Undo inside an edited field", async ({ page }) => {
      const dialog = await openEditDialog(page);
      const field = titleField(dialog);

      await field.fill("The Harbour Gate");
      const undo = dialog.getByRole("button", {
        name: english.edit_details_use_file_title,
      });
      const outline = await boxOf(outlineOf(field));
      const button = await boxOf(undo);

      expect(button.x).toBeGreaterThan(outline.x);
      expect(button.x + button.width).toBeLessThan(outline.x + outline.width);
      expect(button.y).toBeGreaterThanOrEqual(outline.y);
      await undo.click();
      await expect(field).toHaveValue(sampleTitleOf(4));
    });
  });
}

for (const { held, viewport } of [UPRIGHT, TURNED]) {
  test.describe(`Edit details on ${held}`, { tag: "@native" }, () => {
    test.use({ viewport });

    test("fills the screen as the phone's page does, with Save as a text button", async ({
      page,
    }) => {
      const editor = await openEditPage(page);
      const save = page.getByRole("button", {
        name: english.edit_details_save,
        exact: true,
      });
      const outline = await boxOf(outlineOf(titleField(editor)));

      await expectAndroidsDetailFields(editor);

      await expect(save).toHaveCSS("background-color", TRANSPARENT);
      expect((await boxOf(save)).height).toBe(TEXT_BUTTON);
      expect(outline.x).toBeCloseTo(PAGE_EDGE, 0);
    });
  });
}

for (const { held, viewport } of [SIDEWAYS, TURNED]) {
  test.describe(`Sort and filter on ${held}`, { tag: "@native" }, () => {
    test.use({ viewport });

    test("opens as Android's side sheet over the lighter shade", async ({
      page,
    }) => {
      const panel = await openFilter(page);
      const title = panel.getByRole("heading", {
        name: english.library_filter_and_sort,
      });
      const surface = await boxOf(panel);

      expect(surface).toEqual({
        x: viewport.width - SIDE_SHEET,
        y: 0,
        width: SIDE_SHEET,
        height: viewport.height,
      });
      await expect(panel).toHaveCSS("border-top-left-radius", OPEN_CORNER);
      await expect(panel).toHaveCSS("border-bottom-left-radius", OPEN_CORNER);
      await expect(panel).toHaveCSS("border-top-right-radius", "0px");
      await expect(panel).toHaveCSS("border-left-width", "0px");
      expect(await shadeOver(page)).toBe(SHADE);
      await expect(title).toHaveCSS("font-size", "22px");
      await expect(title).toHaveCSS("font-weight", "400");
      expect((await boxOf(title)).x).toBeCloseTo(surface.x + EDGE, 0);
      for (const name of [english.library_reset, english.library_close]) {
        const button = panel.getByRole("button", { name, exact: true });
        await expect(button).toBeInViewport({ ratio: 1 });
        expect((await boxOf(button)).height).toBe(TEXT_BUTTON);
      }
    });

    test("sets its head 80px tall and each section's heading 44px, over Android's shadow", async ({
      page,
    }) => {
      const panel = await openFilter(page);
      const title = await boxOf(
        panel.getByRole("heading", { name: english.library_filter_and_sort }),
      );
      const reset = await boxOf(
        panel.getByRole("button", { name: english.library_reset, exact: true }),
      );
      const sort = await boxOf(
        panel.getByRole("heading", { name: english.library_sort, exact: true }),
      );

      expect(title.y + title.height / 2).toBe(reset.y + reset.height / 2);
      expect(reset.y).toBe(EDGE);
      expect(sort.y).toBe(SIDE_SHEET_HEAD);
      expect(sort.height).toBe(SECTION_HEADING);
      await expect(panel).toHaveCSS("box-shadow", ANDROID_SHADOW);
    });

    test("holds the phone's own controls, all of them 24px in", async ({
      page,
    }) => {
      const panel = await openFilter(page);
      const surface = await boxOf(panel);
      const accent = await tokenColour(page, "--native-color-on-button-plain");

      for (const name of [
        english.library_sort,
        english.library_filter,
        english.library_smart_filters,
      ]) {
        const heading = panel.getByRole("heading", { name, exact: true });
        await expect(heading).toHaveCSS("font-size", "14px");
        await expect(heading).toHaveCSS("color", accent);
      }
      const chip = panel.getByRole("button", { name: "Manga", exact: true });
      await chip.click();
      await expect(chip).toHaveCSS("border-top-left-radius", "8px");
      expect((await boxOf(chip)).height).toBe(CHIP);
      for (const choice of await panel.getByRole("radio").all()) {
        await expect(choice).toHaveCSS("font-size", "14px");
      }
      const sortBy = panel.getByRole("combobox", {
        name: english.library_sort_by,
      });
      await sortBy.scrollIntoViewIfNeeded();
      expect((await boxOf(sortBy)).height).toBe(OUTLINED_FIELD);
      expect((await boxOf(sortBy)).x).toBeCloseTo(surface.x + EDGE, 0);
      const states = await boxOf(
        panel.getByRole("radiogroup", { name: english.library_read_state }),
      );
      expect(states.x).toBeCloseTo(surface.x + EDGE, 0);
      expect(states.x + states.width).toBeLessThanOrEqual(
        surface.x + surface.width - EDGE + 0.5,
      );
      await expectTidySegments(readStates(panel));
    });

    test("closes on Back and on Close, and keeps what was chosen", async ({
      page,
    }) => {
      const panel = await openFilter(page);
      const chip = panel.getByRole("button", { name: "Manga", exact: true });
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      const opener = page.getByRole("button", { name: /^Sort and filter/u });

      await page.goBack();
      await expect(panel).toBeHidden();
      await opener.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      await panel
        .getByRole("button", { name: english.library_close, exact: true })
        .click();

      await expect(panel).toBeHidden();
      await expect(opener).toBeFocused();
    });
  });
}

const READ_STATES = [
  { language: "English", dir: "ltr", words: undefined },
  {
    language: "German",
    dir: "ltr",
    words: ["Alle", "Ungelesen", "In Arbeit", "Gelesen"],
  },
  {
    language: "Arabic",
    dir: "rtl",
    words: ["الكل", "غير مقروء", "قيد القراءة", "مقروء"],
  },
] as const;
const ENGLISH_READ_STATES = [
  english.library_read_state_any,
  english.library_read_state_unread,
  english.library_read_state_in_progress,
  english.library_read_state_read,
] as const;

/** Writes the read states in another language, in the segments and in the copies they are measured by. */
async function translateReadStates(
  group: Locator,
  dir: string,
  words: readonly string[],
): Promise<void> {
  await group.evaluate(
    (element, { dir, from, to }) => {
      document.documentElement.dir = dir;
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (
        let text = texts.nextNode();
        text !== null;
        text = texts.nextNode()
      ) {
        const index = from.indexOf((text.textContent ?? "").trim());
        text.textContent = to[index] ?? text.textContent;
      }
    },
    { dir, from: [...ENGLISH_READ_STATES] as string[], to: [...words] },
  );
}

for (const { held, viewport } of [SIDEWAYS, TURNED]) {
  test.describe(`the read states on ${held}`, { tag: "@native" }, () => {
    test.use({ viewport });

    for (const { language, dir, words } of READ_STATES) {
      for (const scale of [1, LARGEST_TEXT_SCALE]) {
        test(`keep every ${language} word whole at ${String(scale * 100)}% text`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          const panel = await openFilter(page);
          const group = readStates(panel);
          if (words !== undefined) {
            await translateReadStates(group, dir, words);
          }
          await group.scrollIntoViewIfNeeded();
          await framesPassed(page);

          await expectTidySegments(group);
        });
      }
    }
  });
}

const PANELS = [
  {
    what: "Edit details",
    open: openEditDialog,
    inside: "[role=dialog]",
    windows: [SIDEWAYS, WIDE_PHONE],
  },
  {
    what: "the Edit details page",
    open: openEditPage,
    inside: "main",
    windows: [UPRIGHT, TURNED],
  },
  {
    what: "Sort and filter",
    open: openFilter,
    inside: "[role=dialog]",
    windows: [SIDEWAYS, TURNED],
  },
] as const;

for (const { what, open, inside, windows } of PANELS) {
  for (const { held, viewport } of windows) {
    test.describe(`${what} on ${held}`, { tag: "@native" }, () => {
      test.use({ viewport });

      for (const { by, isTheApps } of LARGE_TEXTS) {
        test(`keeps every control in reach at 200% by ${by}`, async ({
          page,
          isMobile,
        }) => {
          test.skip(
            !isTheApps && !isMobile,
            "a desktop browser never zooms type alone",
          );
          if (isTheApps) {
            await setTextScale(page, LARGEST_TEXT_SCALE);
          }
          const panel = await open(page);
          if (!isTheApps) {
            await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
          }

          for (const control of await panel
            .locator("button, input, textarea")
            .filter({ visible: true })
            .all()) {
            await control.scrollIntoViewIfNeeded();
            await expect(control).toBeInViewport();
          }
          expect(await sidewaysOverflow(page, inside)).toEqual([]);
          expect(await textClippedUnmarked(page)).toEqual([]);
        });
      }

      for (const colorScheme of SCHEMES) {
        test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await open(page);

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }
    });
  }
}

test.describe("on a tablet on its side", { tag: "@native" }, () => {
  test.use({ viewport: SIDEWAYS.viewport });

  test("keeps the field typed in and Save above the keyboard", async ({
    page,
  }) => {
    const dialog = await openEditDialog(page);
    await titleField(dialog).click();

    await showKeyboard(page);
    await settle(dialog);

    await expect(outlineOf(titleField(dialog))).toBeInViewport({ ratio: 1 });
    await expect(
      dialog.getByRole("button", {
        name: english.edit_details_save,
        exact: true,
      }),
    ).toBeInViewport({ ratio: 1 });
    await hideKeyboard(page);
  });

  test("keeps the draft and Android's form as the tablet turns", async ({
    page,
  }) => {
    const dialog = await openEditDialog(page);
    await titleField(dialog).fill("The Harbour Gate");

    for (const viewport of [UPRIGHT.viewport, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await settle(dialog);
      await expect(titleField(dialog)).toHaveValue("The Harbour Gate");
      await expectAndroidsDetailFields(dialog);
    }
  });

  test("mirrors the side sheet when read from right to left", async ({
    page,
  }) => {
    const panel = await openFilter(page);
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    await settle(panel);

    expect((await boxOf(panel)).x).toBe(0);
    await expect(panel).toHaveCSS("border-top-right-radius", OPEN_CORNER);
    await expect(panel).toHaveCSS("border-top-left-radius", "0px");
    expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
  });
});
