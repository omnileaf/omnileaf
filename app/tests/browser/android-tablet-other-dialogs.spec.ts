import type { Locator, Page } from "@playwright/test";

import {
  ANDROID_DIALOGS,
  ANDROID_WINDOWS,
  type AndroidDialog,
  type AndroidWindow,
  openAndroidDialog,
} from "./android-dialogs.ts";
import { hideKeyboard, showKeyboard } from "./android-keyboard.ts";
import { leaveRoomForOneButton } from "./dialog-button-room.ts";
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
  tokenColour,
} from "./fixtures.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const PHONE = { width: 390, height: 844 } as const;
const SCHEMES = ["light", "dark"] as const;
const WINDOWS = ["sideways", "upright", "turned"] as const;
const LARGE_TEXTS = [
  { by: "the app's text size", isTheApps: true },
  { by: "Android's font size", isTheApps: false },
] as const;
const TITLE = { size: "24px", line: "32px", weight: "400" } as const;
const TEXT_BUTTON = 40;
const CORNER = "28px";
const EDGE = 24;
const FIELD_DIALOG = 420;
const WIDEST_DIALOG = 560;
const SHADE = "rgba(0, 0, 0, 0.32)";
const TRANSPARENT = "rgba(0, 0, 0, 0)";

function drawnIn(
  window: AndroidWindow,
  kinds: readonly AndroidDialog["kind"][] = ["question", "field", "sheet"],
): readonly AndroidDialog[] {
  return ANDROID_DIALOGS.filter(
    ({ kind, missingOn = [], isSheetUpright = false }) =>
      kinds.includes(kind) &&
      !missingOn.includes(window) &&
      !(isSheetUpright && window === "upright"),
  );
}

function actionsOf(dialog: Locator, { actions }: AndroidDialog): Locator[] {
  return actions.map((name) =>
    dialog.getByRole("button", { name, exact: true }),
  );
}

async function shadeOver(page: Page): Promise<string> {
  return page
    .locator("[data-dialog-overlay], [data-alert-dialog-overlay]")
    .last()
    .evaluate((element) => getComputedStyle(element).backgroundColor);
}

testOnlyInItsWebview("android");

for (const window of WINDOWS) {
  const { held, viewport } = ANDROID_WINDOWS[window];
  test.describe(`on ${held}`, { tag: "@native" }, () => {
    test.use({ platform: "android", viewport });

    for (const asked of drawnIn(window)) {
      test.describe(asked.what, () => {
        test.use({ backend: asked.backend });

        test("has Android's title, corners and room", async ({ page }) => {
          const dialog = await openAndroidDialog(page, asked);
          const title = dialog.getByRole("heading", { name: asked.title });
          const surface = await boxOf(dialog);

          await expect(title).toHaveCSS("font-size", TITLE.size);
          await expect(title).toHaveCSS("line-height", TITLE.line);
          await expect(title).toHaveCSS("font-weight", TITLE.weight);
          await expect(dialog).toHaveCSS("border-top-left-radius", CORNER);
          await expect(dialog).toHaveCSS(
            "background-color",
            await tokenColour(page, "--dialog-surface"),
          );
          expect(surface.width).toBeLessThanOrEqual(WIDEST_DIALOG);
          if (asked.kind !== "question") {
            expect(surface.width).toBe(FIELD_DIALOG);
            expect((await boxOf(title)).x).toBeCloseTo(surface.x + EDGE, 0);
          }
        });
      });
    }

    for (const asked of drawnIn(window, ["question", "field"])) {
      test.describe(asked.what, () => {
        test.use({ backend: asked.backend });

        test("answers with text buttons at its end, over the lighter shade", async ({
          page,
        }) => {
          const dialog = await openAndroidDialog(page, asked);
          const buttons = actionsOf(dialog, asked);
          const surface = await boxOf(dialog);

          expect(await shadeOver(page)).toBe(SHADE);
          for (const button of buttons) {
            await expect(button).toHaveCSS("background-color", TRANSPARENT);
            await expect(button).toHaveCSS("border-top-width", "0px");
            await expect(button).toHaveCSS("font-size", "14px");
            expect((await boxOf(button)).height).toBe(TEXT_BUTTON);
          }
          const boxes = await Promise.all(buttons.map(boxOf));
          expect(boxes.map(({ x }) => x)).toEqual(
            boxes.map(({ x }) => x).toSorted((one, other) => one - other),
          );
          const last = boxes.at(-1) ?? surface;
          expect(last.x + last.width).toBeCloseTo(
            surface.x + surface.width - EDGE,
            0,
          );
        });
      });
    }

    for (const asked of drawnIn(window, ["field"])) {
      test.describe(asked.what, () => {
        test.use({ backend: asked.backend });

        test("starts in its outlined field and keeps its buttons above the keyboard", async ({
          page,
        }) => {
          test.skip(
            window === "turned",
            "the keyboard leaves a phone on its side less than one dialog",
          );
          const dialog = await openAndroidDialog(page, asked);
          const field = dialog.locator("input").first();
          await expect(field).toBeFocused();
          await expect(
            dialog.locator("[data-slot=outlined-field]").first(),
          ).toBeVisible();

          await showKeyboard(page);
          await settle(dialog);

          await expect(field).toBeInViewport({ ratio: 1 });
          for (const button of actionsOf(dialog, asked)) {
            await expect(button).toBeInViewport({ ratio: 1 });
          }
          await hideKeyboard(page);
        });
      });
    }
  });
}

