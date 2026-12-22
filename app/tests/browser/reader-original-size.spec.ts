import type { Page } from "@playwright/test";

import { fakeProtocolRoute } from "./fake-backend.ts";
import pseudo from "../../messages/en-XA.json" with { type: "json" };

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  pageIndexOf,
  readerBook,
} from "./reader-book.ts";

const SMALL = { width: 120, height: 180 };
const LARGE = { width: 1800, height: 2700 };
const MIXED_SPREAD = [SMALL, LARGE, SMALL, LARGE, LARGE];
const ALL = "omnileaf.readerSettings.all";

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () => {
      const book = readerBook(NOT_STARTED, MIXED_SPREAD.length);
      return {
        ...book,
        pages: book.pages.map((page, index) => ({
          ...page,
          size: MIXED_SPREAD[index] ?? LARGE,
        })),
      };
    },
  },
});

async function openBook(
  page: Page,
  look: object,
  preferences: Record<string, string> = {},
): Promise<void> {
  await page.addInitScript(
    (stored) => {
      for (const [key, value] of Object.entries(stored)) {
        localStorage.setItem(key, value);
      }
    },
    { [ALL]: JSON.stringify(look), ...preferences },
  );
  await page.route(fakeProtocolRoute("omni"), async (route) => {
    const index = pageIndexOf(route.request().url());
    if (index === undefined) {
      await route.fallback();
      return;
    }
    const { width, height } = MIXED_SPREAD[index] ?? LARGE;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="white"/></svg>`,
    });
  });
  await page.goto(`/read/${BOOK_ID}`);
}

function image(page: Page, number: number) {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

function surface(page: Page) {
  return page.locator("[data-shown-page]");
}

test("draws a small page at its original size in the centre", async ({
  page,
}) => {
  await openBook(page, { fit: "original" });
  await expect(image(page, 1)).toBeVisible();

  const area = await boxOf(surface(page));
  const shown = await boxOf(image(page, 1));
  expect(shown).toMatchObject(SMALL);
  expect(shown.x + shown.width / 2).toBeCloseTo(area.x + area.width / 2, 0);
  expect(shown.y + shown.height / 2).toBeCloseTo(area.y + area.height / 2, 0);
});

for (const [direction, next, sign] of [
  ["leftToRight", "ArrowRight", 1],
  ["rightToLeft", "ArrowLeft", -1],
] as const) {
  test(`pans a mixed spread and starts the next spread at the top in ${direction}`, async ({
    page,
  }) => {
    await openBook(
      page,
      { fit: "original", layout: "two" },
      {
        [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: direction,
      },
    );
    await expect(image(page, 1)).toBeVisible();
    await page.keyboard.press(next);
    await expect(image(page, 2)).toBeVisible();
    await expect(image(page, 3)).toBeVisible();

    const large = await boxOf(image(page, 2));
    const small = await boxOf(image(page, 3));
    const area = await boxOf(surface(page));
    expect(large).toMatchObject(LARGE);
    expect(small).toMatchObject(SMALL);
    expect(large.y).toBeCloseTo(area.y, 0);
    if (sign === 1) {
      expect(large.x).toBeCloseTo(area.x, 0);
      expect(large.x + large.width).toBeCloseTo(small.x, 0);
    } else {
      expect(large.x + large.width).toBeCloseTo(area.x + area.width, 0);
      expect(small.x + small.width).toBeCloseTo(large.x, 0);
    }

    await surface(page).evaluate((element, side) => {
      element.scrollTo({
        left: side * element.scrollWidth,
        top: element.scrollHeight,
      });
    }, sign);
    const far = await boxOf(image(page, 2));
    const trailing = await boxOf(image(page, 3));
    expect(far.y + far.height).toBeCloseTo(area.y + area.height, 0);
    if (sign === 1) {
      expect(trailing.x + trailing.width).toBeCloseTo(area.x + area.width, 0);
    } else {
      expect(trailing.x).toBeCloseTo(area.x, 0);
    }

    await page.keyboard.press(next);
    await expect(surface(page)).toHaveAttribute("data-shown-page", "4");
    await expect(image(page, 4)).toBeVisible();
    expect(
      await surface(page).evaluate((element) => [
        element.scrollLeft,
        element.scrollTop,
      ]),
    ).toEqual([0, 0]);
  });
}

test("zooms relative to the original size and returns to it", async ({
  page,
}) => {
  await openBook(page, { fit: "original" });
  await expect(image(page, 1)).toBeVisible();

  await page.keyboard.press("Control+Equal");
  await expect
    .poll(async () => (await boxOf(image(page, 1))).width)
    .toBe(SMALL.width * 1.25);

  await page.keyboard.press("Control+0");
  await expect
    .poll(async () => (await boxOf(image(page, 1))).width)
    .toBe(SMALL.width);
});

test("changes Fit from quick settings with the keyboard", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the Fit quick setting is on expanded screens");
  await openBook(page, {});
  await expect(image(page, 1)).toBeVisible();
  const fit = page
    .getByRole("group", { name: "Quick settings" })
    .getByRole("button", { name: "Fit", exact: true });

  await fit.press("Enter");
  await expect(
    page.getByRole("menuitemradio", { name: "Screen" }),
  ).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");

  await expect
    .poll(async () => (await boxOf(image(page, 1))).width)
    .toBe(SMALL.width);
  await expect(fit).toBeFocused();
  expect(
    await page.evaluate(
      (key): unknown => JSON.parse(localStorage.getItem(key) ?? "{}"),
      ALL,
    ),
  ).toMatchObject({ fit: "original" });
});

test(
  "fits the localized setting and its options on a narrow screen",
  { tag: "@native" },
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await openBook(page, {}, { "omnileaf.language": "en-XA" });
    await expect(surface(page)).toHaveAttribute("data-shown-page", "1");
    await page
      .getByRole("button", { name: pseudo.reader_settings, exact: true })
      .click();
    const fit = page.getByRole("combobox", {
      name: pseudo.reader_fit,
      exact: true,
    });

    await fit.press("Enter");
    const menu = page.getByRole("listbox", { name: pseudo.reader_fit });
    const option = menu.getByRole("option", {
      name: pseudo.reader_fit_original,
      exact: true,
    });
    await expect(option).toBeVisible();
    const menuBox = await boxOf(menu);
    expect(menuBox.x).toBeGreaterThanOrEqual(0);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(320);
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(fit).toHaveText(pseudo.reader_fit_original);

    await fit.press("Enter");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(fit).toBeFocused();
  },
);

test("pans a wide original-size page with a finger without turning it", async ({
  page,
  browserName,
  isMobile,
}) => {
  test.skip(
    browserName !== "chromium" || !isMobile,
    "touch input uses Chromium's DevTools protocol",
  );
  await openBook(page, { fit: "original" });
  await expect(image(page, 1)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(image(page, 2)).toBeVisible();

  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: 270, y: 340 }],
  });
  for (const x of [240, 210, 180, 150, 120]) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: 340 }],
    });
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });

  await expect
    .poll(() => surface(page).evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
  await expect(surface(page)).toHaveAttribute("data-shown-page", "2");
});
