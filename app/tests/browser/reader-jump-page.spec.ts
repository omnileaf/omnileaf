import type { Locator, Page, Route } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { jump, openJump } from "./jump-to-page.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  NOT_STARTED,
  pressControl,
  READER_MORE,
  markStripSeen,
  readerBook,
  servePages,
  tallStripBook,
} from "./reader-book.ts";
import { turnToUpNext } from "./reader-up-next-turn.ts";

const NARROW = { width: 500, height: 840 };
const WIDER = { width: 700, height: 840 };

function slider(page: Page): Locator {
  return page.getByRole("slider", { name: "Page" });
}

function returnToFirst(page: Page): Locator {
  return page.getByRole("button", { name: "Return to page 1" });
}

async function openReader(
  page: Page,
  look: object = {},
  beforeServing?: (route: Route, index: number) => Promise<void>,
): Promise<void> {
  await markStripSeen(page, {
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerGuide.rightToLeft": "seen",
    "omnileaf.readerSettings.all": JSON.stringify(look),
  });
  await servePages(page, beforeServing);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("button", { name: READER_MORE })).toBeVisible();
}

test.describe("jumping to a page", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
    },
  });

  test("retains the original page through a turn and another jump", async ({
    page,
  }) => {
    await openReader(page, { layout: "one", pageTurn: "slide" });
    await jump(page, "24");
    await expect(slider(page)).toHaveValue("24");
    await page.keyboard.press("ArrowRight");
    await expect(slider(page)).toHaveValue("25");
    await page.keyboard.press("m");
    await jump(page, "8");
    await expect(slider(page)).toHaveValue("8");
    await pressControl(returnToFirst(page));
    await expect(slider(page)).toHaveValue("1");
  });

  test("offers no way back once it has been taken", async ({ page }) => {
    await openReader(page, { layout: "one", pageTurn: "slide" });
    await jump(page, "8");
    await pressControl(returnToFirst(page));
    await expect(slider(page)).toHaveValue("1");
    await expect(returnToFirst(page)).toHaveCount(0);
  });

  test("offers no way back in the next book", async ({ page }) => {
    await openReader(page, { layout: "one", pageTurn: "slide" });
    await jump(page, "15");
    await expect(returnToFirst(page)).toHaveCount(1);
    await pressControl(
      page.getByRole("link", { name: `Next chapter: ${NEXT_BOOK.title}` }),
    );
    await expect(page).toHaveURL(new RegExp(`/read/${NEXT_BOOK.id}$`));
    await expect(slider(page)).toHaveValue("1");
    await expect(returnToFirst(page)).toHaveCount(0);
  });

  test("keeps the page picker operable at large text with reduced motion", async ({
    page,
    hasTouch,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openReader(page);
    const more = page.getByRole("button", { name: READER_MORE });
    const action = page
      .getByRole("menuitem", { name: "Jump to page" })
      .or(page.getByRole("button", { name: "Jump to page" }));
    if (hasTouch) {
      await pressControl(more, "tap");
      await action.tap();
    } else {
      await more.focus();
      await more.press("Enter");
      await action.press("Enter");
    }

    const dialog = page.getByRole("dialog", { name: "Jump to page" });
    const input = dialog.getByRole("textbox", { name: "Page number" });
    await expect(input).toBeFocused();
    expect(await accessibilityViolations(page)).toEqual([]);
    await input.fill("9");
    await input.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(slider(page)).toHaveValue("9");
    await expect(
      page.getByRole("button", { name: "Return to page 1" }),
    ).toBeInViewport();
  });

  test("keeps Return under the mouse when previews open", async ({ page }) => {
    await openReader(page, { layout: "one" });
    await jump(page, "28");
    const back = page.getByRole("button", { name: "Return to page 1" });
    const previews = page.getByRole("list", { name: "Nearby pages" });
    await page.mouse.move(0, 125);
    await expect(previews).toBeHidden();
    const { x, y, width, height } = await boxOf(back);
    const at = { x: x + width / 2, y: y + height / 2 };
    await page.mouse.move(at.x, at.y);
    await expect(
      page.getByRole("list", { name: "Nearby pages" }),
    ).toBeVisible();
    await page.mouse.click(at.x, at.y);
    await expect(slider(page)).toHaveValue("1");
  });

  test("keeps page-turn keys on the reading surface after a jump", async ({
    page,
  }) => {
    await openReader(page, { layout: "one" });
    await jump(page, "24");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(slider(page)).toHaveValue("25");
    await page.keyboard.press("Space");
    await expect(slider(page)).toHaveValue("26");
  });

  test("can return from Up next", async ({ page }) => {
    await openReader(page, { layout: "one", pageTurn: "slide" });
    await jump(page, "30");
    await expect(slider(page)).toHaveValue("30");
    await turnToUpNext(page);
    await page.getByRole("button", { name: "Return to page 1" }).click();
    await expect(slider(page)).toHaveValue("1");
  });

  test("validates empty, invalid and past-end entries and restores focus on cancel", async ({
    page,
  }) => {
    await openReader(page);
    let dialog = await openJump(page);
    const input = dialog.getByRole("textbox", { name: "Page number" });
    await expect(input).toBeFocused();
    const error = dialog.getByRole("alert", { includeHidden: true });
    await expect(error).toHaveCount(1, { timeout: 2500 });
    await expect(error).toBeEmpty();
    await expect(input).toHaveAccessibleDescription(
      "Enter a whole page number from 1 to 30.",
    );

    for (const invalid of ["", "0", "2.5", "31"]) {
      await input.fill(invalid);
      await dialog.getByRole("button", { name: "Jump", exact: true }).click();
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await expect(error).toHaveText(
        "Use digits to enter a page from 1 to 30.",
      );
      await expect(input).toHaveAccessibleDescription(
        /Use digits to enter a page from 1 to 30/,
      );
      await expect(input).toBeFocused();
    }

    await input.press("Tab");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await input.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: READER_MORE })).toBeFocused();
    await expect(slider(page)).toHaveValue("1");
    await expect(
      page.getByRole("button", { name: /^Return to page/ }),
    ).toHaveCount(0);

    dialog = await openJump(page);
    await expect(input).toHaveValue("");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    dialog = await openJump(page);
    await input.fill("31");
    await input.press("Enter");
    await expect(error).not.toBeEmpty();
    await input.fill("12");
    await expect(error).toBeEmpty();
    await expect(input).toHaveAttribute("aria-invalid", "false");
    await input.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(slider(page)).toHaveValue("12");
  });

  for (const { typed, isRefused } of [
    { typed: "24", isRefused: false },
    { typed: "9999", isRefused: true },
  ]) {
    test(`keeps ${typed} typed, ${isRefused ? "refused" : "not yet sent"}, while the window crosses a width, and opens empty the next time`, async ({
      page,
    }) => {
      await openReader(page);
      await page.setViewportSize(NARROW);
      const dialog = await openJump(page);
      const input = dialog.getByRole("textbox", { name: "Page number" });
      const error = dialog.getByRole("alert", { includeHidden: true });
      await input.pressSequentially(typed);
      if (isRefused) {
        await input.press("Enter");
        await expect(error).not.toBeEmpty();
      }

      for (const size of [WIDER, NARROW]) {
        const before = await dialog.elementHandle();
        await page.setViewportSize(size);
        await expect
          .poll(() => before.evaluate((element) => element.isConnected))
          .toBe(false);

        await expect(input).toHaveValue(typed);
        await expect(input).toBeFocused();
        await expect(input).toHaveAttribute("aria-invalid", String(isRefused));
        await (isRefused
          ? expect(error).not.toBeEmpty()
          : expect(error).toBeEmpty());
      }

      await settle(dialog);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await openJump(page);
      await expect(input).toHaveValue("");
      await expect(input).toHaveAttribute("aria-invalid", "false");
    });
  }

  test("replaces a refused page number with what is typed next", async ({
    page,
  }) => {
    await openReader(page);
    const dialog = await openJump(page);
    const input = dialog.getByRole("textbox", { name: "Page number" });
    await input.pressSequentially("31");
    await dialog.getByRole("button", { name: "Jump", exact: true }).click();
    await expect(input).toHaveAttribute("aria-invalid", "true");

    await page.keyboard.type("99");
    await expect(input).toHaveValue("99");
    await page.keyboard.press("Enter");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await page.keyboard.type("12");
    await expect(input).toHaveValue("12");
    await page.keyboard.press("Enter");

    await expect(dialog).toBeHidden();
    await expect(slider(page)).toHaveValue("12");
  });
});

