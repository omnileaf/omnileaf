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
import { INSTANT_TURNS } from "./instant-turns.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  NEXT_BOOK,
  NOT_STARTED,
  pageIndexOf,
  pressControl,
  readerBook,
} from "./reader-book.ts";

const SMALL = { width: 120, height: 180 };
const COVER_HEADER = { width: 300, height: 600 };
const LARGE = { width: 1800, height: 2700 };
const MIXED_SPREAD = [SMALL, LARGE, SMALL, LARGE, LARGE];
const ALL = "omnileaf.readerSettings.all";

const originalSizeBackend = {
  ...DEFAULT_BACKEND,
  openBook: () => {
    const book = readerBook(NOT_STARTED, MIXED_SPREAD.length);
    return {
      ...book,
      pages: book.pages.map((page, index) => ({
        ...page,
        size: index === 0 ? COVER_HEADER : (MIXED_SPREAD[index] ?? LARGE),
      })),
    };
  },
};

test.use({ backend: originalSizeBackend });

async function openBook(
  page: Page,
  look: object,
  {
    preferences = {},
    failedPage,
  }: {
    preferences?: Record<string, string>;
    failedPage?: number;
  } = {},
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
    if (index + 1 === failedPage) {
      await route.fulfill({ status: 500 });
      return;
    }
    const { width, height } = MIXED_SPREAD[index] ?? LARGE;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="white"/></svg>`,
    });
  });
  await page.goto(`/read/${BOOK_ID}`);
  await expect(surface(page)).toBeAttached();
}

function image(page: Page, number: number) {
  return page.getByRole("img", { name: `Page ${String(number)}`, exact: true });
}

function surface(page: Page) {
  return page.locator("[data-shown-page]");
}

/** The page shrinks to fit above the settings sheet, following it as it opens and closes. */
async function pageAtItsOwnSize(page: Page): Promise<void> {
  await expect(
    page.getByRole("button", { name: "Rotate", exact: true }),
  ).toBeHidden();
  await expect(page.locator("[data-reader-preview]")).toHaveCSS(
    "transform",
    "none",
  );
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
  test(`pans with the arrow keys only while the page has focus in ${direction}`, async ({
    page,
  }) => {
    await openBook(
      page,
      { fit: "original" },
      {
        preferences: {
          [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: direction,
        },
      },
    );
    await expect(image(page, 1)).toBeVisible();
    await expect(surface(page)).not.toHaveAttribute("tabindex", "0");
    await page.keyboard.press(next);
    await expect(image(page, 2)).toBeVisible();

    const pan = page.getByRole("region", { name: "Page panning" });
    await expect(pan).toHaveAttribute("tabindex", "0");
    await expect(pan).toHaveAccessibleDescription(
      "Use the arrow keys to pan the page.",
    );
    await pan.focus();
    await page.keyboard.press(next);
    await page.keyboard.press("ArrowDown");

    await expect
      .poll(() =>
        pan.evaluate((element, side) => element.scrollLeft * side, sign),
      )
      .toBeGreaterThan(0);
    await expect
      .poll(() => pan.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect(surface(page)).toHaveAttribute("data-shown-page", "2");

    await page.keyboard.press("PageDown");
    await expect(image(page, 3)).toBeVisible();
    await page.getByRole("heading", { level: 1 }).focus();
    await page.keyboard.press(next);
    await expect(image(page, 4)).toBeVisible();
  });

  test(`pans a mixed spread and starts the next spread at the top in ${direction}`, async ({
    page,
  }) => {
    await openBook(
      page,
      { fit: "original", layout: "two", ...INSTANT_TURNS },
      {
        preferences: {
          [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: direction,
        },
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

test("swipes back and forward from Up next after a wide original-size page", async ({
  page,
}) => {
  await openBook(page, { fit: "original", ...INSTANT_TURNS });
  await expect(image(page, 1)).toBeVisible();
  const lastPage = MIXED_SPREAD.length;
  const upNext = page.getByRole("heading", { name: `${BOOK_TITLE} finished` });
  const zones = page
    .getByRole("button", { name: "Next page", exact: true })
    .locator("..");

  await page.keyboard.press("End");
  await expect(image(page, lastPage)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(upNext).toBeVisible();

  const box = await boxOf(zones);
  const pointer = {
    pointerType: "touch",
    isPrimary: true,
    clientY: box.y + box.height / 2,
  };
  const center = box.x + box.width / 2;
  await zones.dispatchEvent("pointerdown", { ...pointer, clientX: center });
  await zones.dispatchEvent("pointerup", { ...pointer, clientX: center + 120 });
  await expect(image(page, lastPage)).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(upNext).toBeVisible();
  await zones.dispatchEvent("pointerdown", { ...pointer, clientX: center });
  await zones.dispatchEvent("pointerup", { ...pointer, clientX: center - 120 });
  await expect(page).toHaveURL(new RegExp(`/read/${NEXT_BOOK.id}$`));
});

test("keeps English failed-page actions and Up next left to right in an RTL Original book", async ({
  page,
}) => {
  await openBook(
    page,
    { fit: "original" },
    {
      preferences: {
        [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "rightToLeft",
      },
      failedPage: 1,
    },
  );
  const problem = page.getByRole("region", {
    name: "This page couldn’t be shown.",
  });
  const retry = problem.getByRole("button", { name: "Try again" });
  const next = problem.getByRole("button", { name: "Next page" });
  await expect(problem).toBeVisible();

  await expect(problem).toHaveCSS("direction", "ltr");
  expect((await boxOf(retry)).x).toBeLessThan((await boxOf(next)).x);
  await expect(next.locator("svg")).toHaveCSS("scale", "none");

  await page.keyboard.press("End");
  await expect(image(page, MIXED_SPREAD.length)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  const upNext = page.getByRole("heading", { name: `${BOOK_TITLE} finished` });

  await expect(upNext).toHaveCSS("direction", "ltr");
  expect(
    await upNext.evaluate((element) => element.closest('[dir="rtl"]')),
  ).toBeNull();
});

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

test("uses the delivered size when changing Fit after the page loads", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the Fit quick setting is on expanded screens");
  await openBook(page, {});
  await expect(image(page, 1)).toBeVisible();
  const area = await boxOf(surface(page));
  const fittedWidth = Math.min(
    area.width,
    (area.height * COVER_HEADER.width) / COVER_HEADER.height,
  );
  expect((await boxOf(image(page, 1))).width).toBeCloseTo(fittedWidth, 0);
  const fit = page
    .getByRole("group", { name: "Quick settings" })
    .getByRole("button", { name: "Fit", exact: true });

  const screen = page.getByRole("menuitemradio", { name: "Screen" });

  await fit.press("Enter");
  await expect(screen).toHaveAttribute("aria-checked", "true");
  await expect(screen).toBeFocused();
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
  expect(await boxOf(image(page, 1))).toMatchObject(SMALL);

  await fit.press("Enter");
  await expect(screen).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await boxOf(image(page, 1))).width)
    .toBeCloseTo(fittedWidth, 0);
});

test(
  "fits the localized setting and its options on a narrow screen",
  { tag: "@native" },
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await openBook(page, {}, { preferences: { "omnileaf.language": "en-XA" } });
    await expect(surface(page)).toHaveAttribute("data-shown-page", "1");
    await pressControl(
      page.getByRole("button", { name: pseudo.reader_settings, exact: true }),
    );
    const fit = page.getByRole("combobox", {
      name: pseudo.reader_fit_page_to,
      exact: true,
    });

    await fit.press("Enter");
    const menu = page.getByRole("listbox", {
      name: pseudo.reader_fit_page_to,
    });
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

test.describe("with the page-turn guide", () => {
  test.use({ hasSeenReaderGuide: false });

  test("makes the pan region available when the reader dismisses the guide", async ({
    page,
  }) => {
    await openBook(page, { fit: "original" });
    const guide = page.getByRole("note", { name: /to turn pages$/ });
    await expect(guide).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(image(page, 2)).toBeVisible();
    await expect(guide).toBeVisible();
    const pan = page.getByRole("region", { name: "Page panning" });
    await expect(pan).toHaveCount(0);

    await guide.getByRole("button", { name: "Got it" }).click();

    await expect(pan).toHaveAttribute("tabindex", "0");
  });
});

test.describe("on a compact Windows reader", () => {
  test.use({ platform: "windows" });

  test("leaves panning out of the focus order while opaque settings cover the page", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 580, height: 800 });
    await openBook(page, { fit: "original" });
    await expect(image(page, 1)).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(image(page, 2)).toBeVisible();
    const pan = page.getByRole("region", { name: "Page panning" });
    await expect(pan).toBeVisible();

    await page.keyboard.press("m");
    await pressControl(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    );
    await expect(page.locator("[data-reader-preview]")).toHaveAttribute(
      "inert",
      "",
    );
    await expect(pan).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(pan).toBeVisible();
  });
});

for (const cropFails of [false, true]) {
  test.describe(
    cropFails ? "with failed border cropping" : "with whole pages",
    () => {
      if (cropFails) {
        test.use({
          backend: { ...originalSizeBackend, croppedPagePaths: () => [] },
        });
      }
      test("restores the panned Original page when a preset preview is cancelled", async ({
        page,
      }) => {
        await openBook(page, { fit: "original", cropsBorders: cropFails });
        await expect(image(page, 1)).toBeVisible();
        if (cropFails) {
          await page.getByRole("button", { name: "Don’t send" }).click();
        }
        await page.keyboard.press("ArrowRight");
        await expect(image(page, 2)).toBeVisible();
        await expect
          .poll(() =>
            surface(page).evaluate(
              (element) => element.scrollWidth - element.clientWidth,
            ),
          )
          .toBeGreaterThan(100);
        await surface(page).evaluate((element) => {
          element.scrollTo({ left: 100, top: 180, behavior: "instant" });
        });
        const position = () =>
          surface(page).evaluate((element) => ({
            x: element.scrollLeft,
            y: element.scrollTop,
          }));
        const before = await position();
        expect(before.x).toBeGreaterThan(0);
        expect(before.y).toBeGreaterThan(0);
        await page.getByRole("heading", { level: 1 }).focus();
        await page.keyboard.press("m");
        await pressControl(
          page.getByRole("button", { name: "Reading settings", exact: true }),
        );
        await panelAtRest(page);
        const picker = page.getByRole("combobox", { name: "Preset" });
        await picker.click();
        await page.getByRole("option", { name: "Comics", exact: true }).click();
        await page
          .getByRole("button", { name: "Cancel preset preview" })
          .click();
        await page.keyboard.press("Escape");
        await expect.poll(position).toEqual(before);
        await expect(surface(page)).toHaveAttribute("data-shown-page", "2");
      });
    },
  );
}

test(
  "rotates original artwork in the settings preview and resets on turn",
  { tag: "@native" },
  async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openBook(
      page,
      { fit: "original", ...INSTANT_TURNS },
      {
        preferences: { "omnileaf.textSize": "largest" },
      },
    );
    const artwork = image(page, 1);
    await expect(artwork).toBeVisible();
    await pressControl(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    );
    const rotate = page.getByRole("button", { name: "Rotate", exact: true });
    const preview = page.locator("[data-reader-preview] img[alt='Page 1']");
    await expect(rotate).toBeVisible();
    const settingsBefore = await page.evaluate(
      (key) => localStorage.getItem(key),
      ALL,
    );

    for (const angle of [90, 180, 270, 0]) {
      await rotate.press("Enter");
      await expect(preview).toHaveCSS(
        "rotate",
        angle === 0 ? "none" : `${String(angle)}deg`,
      );
    }

    expect(await page.evaluate((key) => localStorage.getItem(key), ALL)).toBe(
      settingsBefore,
    );

    await rotate.press("Space");
    await page.keyboard.press("Escape");
    await expect(rotate).toBeHidden();
    expect(await boxOf(artwork)).toMatchObject({
      width: SMALL.height,
      height: SMALL.width,
    });

    await page.keyboard.press("ArrowRight");
    await expect(image(page, 2)).toHaveCSS("rotate", "none");
    await page.keyboard.press("ArrowLeft");
    await expect(artwork).toHaveCSS("rotate", "none");
  },
);

test("fits both pages of a right-to-left spread and resets when layout changes", async ({
  page,
}) => {
  await openBook(
    page,
    {
      fit: "screen",
      layout: "two",
      ...INSTANT_TURNS,
      pageFilter: "greyscale",
    },
    {
      preferences: {
        [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "rightToLeft",
      },
    },
  );
  await expect(image(page, 1)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(image(page, 3)).toBeVisible();
  await page.getByRole("button", { name: "Show the controls" }).click();
  const large = page.locator('img[alt="Page 2"]');
  const small = page.locator('img[alt="Page 3"]');
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);

  await page.getByRole("button", { name: "Rotate", exact: true }).click();

  await expect(large).toHaveCSS("rotate", "90deg");
  await expect(small).toHaveCSS("rotate", "90deg");
  await expect(large).toHaveCSS(
    "filter",
    "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
  );
  await page.keyboard.press("Escape");
  await pageAtItsOwnSize(page);
  await expect
    .poll(async () => {
      const screen = await boxOf(page.locator("body"));
      const spread = await boxOf(image(page, 2));
      return spread.x - (screen.x + screen.width / 2);
    })
    .toBeCloseTo(0, 0);
  const paintedLarge = await boxOf(image(page, 2));
  const paintedSmall = await boxOf(image(page, 3));
  expect(paintedLarge.width / paintedLarge.height).toBeCloseTo(1.5);
  expect(paintedSmall.x + paintedSmall.width).toBeCloseTo(paintedLarge.x, 0);
  expect(paintedLarge.width + paintedSmall.width).toBeLessThanOrEqual(
    (await boxOf(surface(page))).width + 1,
  );

  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await panelAtRest(page);
  const onePage = { name: /^One(?: page)?$/u };
  await page
    .getByRole("radio", onePage)
    .or(page.getByRole("button", onePage))
    .click();
  await expect(large).toHaveCSS("rotate", "none");
});

test("keeps the source point at the viewport centre when rotating a panned spread", async ({
  page,
}) => {
  await openBook(page, { fit: "original", layout: "two", ...INSTANT_TURNS });
  await expect(image(page, 1)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(image(page, 2)).toBeVisible();
  await page.getByRole("button", { name: "Show the controls" }).click();
  await surface(page).evaluate((element) => {
    element.scrollTo({ left: 420, top: 720 });
  });
  const artwork = page.locator('img[alt="Page 2"]');
  const centre = () =>
    artwork.evaluate((element) => {
      const frame = element
        .closest("[data-shown-page]")
        ?.getBoundingClientRect();
      if (frame === undefined) {
        throw new Error("Missing page viewport");
      }
      const box = element.getBoundingClientRect();
      return {
        x: (frame.x + frame.width / 2 - box.x) / box.width,
        y: (frame.y + frame.height / 2 - box.y) / box.height,
      };
    });
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const before = await centre();

  await page
    .getByRole("button", { name: "Rotate", exact: true })
    .press("Enter");

  await expect.poll(async () => (await centre()).x).toBeCloseTo(1 - before.y);
  await expect.poll(async () => (await centre()).y).toBeCloseTo(before.x);
});

test("keeps rotation when fit, filter and background preferences change", async ({
  page,
}) => {
  await openBook(page, { fit: "original" });
  await expect(image(page, 1)).toBeVisible();
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  const artwork = page.locator('img[alt="Page 1"]');
  await page.getByRole("button", { name: "Rotate", exact: true }).click();
  await expect(artwork).toHaveCSS("rotate", "90deg");

  await page
    .getByRole("combobox", { name: "Fit page to", exact: true })
    .click();
  await page.getByRole("option", { name: "Width", exact: true }).click();
  await expect(artwork).toHaveCSS("rotate", "90deg");

  await page.getByRole("combobox", { name: "Page filter" }).click();
  await page.getByRole("option", { name: "Greyscale" }).click();
  await page.getByRole("button", { name: "Apply filter" }).click();
  await expect(artwork).toHaveCSS("rotate", "90deg");

  const grey = { name: "Grey", exact: true };
  await page
    .getByRole("radio", grey)
    .or(page.getByRole("button", grey))
    .press("Space");
  await expect(page.getByRole("radio", grey)).toBeChecked();
  await expect(artwork).toHaveCSS("rotate", "90deg");
});
