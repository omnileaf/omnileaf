import { expect, type Locator, type Page, test } from "@playwright/test";

import { KIT_THEMES, openKitPage } from "../../kit/kit-page.ts";
import { failUnlessServing } from "../pinned-container.ts";
import { fixTheClock, readyToShoot } from "../ready-to-shoot.ts";

interface Overlay {
  readonly name: string;
  readonly opener: (page: Page) => Locator;
  readonly overlay: (page: Page) => Locator;
}

const SECTIONS = [
  "Buttons",
  "Controls",
  "Lists",
  "Top bar",
  "Covers",
  "Overlays",
  "Tab bar",
] as const;

const OVERLAYS = [
  {
    name: "sheet",
    opener: (page) => page.getByRole("button", { name: "Open sheet" }),
    overlay: (page) => page.getByRole("dialog", { name: "Volume 3" }),
  },
  {
    name: "menu",
    opener: (page) => page.getByRole("button", { name: /Sample Series 01/ }),
    overlay: (page) => page.getByRole("menu"),
  },
] as const satisfies readonly Overlay[];

function baselineName(subject: string, theme: string): string {
  return `kit-${subject.toLowerCase().replaceAll(" ", "-")}-${theme}.png`;
}

test.beforeEach(async ({ request, baseURL }) => {
  await failUnlessServing(request, baseURL);
});

for (const theme of KIT_THEMES) {
  for (const section of SECTIONS) {
    test(`draws the ${section} section in the ${theme} theme`, async ({
      page,
    }) => {
      await fixTheClock(page);
      await openKitPage(page, theme);
      const region = page.getByRole("region", { name: section, exact: true });

      await readyToShoot(region);

      await expect(region).toHaveScreenshot(baselineName(section, theme));
    });
  }

  for (const { name, opener, overlay } of OVERLAYS) {
    test(`draws the open ${name} in the ${theme} theme`, async ({ page }) => {
      await fixTheClock(page);
      await openKitPage(page, theme);
      await opener(page).tap();
      await expect(overlay(page)).toBeVisible();

      await readyToShoot(overlay(page));

      await expect(page).toHaveScreenshot(baselineName(name, theme));
    });
  }
}