test.describe("jumping right-to-left in two-up", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => ({
        ...readerBook(NOT_STARTED),
        readingDirection: "rightToLeft",
      }),
    },
  });

  test("opens the spread containing the requested page and returns to the cover", async ({
    page,
  }) => {
    await openReader(page, { layout: "two", pageTurn: "slide" });
    await jump(page, "21");
    await expect(
      page.getByRole("img", { name: "Page 20", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("img", { name: "Page 21", exact: true }),
    ).toBeVisible();
    await pressControl(page.getByRole("button", { name: "Return to page 1" }));
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
  });
});

test.describe("jumping in a long strip", { tag: "@native" }, () => {
  test.use({
    backend: { ...DEFAULT_BACKEND, openBook: () => tallStripBook(null) },
  });

  test("follows a deliberate scroll after a jump", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openReader(page);
    await jump(page, "24");
    await expect(slider(page)).toHaveAttribute(
      "aria-valuetext",
      "Page 24 of 30",
    );
    for (let scroll = 0; scroll < 3; scroll += 1) {
      await page.keyboard.press("ArrowDown");
    }
    await expect(slider(page)).not.toHaveAttribute(
      "aria-valuetext",
      "Page 24 of 30",
    );
    await page.mouse.move(1, 1);
    await pressControl(page.getByRole("button", { name: "Return to page 1" }));
    await expect(slider(page)).toHaveAttribute(
      "aria-valuetext",
      "Page 1 of 30",
    );
  });

  test("scrolls directly to the target and back", async ({ page }) => {
    await openReader(page);
    await jump(page, "24");
    const strip = page.locator("[data-strip]");
    await expect(
      strip.getByRole("img", { name: "Page 24", exact: true }),
    ).toBeInViewport();
    await pressControl(page.getByRole("button", { name: "Return to page 1" }));
    await expect(
      strip.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeInViewport();
  });
});

