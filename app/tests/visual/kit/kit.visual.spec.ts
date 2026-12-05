import { expect, type Locator, type Page } from "@playwright/test";

import {
  KIT_THEMES,
  type KitTheme,
  openKitPageFor,
} from "../../kit/kit-page.ts";
import { failUnlessServing } from "../pinned-container.ts";
import { fixTheClock, readyToShoot } from "../ready-to-shoot.ts";
import {
  type DisplayMode,
  displayModeAttribute,
  displayModeSetting,
  KIT_SECTIONS,
  type KitOptions,
  test,
} from "./kit-projects.ts";

interface Overlay {
  readonly name: string;
  readonly opener: (page: Page) => Locator;
  readonly overlay: (page: Page) => Locator;
}

interface TokenReading {
  readonly inMode: string;
  readonly plain: string;
}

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

async function openKitPageIn(
  page: Page,
  theme: KitTheme,
  { kitPlatform, displayMode }: KitOptions,
): Promise<void> {
  if (kitPlatform === undefined) {
    throw new Error("a kit project names the platform it draws");
  }
  await openKitPageFor(
    page,
    kitPlatform,
    theme,
    displayMode === undefined ? [] : [displayModeSetting(displayMode)],
  );
}

async function readTokenWithAndWithout(
  shot: Locator,
  displayMode: DisplayMode,
): Promise<TokenReading> {
  return shot.evaluate(
    (element, { attribute, token }) => {
      const root = element.ownerDocument.documentElement;
      const value = root.getAttribute(attribute);
      const read = (): string =>
        getComputedStyle(element).getPropertyValue(token).trim();
      const inMode = read();
      root.removeAttribute(attribute);
      const plain = read();
      if (value !== null) {
        root.setAttribute(attribute, value);
      }
      return { inMode, plain };
    },
    { attribute: displayModeAttribute(displayMode), token: displayMode.token },
  );
}

async function expectDisplayModeOn(
  shot: Locator,
  displayMode: DisplayMode | undefined,
): Promise<void> {
  if (displayMode === undefined) {
    return;
  }
  const root = shot.page().locator(":root");
  await expect(root).toHaveAttribute(
    displayModeAttribute(displayMode),
    displayMode.value,
  );
  const { inMode, plain } = await readTokenWithAndWithout(shot, displayMode);
  expect(inMode).not.toBe("");
  expect(inMode).not.toBe(plain);
  await expect(root).toHaveAttribute(
    displayModeAttribute(displayMode),
    displayMode.value,
  );
}

test.beforeEach(async ({ request, baseURL }) => {
  await failUnlessServing(request, baseURL);
});

for (const theme of KIT_THEMES) {
  for (const section of KIT_SECTIONS) {
    test(`draws the ${section} section in the ${theme} theme`, async ({
      page,
      kitPlatform,
      displayMode,
    }) => {
      const leftAlone = displayMode?.leavesAlone;
      test.skip(
        leftAlone?.sections.includes(section) === true,
        leftAlone?.reason,
      );
      await fixTheClock(page);
      await openKitPageIn(page, theme, { kitPlatform, displayMode });
      const region = page.getByRole("region", { name: section, exact: true });
      await expectDisplayModeOn(region, displayMode);

      await readyToShoot(region);

      await expect(region).toHaveScreenshot(baselineName(section, theme));
    });
  }

  for (const { name, opener, overlay } of OVERLAYS) {
    test(`draws the open ${name} in the ${theme} theme`, async ({
      page,
      kitPlatform,
      displayMode,
    }) => {
      await fixTheClock(page);
      await openKitPageIn(page, theme, { kitPlatform, displayMode });
      await opener(page).tap();
      await expect(overlay(page)).toBeVisible();
      await expectDisplayModeOn(overlay(page), displayMode);

      await readyToShoot(overlay(page));

      await expect(page).toHaveScreenshot(baselineName(name, theme));
    });
  }
}
