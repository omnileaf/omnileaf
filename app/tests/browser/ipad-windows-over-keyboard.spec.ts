import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { showKeyboard } from "./ios-keyboard.ts";
import { openJump } from "./jump-to-page.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  readerBackend,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";

const IPAD_SCREEN = { width: 820, height: 1180 };
const NARROW_WINDOW = { width: 500, height: 1180 };
const LOW_WINDOW = { width: 700, height: 500 };
const KEYBOARD = 335;
const LOW_KEYBOARD = 200;
const GAP = 12;

/** Every box a sheet or dialog holds, with the room it gives them. */
function layoutOf(sheet: Locator): Promise<readonly unknown[]> {
  return sheet.evaluate((element) =>
    [element, ...element.querySelectorAll("input, textarea, button")].map(
      (part) => {
        const { x, y, width, height } = part.getBoundingClientRect();
        return [x, y, width, height, part.clientHeight];
      },
    ),
  );
}

async function openDetails(page: Page): Promise<Locator> {
  await serveSampleArt(page);
  await page.goto(`/series/${sampleSeriesId(4)}`);
  await page
    .getByRole("button", { name: /^More for /u })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Edit details…" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit details" });
  await expect(sheet.getByRole("textbox", { name: "Title" })).toBeVisible();
  await settle(sheet);
  return sheet;
}

testOnlyInItsWebview("ios");
test.use({ backend: sampleLibraryOn("ios"), screen: IPAD_SCREEN });

for (const { window, viewport, keyboard } of [
  { window: "a narrow window", viewport: NARROW_WINDOW, keyboard: KEYBOARD },
  { window: "a low window", viewport: LOW_WINDOW, keyboard: LOW_KEYBOARD },
]) {
  test.describe(`${window} on an iPad`, () => {
    test.use({ viewport });

    test("leaves Edit details as it is for the keyboard, whose web view scrolls to the field", async ({
      page,
    }) => {
      const sheet = await openDetails(page);
      await sheet.getByRole("textbox", { name: "Title" }).click();
      const before = await layoutOf(sheet);

      await showKeyboard(page, keyboard);
      await settle(sheet);

      expect(await layoutOf(sheet)).toEqual(before);
    });

    test("leaves the question for a person as it is for the keyboard", async ({
      page,
    }) => {
      const sheet = await openDetails(page);
      await sheet.getByRole("button", { name: "Add a person" }).click();
      const question = page.getByRole("dialog", { name: "Add a person" });
      await question.getByRole("textbox", { name: "Name" }).click();
      await settle(question);
      const before = await layoutOf(question);

      await showKeyboard(page, keyboard);
      await settle(question);

      expect(await layoutOf(question)).toEqual(before);
    });
  });
}

test.describe("a narrow window on an iPad", () => {
  test.use({ viewport: NARROW_WINDOW });

  for (const { where, open } of [
    {
      where: "Search",
      open: (page: Page) => page.goto("/search"),
    },
    {
      where: "History",
      open: async (page: Page) => {
        await page.goto("/history");
        await page.getByRole("button", { name: "Search History" }).click();
      },
    },
  ]) {
    test(`keeps the field of ${where} over the keyboard`, async ({ page }) => {
      await serveSampleArt(page);
      await open(page);
      const field = page.getByRole("searchbox").locator("..");
      await expect(field).toBeVisible();

      await showKeyboard(page, KEYBOARD);

      await expect
        .poll(async () => {
          const { y, height } = await boxOf(field);
          return NARROW_WINDOW.height - (y + height);
        })
        .toBe(KEYBOARD + GAP);
    });
  }
});

test.describe("the reader in a low and narrow window on an iPad", () => {
  const LOW_AND_NARROW = { width: 560, height: 400 };
  test.use({
    viewport: LOW_AND_NARROW,
    backend: {
      ...readerBackend({
        ...DEFAULT_BACKEND,
        appInfo: () => fakeAppInfo("ios"),
      }),
      openBook: () => readerBook(NOT_STARTED),
    },
  });

  test("keeps the whole question for a page over the keyboard", async ({
    page,
  }) => {
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await waitForTheBook(page);
    const question = await openJump(page);

    await showKeyboard(page, LOW_KEYBOARD);

    const jump = question.getByRole("button", { name: "Jump", exact: true });
    await expect
      .poll(async () => {
        const { y, height } = await boxOf(jump);
        return y + height;
      })
      .toBeLessThan(LOW_AND_NARROW.height - LOW_KEYBOARD);
  });
});
