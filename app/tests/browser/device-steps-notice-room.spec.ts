import type { Locator, Page } from "@playwright/test";

import type { StorageUse } from "../../src/lib/ipc/bindings.ts";
import { scrollPage } from "../app/scroll-page.ts";
import { Session } from "../app/webdriver.ts";
import {
  appPageShown,
  boxOf,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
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
const SCROLL_TO_THE_BOOKS = `const books = document.querySelector("ul[aria-label='Volumes']");
if (books === null) { return false; }
books.scrollIntoView({ block: "start" });
return true;`;
const LOOK_AT_THE_TOP = "return true;";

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

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's snackbar");
      await page.goto(`/series/${SERIES_ID}`);
      await appPageShown(page);
      await expect(notice(page)).toBeVisible({ timeout: NOTICE_WAIT_MS });
      await settle(notice(page));
    });

    test("goes on to a volume only once it lies where it will stay", async ({
      page,
    }) => {
      const volume = page.locator("a[data-book-link]").first();
      const placeToClick = scrollPage(
        sessionOn(page),
        SCROLL_TO_THE_BOOKS,
        "the books in view",
      ).then(() => boxOf(volume));
      await expect(volume).toBeInViewport();
      await framesPassed(page);

      await dismissTheNotice(page);

      expect(await placeToClick).toEqual(await boxOf(volume));
    });

    test("goes on at once where the notice moves nothing as it leaves", async ({
      page,
    }) => {
      const title = page.getByRole("heading", { level: 1 });

      await scrollPage(sessionOn(page), LOOK_AT_THE_TOP, "the top of the page");
      const placeToClick = await boxOf(title);
      await expect(notice(page)).toBeVisible();
      await dismissTheNotice(page);

      expect(await boxOf(title)).toEqual(placeToClick);
    });
  },
);
