import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  hasPhoneForm,
  settle,
  TABLET_ON_ITS_SIDE,
  test,
} from "./fixtures.ts";
import { heldAnimations, holdScriptedAnimations } from "./held-animations.ts";
import { BOOK_ID, readerBackend, servePages } from "./reader-book.ts";
import {
  type ReadingSettingsTab,
  readingSettingsTab,
} from "./reading-settings-tabs.ts";

const FAST_SPATIAL_MS = 383;
const EFFECTS_MS = 233;
const FADE_REDUCED_MS = 150;
const COMES_FROM_PX = 30;
const LINE_PLACES = 0;

let systemMotions: FakeChannel<boolean> | undefined;

const backend = {
  ...DEFAULT_BACKEND,
  watchSystemReducedMotion: (channel: FakeChannel<boolean>) => {
    systemMotions = channel;
    return null;
  },
};

test.use({ platform: "android", backend: readerBackend(backend) });

test.beforeEach(() => {
  systemMotions = undefined;
});

interface Moving {
  readonly id: string;
  readonly duration: number;
}

function sheet(page: Page): Locator {
  return page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
}

function panel(page: Page): Locator {
  return page.locator("[data-reader-settings]");
}

async function openSettings(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .tap();
  await expect(sheet(page)).toBeVisible();
  await settle(sheet(page));
}

async function choose(page: Page, name: ReadingSettingsTab): Promise<void> {
  const tab = readingSettingsTab(page, name);
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** Every move of the app's own that is under way in the sheet, held where it starts. */
function moving(page: Page): Promise<Moving[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((animation) => animation.id.startsWith("tab-"))
      .map(({ id, effect }) => ({
        id,
        duration: Number(effect?.getTiming().duration),
      })),
  );
}

/** Where the line under a tab is drawn now, whatever is moving it. */
function lineUnder(tab: Locator): Promise<{ left: number; right: number }> {
  return tab.evaluate((element) => {
    const { left } = element.getBoundingClientRect();
    const style = getComputedStyle(element, "::after");
    const width = Number.parseFloat(style.width);
    const moved = Number.parseFloat(style.translate) || 0;
    const scale = Number.parseFloat(style.scale) || 1;
    const centre = left + Number.parseFloat(style.left) + width / 2 + moved;
    return {
      left: centre - (width * scale) / 2,
      right: centre + (width * scale) / 2,
    };
  });
}

test.describe(
  "the tabs of Reading settings in the phone's form",
  {
    tag: "@native",
  },
  () => {
    test.beforeEach(({ page }) => {
      test.skip(!hasPhoneForm(page, "android"), "the phone's form");
    });

    test("bring their panel in from the side they sit on", async ({ page }) => {
      await holdScriptedAnimations(page);
      await openSettings(page);
      const { x: rests } = await boxOf(panel(page));

      await choose(page, "Session");

      expect((await boxOf(panel(page))).x).toBeCloseTo(
        rests + COMES_FROM_PX,
        0,
      );
      expect(await moving(page)).toEqual(
        expect.arrayContaining([
          { id: "tab-fades-in", duration: EFFECTS_MS },
          { id: "tab-slides-in", duration: FAST_SPATIAL_MS },
          { id: "tab-line-slides", duration: FAST_SPATIAL_MS },
        ]),
      );

      await choose(page, "Controls");

      expect((await boxOf(panel(page))).x).toBeCloseTo(
        rests - COMES_FROM_PX,
        0,
      );
    });

    test("slide their line from the tab being left", async ({ page }) => {
      await holdScriptedAnimations(page);
      await openSettings(page);
      const left = await lineUnder(readingSettingsTab(page, "Page"));

      await choose(page, "Session");

      const line = await lineUnder(readingSettingsTab(page, "Session"));
      expect(line.left).toBeCloseTo(left.left, LINE_PLACES);
      expect(line.right).toBeCloseTo(left.right, LINE_PLACES);
    });

    test("keep the focus and leave the panel to use from its first frame", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await openSettings(page);

      await readingSettingsTab(page, "Page").focus();
      await page.keyboard.press("ArrowRight");

      const tab = readingSettingsTab(page, "Controls");
      await expect(tab).toBeFocused();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const choice = panel(page).getByRole("switch").first();
      const before = await choice.isChecked();
      await choice.click();
      await expect(choice).toBeChecked({ checked: !before });
      expect(await moving(page)).not.toEqual([]);
    });

    test("never let the sheet scroll sideways", async ({ page }) => {
      await holdScriptedAnimations(page);
      await openSettings(page);

      await choose(page, "Session");

      expect(
        await sheet(page).evaluate((element) => {
          const wide = [element, ...element.querySelectorAll("*")].filter(
            (each) =>
              each.scrollWidth > each.clientWidth &&
              ["auto", "scroll"].includes(getComputedStyle(each).overflowX) &&
              each.getAttribute("role") !== "tablist",
          );
          return wide.length;
        }),
      ).toBe(0);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBe(0);
    });

    test("open the sheet on its first tab without a slide", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await openSettings(page);

      expect(await moving(page)).toEqual([]);
    });

    test("only fade the panel in under reduced motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await holdScriptedAnimations(page);
      await openSettings(page);

      await choose(page, "Session");

      expect(await moving(page)).toEqual([
        { id: "tab-fades-in", duration: FADE_REDUCED_MS },
      ]);
    });

    for (const still of ["Reader controls off", "Remove animations"] as const) {
      test(`swap the panel at once with ${still}`, async ({ page }) => {
        if (still === "Reader controls off") {
          await page.addInitScript((key) => {
            localStorage.setItem(key, "reader");
          }, ANIMATIONS_PREFERENCE_KEY);
        }
        await holdScriptedAnimations(page);
        await openSettings(page);
        if (still === "Remove animations") {
          await expect.poll(() => systemMotions).toBeDefined();
          await systemMotions?.send(true);
        }
        const held = await heldAnimations(page);

        await choose(page, "Session");

        expect(await heldAnimations(page)).toEqual(held);
      });
    }
  },
);

test.describe(
  "the tabs of Reading settings on a tablet on its side",
  { tag: "@native" },
  () => {
    test.use({ viewport: TABLET_ON_ITS_SIDE });

    test("change their panel with no move", async ({ page, hasTouch }) => {
      test.skip(!hasTouch, "a tablet's touch");
      await holdScriptedAnimations(page);
      await openSettings(page);
      const { x: rests } = await boxOf(panel(page));

      await choose(page, "Session");

      expect(await moving(page)).toEqual([]);
      expect((await boxOf(panel(page))).x).toBeCloseTo(rests, 0);
    });
  },
);
