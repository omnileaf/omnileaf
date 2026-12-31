import type { Locator, Page } from "@playwright/test";

import {
  ANDROID_DIALOGS,
  type AndroidDialog,
  openAndroidDialog,
} from "./android-dialogs.ts";
import { hideKeyboard, showKeyboard } from "./android-keyboard.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setAndroidFontSize,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const PHONE = { width: 390, height: 844 } as const;
const SMALL_PHONE = { width: 320, height: 640 } as const;
const TURNED = { width: 844, height: 390 } as const;
const SCHEMES = ["light", "dark"] as const;
const EDGE = 24;
const LONG_TAG = "Stories about the people who keep the lighthouses lit";
const NAMING = ["adding a category", "renaming a category", "renaming a tag"];
const NAME_DIALOGS = ANDROID_DIALOGS.filter(({ what }) =>
  NAMING.includes(what),
);
const TAG_DIALOG = NAME_DIALOGS.filter(({ what }) => what === "renaming a tag");

function fieldOf(dialog: Locator): Locator {
  return dialog.getByRole("textbox");
}

async function expectInSight(
  dialog: Locator,
  { actions }: AndroidDialog,
): Promise<void> {
  await expect(fieldOf(dialog)).toBeInViewport({ ratio: 1 });
  for (const name of actions) {
    await expect(
      dialog.getByRole("button", { name, exact: true }),
    ).toBeInViewport({ ratio: 1 });
  }
}

async function expectNothingCut(page: Page): Promise<void> {
  expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
  expect(await textClippedUnmarked(page)).toEqual([]);
}

testOnlyInItsWebview("android");

test.describe("naming on an upright phone", { tag: "@native" }, () => {
  test.use({ platform: "android", viewport: PHONE });

  for (const asked of NAME_DIALOGS) {
    test.describe(asked.what, () => {
      test.use({ backend: asked.backend });

      test("asks in a dialog in the middle of the screen, not in a sheet", async ({
        page,
      }) => {
        const dialog = await openAndroidDialog(page, asked);
        const surface = await boxOf(dialog);
        const field = await boxOf(
          dialog.locator("[data-slot=outlined-field]").first(),
        );

        await expect(dialog.locator("[data-sheet-handle]")).toHaveCount(0);
        await expect(dialog).toHaveCSS("border-bottom-left-radius", "28px");
        await expect(fieldOf(dialog)).toBeFocused();
        expect(surface.y + surface.height / 2).toBeCloseTo(PHONE.height / 2, 0);
        expect(field.x).toBeCloseTo(surface.x + EDGE, 0);
        expect(field.x + field.width).toBeCloseTo(
          surface.x + surface.width - EDGE,
          0,
        );
      });

      for (const viewport of [PHONE, SMALL_PHONE]) {
        test(`keeps the field and both buttons in sight with the keyboard open at ${String(viewport.width)} by ${String(viewport.height)}`, async ({
          page,
        }) => {
          await page.setViewportSize(viewport);
          const dialog = await openAndroidDialog(page, asked);

          await showKeyboard(page);
          await settle(dialog);

          await expectInSight(dialog, asked);
          await expectNothingCut(page);
          await hideKeyboard(page);
        });

        for (const isTheApps of [true, false]) {
          const by = isTheApps ? "the app's text size" : "Android's font size";
          test(`keeps the field and both buttons in sight at 200% by ${by} at ${String(viewport.width)} by ${String(viewport.height)}`, async ({
            page,
            isMobile,
          }) => {
            test.skip(
              !isTheApps && !isMobile,
              "a desktop browser never zooms type alone",
            );
            await page.setViewportSize(viewport);
            if (isTheApps) {
              await setTextScale(page, LARGEST_TEXT_SCALE);
            }
            const dialog = await openAndroidDialog(page, asked);
            if (!isTheApps) {
              await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
            }

            await expectInSight(dialog, asked);
            await expectNothingCut(page);
          });
        }
      }

      test("closes on Back, leaving the page behind it", async ({ page }) => {
        const dialog = await openAndroidDialog(page, asked);
        const at = page.url();

        await page.goBack();

        await expect(dialog).toBeHidden();
        expect(page.url()).toBe(at);
      });

      test("keeps what was typed and the field when the phone turns and turns back", async ({
        page,
      }) => {
        const dialog = await openAndroidDialog(page, asked);
        await fieldOf(dialog).fill("Half a na");

        for (const viewport of [TURNED, PHONE]) {
          await page.setViewportSize(viewport);
          await settle(dialog);
          await expect(fieldOf(dialog)).toHaveValue("Half a na");
          await expect(fieldOf(dialog)).toBeFocused();
        }
      });

      for (const colorScheme of SCHEMES) {
        test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await openAndroidDialog(page, asked);

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }
    });
  }

  for (const asked of TAG_DIALOG) {
    test.describe("a tag with a long name", () => {
      test.use({
        backend: {
          ...asked.backend,
          libraryTags: () => [{ name: LONG_TAG, seriesCount: 1 }],
        },
      });

      test("keeps the field and both buttons in sight over the keyboard in the largest text", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        const dialog = await openAndroidDialog(page, asked);

        await showKeyboard(page);
        await settle(dialog);

        await expectInSight(dialog, asked);
        await expectNothingCut(page);
      });
    });
  }
});
