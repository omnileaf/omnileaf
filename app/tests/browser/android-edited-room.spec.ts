import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import { ANDROID_WINDOWS } from "./android-dialogs.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setAndroidFontSize,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import {
  freshSampleLibraryOn,
  SAMPLE_SERIES,
  sampleTitleOf,
  settleOnceAnswered,
} from "./screens.ts";

const WINDOWS = [
  { held: "an upright phone", viewport: { width: 412, height: 915 } },
  { held: "a small phone", viewport: { width: 320, height: 640 } },
  ...Object.values(ANDROID_WINDOWS),
] as const;
const USUAL_TEXT = "usual text";
const TEXTS = [USUAL_TEXT, "the app's largest text", "Android's largest font"];
/** What an edit adds to a field, the quote of the file under it and Summary's undo inside it, can take more lines in large text and move what is below. */
const FIELDS = [
  {
    name: english.edit_details_title,
    fileLine: "[id$='-title-file']",
    headings: [english.edit_details_people, english.edit_details_tags],
  },
  {
    name: english.edit_details_summary,
    fileLine: "[id$='-summary-file']",
    headings: [],
  },
] as const;

const sample = freshSampleLibraryOn("android");
test.use({ platform: "android", backend: sample.backend });
test.beforeEach(() => {
  sample.startAfresh();
});

async function openEditor(page: Page): Promise<void> {
  await page.goto(`/series/${SAMPLE_SERIES}`);
  await page
    .getByRole("button", {
      name: english.series_book_more.replace("{title}", sampleTitleOf(4)),
      exact: true,
    })
    .first()
    .click();
  await page.getByRole("menuitem", { name: english.edit_details_menu }).click();
  await expect(fieldOf(page, english.edit_details_title)).toBeVisible();
  await settleOnceAnswered(page);
}

function fieldOf(page: Page, name: string): Locator {
  return page.getByRole("textbox", { name, exact: true });
}

async function topsOf(parts: readonly Locator[]): Promise<number[]> {
  const boxes = await Promise.all(parts.map(boxOf));
  return boxes.map(({ y }) => Math.round(y));
}

test.describe("the room for Edited on Android", { tag: "@native" }, () => {
  for (const { held, viewport } of WINDOWS) {
    test.describe(`on ${held}`, () => {
      test.use({ viewport });

      for (const text of TEXTS) {
        for (const { name, fileLine, headings } of FIELDS) {
          test(`keeps ${name} in place as Edited comes and goes, in ${text}`, async ({
            page,
            browserName,
            isMobile,
          }) => {
            const isAndroids = text === "Android's largest font";
            test.skip(
              isAndroids && (browserName !== "chromium" || !isMobile),
              "only a mobile Chromium zooms type alone",
            );
            if (text === "the app's largest text") {
              await setTextScale(page, LARGEST_TEXT_SCALE);
            }
            await openEditor(page);
            if (isAndroids) {
              await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
            }
            const field = fieldOf(page, name);
            await field.click();
            await settle(field);
            const editor = page
              .locator("main, [role=dialog]")
              .filter({ has: field });
            const below = [
              editor.locator(fileLine),
              ...headings.map((heading) =>
                editor.getByText(heading, { exact: true }),
              ),
            ];
            const parts = [field, ...(text === USUAL_TEXT ? below : [])];
            const edited = page.getByText(english.edit_details_edited, {
              exact: true,
            });
            await expect(edited).toHaveCount(0);
            const tops = await topsOf(parts);

            await page.keyboard.type("A");
            await expect(edited).toHaveCount(1);
            expect(await topsOf(parts)).toEqual(tops);

            await page.keyboard.press("Backspace");
            await expect(edited).toHaveCount(0);
            expect(await topsOf(parts)).toEqual(tops);
          });
        }
      }
    });
  }
});
