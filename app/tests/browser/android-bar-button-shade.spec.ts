import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { searchQuery } from "../../src/lib/search/search-route.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { boxOf, expect, targetOf, test } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const PHONE = { width: 390, height: 844 };
const TABLET_UPRIGHT = { width: 820, height: 1180 };
const TABLET_SIDEWAYS = { width: 1180, height: 820 };
const SHADE = 40;
const TARGET = 48;

const CREATOR_PAGE = "/creator/Author%20A";
const EDIT_PAGE = `/series/${sampleSeriesId(21)}/edit`;

const PLACES = [
  {
    name: "a creator's page that couldn't load on a phone",
    window: PHONE,
    path: CREATOR_PAGE,
    button: "Back to the library",
  },
  ...[
    { held: "upright", window: TABLET_UPRIGHT },
    { held: "on its side", window: TABLET_SIDEWAYS },
  ].flatMap(({ held, window }) => [
    {
      name: `search on a tablet ${held}`,
      window,
      path: `/search${searchQuery("Sample")}`,
      button: "Back to the library",
    },
    {
      name: `Edit details on a tablet ${held}`,
      window,
      path: EDIT_PAGE,
      button: "Close",
    },
  ]),
] as const;

function libraryWithoutCreators(): FakeBackend {
  return {
    ...sampleLibraryOn("android"),
    creatorSeries: () => {
      throw new CommandFailure({
        code: "internal",
        message: "the catalog could not be read",
      });
    },
  };
}

function paintOf(button: Locator): Promise<string> {
  return button.evaluate((element) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    return `${backgroundColor} ${backgroundImage}`;
  });
}

function focusRingOf(button: Locator): Promise<string> {
  return button.evaluate((element) => {
    const { boxShadow, outlineOffset, outlineStyle, outlineWidth } =
      getComputedStyle(element);
    return `${outlineStyle} ${outlineWidth} ${outlineOffset} ${boxShadow}`;
  });
}

async function openBarButton(
  page: Page,
  { path, button }: (typeof PLACES)[number],
): Promise<Locator> {
  await page.goto(path);
  const shown = page.getByRole("banner").or(page.locator("main"));
  const found = shown
    .getByRole(button === "Close" ? "button" : "link", {
      name: button,
      exact: true,
    })
    .first();
  await expect(found).toBeVisible();
  return found;
}

test.use({
  backend: libraryWithoutCreators(),
  hasTouch: false,
  isMobile: false,
});

test.describe("a button alone in an Android bar", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's bars");
  });

  for (const place of PLACES) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`draws a 40 px shade in its 48 px target: ${place.name}, ${colorScheme}`, async ({
        page,
      }) => {
        await page.setViewportSize(place.window);
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        const button = await openBarButton(page, place);
        const resting = await paintOf(button);
        const unfocused = await focusRingOf(button);
        const { x, y, width, height } = await boxOf(button);

        expect({ width, height }).toEqual({ width: SHADE, height: SHADE });
        expect(await targetOf(button)).toEqual({
          width: TARGET,
          height: TARGET,
        });

        await page.mouse.move(x - 2, y + height / 2);
        await expect.poll(() => paintOf(button)).not.toBe(resting);
        const hovered = await paintOf(button);
        await page.mouse.down();
        await expect.poll(() => paintOf(button)).not.toBe(hovered);
        expect(await boxOf(button)).toEqual({ x, y, width, height });
        await page.mouse.move(place.window.width - 1, place.window.height - 1);
        await page.mouse.up();
        await expect.poll(() => paintOf(button)).toBe(resting);

        await page.keyboard.press("Shift");
        await button.focus();
        await expect.poll(() => focusRingOf(button)).not.toBe(unfocused);
        expect(await boxOf(button)).toEqual({ x, y, width, height });
      });
    }
  }
});