const LONG_BOOK_END = 1234;

test.describe(
  "jumping in a book with four-digit page numbers",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: () => readerBook(NOT_STARTED, LONG_BOOK_END),
      },
    });

    test("accepts the last page as displayed in the entry prompt", async ({
      page,
    }) => {
      await openReader(page, { layout: "one" });
      const dialog = await openJump(page);
      const range = await dialog
        .getByText(/^Enter a whole page number/)
        .innerText();
      const upperBound = range.slice(range.lastIndexOf(" ") + 1, -1);
      const input = dialog.getByRole("textbox", { name: "Page number" });
      await input.fill(upperBound);
      await input.press("Enter");
      await expect(dialog).toBeHidden({ timeout: 2500 });
      await expect(slider(page)).toHaveValue(String(LONG_BOOK_END));
    });
  },
);

test.describe("jumping before cropped strip pages finish loading", () => {
  const BEFORE_TARGET = 22;
  const TARGET = 23;
  const reported: number[] = [];

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => {
        const book = tallStripBook();
        return {
          ...book,
          pages: book.pages.map((page, index) =>
            index === BEFORE_TARGET
              ? { ...page, size: { width: 800, height: 800 } }
              : index === TARGET
                ? { ...page, size: { width: 800, height: 80 } }
                : page,
          ),
        };
      },
      pageShown: (_id, index) => {
        reported.push(index);
        return null;
      },
    },
  });

  test("keeps the requested page and progress as a preceding image resizes", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 760 });
    const preceding = Promise.withResolvers<undefined>();
    const target = Promise.withResolvers<undefined>();
    reported.length = 0;
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.readingMode.newSeries", "longStrip");
    });
    try {
      await openReader(
        page,
        { cropsBorders: true, layout: "one" },
        async (route, index) => {
          if (!route.request().url().endsWith("/sides-cropped")) {
            return;
          }
          if (index === BEFORE_TARGET) {
            await preceding.promise;
          }
          if (index === TARGET) {
            await target.promise;
          }
        },
      );

      const strip = page.locator("[data-strip]");
      await expect(strip).toBeVisible();
      await jump(page, "24");
      await expect(slider(page)).toHaveValue("24");
      await expect.poll(() => reported.at(-1)).toBe(TARGET);
      const scrollTop = () => strip.evaluate((element) => element.scrollTop);
      const before = await scrollTop();
      preceding.resolve(undefined);
      await expect.poll(scrollTop).not.toBe(before);
      await framesPassed(page);
      await expect(slider(page)).toHaveValue("24");
      expect(reported).toEqual([TARGET]);

      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      const mode = page.getByRole("combobox", { name: "Reading mode" });
      await mode.selectOption({ label: "Left to right" });
      await expect(page.locator("[data-shown-page]")).toHaveAttribute(
        "data-shown-page",
        "24",
      );
      await expect.poll(() => reported.at(-1)).toBe(TARGET);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Return to page 1" }).click();
      await expect(slider(page)).toHaveValue("1");
      await expect.poll(() => reported.at(-1)).toBe(0);
    } finally {
      preceding.resolve(undefined);
      target.resolve(undefined);
    }
  });
});

test.describe(
  "repeat jumps on Android in landscape at large text",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        openBook: () => readerBook(NOT_STARTED),
        watchSystemFontScale: async (channel) => {
          await channel.send(175);
          return null;
        },
      },
    });

    test("leaves More tappable while Return is available", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android landscape reader controls");
      await page.setViewportSize({ width: 844, height: 390 });
      await openReader(page, { layout: "one" });
      await expect(page.locator("html")).toHaveCSS(
        "--shown-text-scale",
        "1.75",
      );
      await page.addStyleTag({ content: "html { text-size-adjust: 175%; }" });
      await jump(page, "28");

      await slider(page).focus();
      await expect(
        page.getByRole("list", { name: "Nearby pages" }),
      ).toBeVisible();
      const more = page.getByRole("button", { name: READER_MORE });
      const { x, y, width, height } = await boxOf(more);
      await page.touchscreen.tap(x + width / 2, y + height / 2);
      await panelAtRest(page);
      await page
        .getByRole("menuitem", { name: "Jump to page" })
        .tap({ timeout: 2500 });
      const dialog = page.getByRole("dialog", { name: "Jump to page" });
      const input = dialog.getByRole("textbox", { name: "Page number" });
      await input.fill("8");
      await input.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(slider(page)).toHaveValue("8");
      await expect(
        page.getByRole("button", { name: "Return to page 1" }),
      ).toBeInViewport();
    });
  },
);
