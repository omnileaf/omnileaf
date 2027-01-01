import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  readerBackend,
  readerBook,
  READER_MORE,
  servePages,
} from "./reader-book.ts";
import { textStart } from "./text-start.ts";

const HELD = [
  { held: "upright", size: { width: 834, height: 1194 }, role: "dialog" },
  {
    held: "on its side",
    size: { width: 1180, height: 820 },
    role: "complementary",
  },
] as const;
const SETTINGS = "Reading settings";

test.use({
  platform: "ios",
  hasTouch: true,
  isMobile: true,
  backend: {
    ...readerBackend(DEFAULT_BACKEND),
    appInfo: onPlatform("ios").backend.appInfo,
    openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [] }),
  },
});

testOnlyInItsWebview("ios");

test.beforeEach(async ({ page }) => {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.getByRole("button", { name: READER_MORE })).toBeVisible();
});

function opener(page: Page): Locator {
  return page.getByRole("button", { name: SETTINGS, exact: true });
}

for (const { held, size, role } of HELD) {
  test.describe(`a long language with the largest text on an iPad ${held}`, () => {
    test.use({ viewport: size, screen: size });

    for (const { opens, title } of [
      { opens: pseudo.reader_settings, title: pseudo.reader_settings },
      { opens: /Ĵûɱþ ţö á ƀööķ/u, title: pseudo.reader_jump_to_book },
    ]) {
      test(`keeps Done whole beside ${title}`, async ({ page }) => {
        await page.evaluate(() => {
          localStorage.setItem("omnileaf.language", "en-XA");
        });
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.reload();
        await page.getByRole("button", { name: opens }).first().tap();
        const panel = page
          .getByRole(role)
          .filter({ has: page.getByRole("heading", { name: title }) });
        await settle(panel);

        const done = await boxOf(
          panel.getByRole("button", { name: pseudo.reader_settings_done }),
        );
        const { x, width } = await boxOf(panel);

        expect(done.x + done.width).toBeLessThanOrEqual(x + width);
      });
    }
  });

  test.describe(`the reading settings on an iPad ${held}`, () => {
    test.use({ viewport: size, screen: size });

    async function openSettings(page: Page): Promise<Locator> {
      await opener(page).tap();
      const settings = page.getByRole(role, { name: SETTINGS });
      await expect(settings).toBeVisible();
      await settle(settings);
      return settings;
    }

    test("holds the bookmark notes in a tab of their own", async ({ page }) => {
      const settings = await openSettings(page);
      await expect(
        settings.getByRole("button", { name: "Bookmark notes" }),
      ).toHaveCount(0);

      await settings.getByRole("tab", { name: "Notes" }).tap();

      await expect(
        settings.getByRole("button", { name: "Add bookmark" }),
      ).toBeVisible();
    });

    test("offers a quiet Add bookmark as wide as its words", async ({
      page,
    }) => {
      const settings = await openSettings(page);
      await settings.getByRole("tab", { name: "Notes" }).tap();
      const add = settings.getByRole("button", { name: "Add bookmark" });
      const field = settings.getByRole("textbox");
      const [button, note] = await Promise.all([boxOf(add), boxOf(field)]);

      expect(button.x).toBeCloseTo(note.x, 0);
      expect(button.width).toBeLessThan(note.width / 2);
      await expect(add).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-secondary", "dark"),
      );
    });

    test("starts the line for no saved pages under its heading", async ({
      page,
    }) => {
      const settings = await openSettings(page);
      await settings.getByRole("tab", { name: "Notes" }).tap();

      const heading = await textStart(
        settings.getByRole("heading", { name: "Bookmarks in this volume" }),
      );
      const line = await textStart(
        settings.getByText("Your saved pages will appear here."),
      );

      expect(line).toBeCloseTo(heading, 0);
    });

    test("hands the focus back to its button after Done", async ({ page }) => {
      const settings = await openSettings(page);
      await settings.getByRole("button", { name: "Done", exact: true }).focus();
      await page.keyboard.press("Enter");

      await expect(settings).toBeHidden();
      await expect(opener(page)).toBeFocused();
    });

    test("moves between its tabs with the arrow keys", async ({ page }) => {
      const settings = await openSettings(page);
      await settings.getByRole("tab", { name: "Page" }).focus();
      await page.keyboard.press("ArrowRight");

      await expect(
        settings.getByRole("tab", { name: "Controls" }),
      ).toHaveAttribute("aria-selected", "true");
    });

    test("has no accessibility violations in any tab", async ({ page }) => {
      const settings = await openSettings(page);
      for (const tab of ["Page", "Controls", "Session", "Notes"]) {
        await settings.getByRole("tab", { name: tab }).tap();

        expect(await accessibilityViolations(page)).toEqual([]);
      }
    });
  });
}

test.describe("the page behind an iPad's upright settings", () => {
  test.use({ viewport: HELD[0].size, screen: HELD[0].size });

  test("shows whole above the sheet", async ({ page }) => {
    await opener(page).tap();
    const sheet = page.getByRole("dialog", { name: SETTINGS });
    await expect(sheet).toBeVisible();
    await settle(sheet);

    await expect
      .poll(async () => {
        const shown = await boxOf(page.locator("main img").first());
        return shown.y + shown.height;
      })
      .toBeLessThanOrEqual((await boxOf(sheet)).y);
  });
});

for (const { shownOn, size, role } of [
  {
    shownOn: "an iPhone",
    size: { width: 390, height: 844 },
    role: "dialog",
  },
  ...HELD.map(({ held, ...rest }) => ({ shownOn: `an iPad ${held}`, ...rest })),
] as const) {
  test.describe(`the header of the reading settings on ${shownOn}`, () => {
    test.use({ viewport: size, screen: size });

    test("stays as far above the tabs with the largest text", async ({
      page,
    }) => {
      await opener(page).tap();
      const settings = page.getByRole(role, { name: SETTINGS });
      await expect(settings).toBeVisible();
      await settle(settings);
      const gapUnderTitle = async (): Promise<number> => {
        const title = settings.getByRole("heading", { name: SETTINGS });
        const { y, height } = await boxOf(title);
        const padding = await title.evaluate((element) =>
          Number.parseFloat(getComputedStyle(element).paddingBlockEnd),
        );
        const tabs = await boxOf(settings.getByRole("tablist"));
        return tabs.y - (y + height - padding);
      };
      const usual = await gapUnderTitle();

      await page.evaluate((scale) => {
        document.documentElement.style.setProperty(
          "--text-scale",
          scale,
          "important",
        );
      }, String(LARGEST_TEXT_SCALE));
      await settle(settings);

      expect(usual).toBeGreaterThan(0);
      await expect.poll(gapUnderTitle).toBeCloseTo(usual, 0);
    });
  });
}
