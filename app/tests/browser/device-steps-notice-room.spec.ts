import type { Locator, Page } from "@playwright/test";

import type { StorageUse } from "../../src/lib/ipc/bindings.ts";
import { scrollPage } from "../app/scroll-page.ts";
import { Session } from "../app/webdriver.ts";
import {
  appPageShown,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID } from "./series-shelf.ts";

const SMALL_PHONE = { width: 320, height: 640 };
const NOTICE_WAIT_MS = 15_000;
const LOW: StorageUse = {
  omnileafBytes: 1_440_000_000,
  cachedPagesBytes: 1_200_000_000,
  coversBytes: 210_000_000,
  freeBytes: 1_100_000_000,
  totalBytes: 128_000_000_000,
  isLow: true,
};
const BOOKS = {
  element: `document.querySelector("ul[aria-label='Volumes']")`,
  block: "start",
  tapped: "a[data-book-link]",
  what: "the books in view",
} as const;
const TITLE = {
  element: `document.querySelector("main h1")`,
  block: "center",
  what: "the page's title",
} as const;

/** A device test's session on this page, where the driver would run each script as the body of a function. */
function sessionOn(page: Page): Session {
  return Object.assign(Object.create(Session.prototype) as Session, {
    run: (script: string) => page.evaluate<unknown>(`(() => { ${script} })()`),
    page: () => Promise.resolve({ url: page.url(), title: "", text: "" }),
  });
}

function notice(page: Page): Locator {
  return page.locator("[data-sonner-toast]");
}

async function dismissTheNotice(page: Page): Promise<void> {
  await notice(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.locator("main [data-notice-room]")).toHaveCSS(
    "height",
    "0px",
  );
  await framesPassed(page);
}

const LAST_ROW = {
  element: `[...document.querySelectorAll("main a")].at(-1) ?? null`,
  block: "center",
  what: "the last row",
} as const;
const SHELF = { name: "Shelf", location: "/media/Shelf" };
const ADDED = {
  name: SHELF.name,
  series: 1,
  books: 7,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

function middleOf({ y, height }: { y: number; height: number }): number {
  return y + height / 2;
}

test.describe(
  "a device test scrolling a page under a notice",
  { tag: "@native" },
  () => {
    test.use({
      viewport: SMALL_PHONE,
      backend: {
        ...new SectionShelf(volumes(1, 2, 3)).backend(),
        checkStorage: () => LOW,
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
    });

    /** Where a tap in the middle of something would land, and whether it still would once the notice has left. */
    async function expectTapsToLandOn(
      page: Page,
      target: Locator,
    ): Promise<void> {
      await framesPassed(page);
      const tap = middleOf(await boxOf(target));
      expect(tap).toBeLessThan((await boxOf(notice(page))).y);

      await dismissTheNotice(page);

      const { y, height } = await boxOf(target);
      expect(tap).toBeGreaterThan(y);
      expect(tap).toBeLessThan(y + height);
    }

    for (const { name, part, find } of [
      {
        name: "a volume",
        part: BOOKS,
        find: (page: Page) => page.locator("a[data-book-link]").first(),
      },
      {
        name: "the title",
        part: TITLE,
        find: (page: Page) => page.getByRole("heading", { level: 1 }),
      },
    ]) {
      test(`puts ${name} where a tap lands on it, whether the notice stays or leaves`, async ({
        page,
      }) => {
        await page.goto(`/series/${SERIES_ID}`);
        await appPageShown(page);
        await expect(notice(page)).toBeVisible({ timeout: NOTICE_WAIT_MS });
        await settle(notice(page));

        await scrollPage(sessionOn(page), part);

        await expectTapsToLandOn(page, find(page));
      });
    }

    test.describe("on the page's last row", () => {
      test.use({ backend: DEFAULT_BACKEND });

      test("scrolls it clear of a notice of one line", async ({ page }) => {
        await page.goto("/settings");
        await appPageShown(page);
        for (const [revision, step] of [
          { kind: "queued" },
          { kind: "finished", result: ADDED },
        ].entries()) {
          await emitFakeEvent(page, "folder-scan-changed", {
            scan: 1,
            revision,
            task: { kind: "importing", beingAdded: SHELF, folder: null, step },
          });
        }
        await notice(page).getByRole("button", { name: "Dismiss" }).focus();
        await settle(notice(page));

        await scrollPage(sessionOn(page), LAST_ROW);

        await expectTapsToLandOn(
          page,
          page.getByRole("main").getByRole("link").last(),
        );
      });
    });
  },
);