for (const window of ["sideways", "turned"] as const) {
  const { held, viewport } = ANDROID_WINDOWS[window];
  test.describe(`on ${held}, in larger text`, { tag: "@native" }, () => {
    test.use({ platform: "android", viewport });

    for (const asked of drawnIn(window)) {
      test.describe(asked.what, () => {
        test.use({ backend: asked.backend });

        for (const { by, isTheApps } of LARGE_TEXTS) {
          test(`keeps its words and buttons in reach at 200% by ${by}`, async ({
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
            const dialog = await openAndroidDialog(page, asked);
            if (!isTheApps) {
              await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
            }

            for (const button of await dialog.getByRole("button").all()) {
              await button.scrollIntoViewIfNeeded();
              await expect(button).toBeInViewport({ ratio: 1 });
            }
            expect(
              await sidewaysOverflow(page, "[role=dialog], [role=alertdialog]"),
            ).toEqual([]);
            expect(await textClippedUnmarked(page)).toEqual([]);
          });
        }
      });
    }
  });
}

test.describe("on a tablet on its side", { tag: "@native" }, () => {
  test.use({
    platform: "android",
    viewport: ANDROID_WINDOWS.sideways.viewport,
  });

  for (const asked of drawnIn("sideways")) {
    test.describe(asked.what, () => {
      test.use({ backend: asked.backend });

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

  for (const asked of drawnIn("sideways", ["question", "field"])) {
    test.describe(asked.what, () => {
      test.use({ backend: asked.backend });

      test("ends at the left when read from right to left", async ({
        page,
      }) => {
        const dialog = await openAndroidDialog(page, asked);
        await page.evaluate(() => {
          document.documentElement.dir = "rtl";
        });
        const surface = await boxOf(dialog);
        const boxes = await Promise.all(
          actionsOf(dialog, asked).map((button) => boxOf(button)),
        );

        expect(boxes.at(-1)?.x).toBeCloseTo(surface.x + EDGE, 0);
      });

      test("stacks its main button on top once they do not fit side by side", async ({
        page,
      }) => {
        const dialog = await openAndroidDialog(page, asked);
        const buttons = actionsOf(dialog, asked);
        const main = buttons.at(-1);
        if (main === undefined) {
          throw new Error(`${asked.what} has a main button`);
        }

        await leaveRoomForOneButton(main.locator(".."));

        const boxes = await Promise.all(buttons.map(boxOf));
        expect(boxes.map(({ y }) => y)).toEqual(
          boxes.map(({ y }) => y).toSorted((one, other) => other - one),
        );
        expect(new Set(boxes.map(({ y }) => y)).size).toBe(boxes.length);
      });
    });
  }

  for (const what of ["deleting a category", "leaving an edit"]) {
    const asked = ANDROID_DIALOGS.find((dialog) => dialog.what === what);
    if (asked === undefined) {
      throw new Error(`no dialog for ${what}`);
    }
    test.describe(what, () => {
      test.use({ backend: asked.backend });

      test("starts on the safe answer, which the keyboard alone can give", async ({
        page,
      }) => {
        const dialog = await openAndroidDialog(page, asked);
        const [safe, other] = actionsOf(dialog, asked);
        if (safe === undefined || other === undefined) {
          throw new Error(`${what} has two answers`);
        }

        await expect(safe).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(other).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Enter");
        await expect(dialog).toBeHidden();
      });

      test("keeps its type and buttons as the window crosses a phone's width", async ({
        page,
      }) => {
        const dialog = await openAndroidDialog(page, asked);
        const title = dialog.getByRole("heading", { name: asked.title });
        const [safe] = actionsOf(dialog, asked);
        if (safe === undefined) {
          throw new Error(`${what} has a safe answer`);
        }

        for (const size of [PHONE, ANDROID_WINDOWS.upright.viewport]) {
          await page.setViewportSize(size);
          await settle(dialog);
          await expect(title).toHaveCSS("font-size", TITLE.size);
          expect((await boxOf(safe)).height).toBe(TEXT_BUTTON);
        }
      });
    });
  }
});
