import type { Page } from "@playwright/test";

import { markOneControlPerLook as markForInk } from "./control-ink.ts";
import { expect, openFakeApp, platformsShownBy, test } from "./fixtures.ts";
import {
  CONTROLS,
  markOneControlPerLook as markForLayout,
  POPUP_TRIGGERS,
} from "./layout-shifts.ts";
import { SCREENS, visit } from "./screens.ts";

const MENU_SCREEN = "series with its sort menu open";

function markedOutsideTheMenu(page: Page, marker: string): Promise<string[]> {
  return page.evaluate((attribute) => {
    const menu = document.querySelector("[role=menu]");
    return [...document.querySelectorAll<HTMLElement>(`[${attribute}]`)]
      .filter((control) => menu === null || !menu.contains(control))
      .map(
        (control) =>
          control.getAttribute("aria-label") ??
          control.textContent.trim().slice(0, 40),
      );
  }, marker);
}

test("walks only the controls of an open menu, never the page behind it", async ({
  browser,
  browserName,
  hasTouch,
}) => {
  const screen = SCREENS.find(({ name }) => name === MENU_SCREEN);
  if (screen === undefined) {
    throw new Error(`no screen named ${MENU_SCREEN}`);
  }
  for (const platform of platformsShownBy({ browserName, hasTouch })) {
    await test.step(`on ${platform}`, async () => {
      const context = await browser.newContext();
      try {
        const page = await openFakeApp(context, screen.backend(platform));
        await visit(page, screen, platform);

        expect(await markForLayout(page, CONTROLS)).toBeGreaterThan(0);
        expect(await markedOutsideTheMenu(page, "data-layout-check")).toEqual(
          [],
        );
        expect(await markForLayout(page, POPUP_TRIGGERS)).toBe(0);
        expect(await markForInk(page)).toBeGreaterThan(0);
        expect(await markedOutsideTheMenu(page, "data-ink-check")).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
});
