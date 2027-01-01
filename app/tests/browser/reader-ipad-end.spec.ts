import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";
import { turnToUpNext, upNext } from "./reader-up-next-turn.ts";

const HELD = [
  { held: "upright", size: { width: 834, height: 1194 }, role: "dialog" },
  {
    held: "on its side",
    size: { width: 1180, height: 820 },
    role: "complementary",
  },
] as const;
const CLOSE_PX = 1;

test.use({
  platform: "ios",
  hasTouch: true,
  isMobile: true,
  backend: {
    ...readerBackend(DEFAULT_BACKEND),
    appInfo: onPlatform("ios").backend.appInfo,
    openBook: () => readerBook(NOT_STARTED),
  },
});

testOnlyInItsWebview("ios");

test.beforeEach(async ({ page }) => {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("button", { name: READER_MORE })).toBeVisible();
});

async function openJump(page: Page): Promise<Locator> {
  await pressControl(page.getByRole("button", { name: READER_MORE }), "tap");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await settle(menu);
  await menu.getByRole("menuitem", { name: "Jump to page" }).tap();
  return page.getByRole("dialog", { name: "Jump to page" });
}

async function openBooks(
  page: Page,
  role: (typeof HELD)[number]["role"],
): Promise<Locator> {
  await page.getByRole("button", { name: "Jump to a book" }).first().tap();
  const books = page.getByRole(role, { name: "Jump to a book" });
  await expect(books).toBeVisible();
  await settle(books);
  return books;
}

for (const { held, size, role } of HELD) {
  test.describe(`an iPad ${held}`, () => {
    test.use({ viewport: size, screen: size });

    test("ends a book with everything in one column in the middle", async ({
      page,
    }) => {
      await page.keyboard.press("End");
      await turnToUpNext(page);

      const title = await boxOf(upNext(page));
      const next = await boxOf(page.getByRole("link", { name: /^Read / }));

      expect(
        Math.abs(title.x + title.width / 2 - size.width / 2),
      ).toBeLessThanOrEqual(CLOSE_PX);
      expect(
        Math.abs(next.x + next.width / 2 - size.width / 2),
      ).toBeLessThanOrEqual(CLOSE_PX);
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("keeps Back where the reader has it at the end of a book", async ({
      page,
    }) => {
      const back = page.getByRole("link", { name: /^Back to / }).first();
      const before = await boxOf(back);
      await page.keyboard.press("End");
      await turnToUpNext(page);
      await settle(page.getByRole("main"));

      const after = await boxOf(
        page.getByRole("navigation").getByRole("link", { name: /^Back to / }),
      );

      expect(after).toEqual(before);
    });

    test("asks for a page in an alert and hands the focus back on Cancel", async ({
      page,
    }) => {
      const alert = await openJump(page);
      await expect(alert).toHaveAttribute("data-theme", "dark");
      expect(await accessibilityViolations(page)).toEqual([]);
      const cancel = await boxOf(alert.getByRole("button", { name: "Cancel" }));
      const jump = await boxOf(alert.getByRole("button", { name: "Jump" }));
      expect(cancel.width).toBe(jump.width);
      expect(cancel.y).toBe(jump.y);

      await alert.getByRole("button", { name: "Cancel" }).tap();

      await expect(alert).toBeHidden();
      await expect(
        page.getByRole("button", { name: READER_MORE }),
      ).toBeFocused();
    });

    test("lists the books on a plate and hands the focus back on Done", async ({
      page,
    }) => {
      const books = await openBooks(page, role);
      expect(await accessibilityViolations(page)).toEqual([]);
      const done = books.getByRole("button", { name: "Done", exact: true });
      await done.focus();
      await page.keyboard.press("Enter");

      await expect(books).toBeHidden();
      await expect(
        page.getByRole("button", { name: "Jump to a book" }).first(),
      ).toBeFocused();
    });
  });
}
