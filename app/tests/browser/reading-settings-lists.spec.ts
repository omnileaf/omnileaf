import type { Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import {
  BOOK_ID,
  openLongStrip,
  pressControl,
  readerBackend,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import {
  type ReadingSettingsTab,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";
import { devToolsFinger } from "./touch-finger.ts";

const SETTINGS = "omnileaf.readerSettings.";

interface List {
  readonly tab: ReadingSettingsTab;
  readonly name: string;
  readonly option: string | RegExp;
  readonly key: string;
  /** The button that keeps a choice the page only previews. */
  readonly keepsWith?: string;
}

const BOOKS: readonly {
  readonly name: string;
  readonly backend: ReturnType<typeof readerBackend>;
  readonly open: (page: Page) => Promise<void>;
  readonly lists: readonly List[];
}[] = [
  {
    name: "a book in pages",
    backend: readerBackend(DEFAULT_BACKEND),
    open: async (page) => {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await expect(page.locator("main > header")).toBeAttached();
    },
    lists: [
      { tab: "Page", name: "Page layout", option: "Two pages", key: "layout" },
      { tab: "Page", name: "Fit page to", option: "Height", key: "fit" },
      {
        tab: "Page",
        name: "Page filter",
        option: "Sepia",
        key: "pageFilter",
        keepsWith: "Apply filter",
      },
      {
        tab: "Controls",
        name: "Controls",
        option: "Match the app",
        key: "controls",
      },
      { tab: "Controls", name: "Tap zones", option: "Off", key: "tapZones" },
      { tab: "Controls", name: "Page turn", option: /^Slow/, key: "pageTurn" },
    ],
  },
  {
    name: "a long strip",
    backend: tallStripBackend(DEFAULT_BACKEND),
    open: openLongStrip,
    lists: [
      {
        tab: "Controls",
        name: "Tap to scroll",
        option: "Off",
        key: "tapToScroll",
      },
    ],
  },
];

/** Every setting kept for this reader, by its name. */
function kept(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate((prefix) => {
    const looks = Object.entries(localStorage).filter(
      ([key]) => key.startsWith(prefix) && !key.includes(".scope."),
    );
    return Object.assign(
      {},
      ...looks.map(([, look]) => JSON.parse(String(look)) as object),
    ) as Record<string, unknown>;
  }, SETTINGS);
}

for (const { name: book, backend, open, lists } of BOOKS) {
  test.describe(
    `a quick tap in a list of the settings for ${book}`,
    { tag: "@native" },
    () => {
      test.skip(
        ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
        "touches from DevTools",
      );
      test.use({ backend });

      for (const { tab, name, option, key, keepsWith } of lists) {
        test(`changes ${name} and nothing else`, async ({ page }) => {
          await open(page);
          await pressControl(
            page.getByRole("button", { name: "Reading settings", exact: true }),
          );
          await showReadingSettingsTab(page, tab);
          const sheet = page.getByRole("dialog", { name: "Reading settings" });
          const before = await kept(page);
          await sheet.getByRole("combobox", { name, exact: true }).tap();
          await settle(page.getByRole("listbox"));
          const { x, y, width, height } = await boxOf(
            page.getByRole("option", { name: option }),
          );

          const finger = await devToolsFinger(
            page,
            { x: x + width / 2, y: y + height / 2 },
            { steps: 1 },
          );
          await finger.release();
          await expect(page.getByRole("listbox")).toHaveCount(0);
          if (keepsWith !== undefined) {
            expect(await kept(page)).toEqual(before);
            await sheet.getByRole("button", { name: keepsWith }).tap();
          }

          await expect.poll(async () => (await kept(page))[key]).toBeDefined();
          const after = await kept(page);
          expect(after[key]).not.toEqual(before[key]);
          expect(after).toEqual({ ...before, [key]: after[key] });
        });
      }
    },
  );
}
