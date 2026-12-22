import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  NOT_STARTED,
  READER_MORE,
  markStripSeen,
  readerBook,
  servePages,
  tallStripBook,
} from "./reader-book.ts";

function slider(page: Page): Locator {
  return page.getByRole("slider", { name: "Page" });
}

async function openReader(page: Page, look: object = {}): Promise<void> {
  await markStripSeen(page, {
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerGuide.rightToLeft": "seen",
    "omnileaf.readerSettings.all": JSON.stringify(look),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("button", { name: READER_MORE })).toBeVisible();
}

async function openJump(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: READER_MORE }).click();
  await page
    .getByRole("menuitem", { name: "Jump to page" })
    .or(page.getByRole("button", { name: "Jump to page" }))
    .click({ timeout: 2500 });
  return page.getByRole("dialog", { name: "Jump to page" });
}

async function jump(page: Page, target: string): Promise<void> {
  const dialog = await openJump(page);
  await dialog.getByRole("textbox", { name: "Page number" }).fill(target);
  await dialog.getByRole("button", { name: "Jump", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test.describe("jumping to a page", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
    },
  });

  test("retains the original page through turns and repeat jumps, then clears it", async ({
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
    const back = page.getByRole("button", { name: "Return to page 1" });
    await back.click();
    await expect(slider(page)).toHaveValue("1");
    await expect(back).toHaveCount(0);

    await jump(page, "15");
    await page
      .getByRole("link", { name: `Next chapter: ${NEXT_BOOK.title}` })
      .click();
    await expect(page).toHaveURL(new RegExp(`/read/${NEXT_BOOK.id}$`));
    await expect(slider(page)).toHaveValue("1");
    await expect(back).toHaveCount(0);
  });

  test("keeps the page picker operable at large text with reduced motion", async ({
    page,
    hasTouch,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openReader(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const more = page.getByRole("button", { name: READER_MORE });
    const action = page
      .getByRole("menuitem", { name: "Jump to page" })
      .or(page.getByRole("button", { name: "Jump to page" }));
    if (hasTouch) {
      await more.tap();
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

  test("can return from Up next", async ({ page }) => {
    await openReader(page, { layout: "one", pageTurn: "slide" });
    await jump(page, "30");
    await expect(slider(page)).toHaveValue("30");
    await page.keyboard.press("ArrowRight");
    const back = page.getByRole("button", { name: "Return to page 1" });
    await back.click();
    await expect(slider(page)).toHaveValue("1");
  });

  test("validates empty, invalid and past-end entries and restores focus on cancel", async ({
    page,
  }) => {
    await openReader(page);
    let dialog = await openJump(page);
    const input = dialog.getByRole("textbox", { name: "Page number" });
    await expect(input).toBeFocused();

    for (const invalid of ["", "0", "2.5", "31"]) {
      await input.fill(invalid);
      await input.press("Enter");
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await expect(dialog.getByRole("alert")).toBeVisible();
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
    await page.getByRole("button", { name: "Return to page 1" }).click();
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
  });
});

test.describe("jumping in a long strip", { tag: "@native" }, () => {
  test.use({
    backend: { ...DEFAULT_BACKEND, openBook: () => tallStripBook(null) },
  });

  test("scrolls directly to the target and back", async ({ page }) => {
    await openReader(page);
    await jump(page, "24");
    const strip = page.locator("[data-strip]");
    await expect(
      strip.getByRole("img", { name: "Page 24", exact: true }),
    ).toBeInViewport();
    await page.getByRole("button", { name: "Return to page 1" }).click();
    await expect(
      strip.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeInViewport();
  });
});
