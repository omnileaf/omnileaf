import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxesOverlap,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  PAGE_COUNT,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

const SHORT_WINDOW = { width: 800, height: 390 };
const RESUME_NOTICE_KEY = "omnileaf.readerHints.resumeNotice";

const ON_PAGE_14 = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;

test.use({
  backend: {
    ...readerBackend(DEFAULT_BACKEND),
    openBook: () => readerBook(ON_PAGE_14),
  },
});

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function guide(page: Page): Locator {
  return page.getByRole("note", { name: /to turn pages$/ });
}

function resumeNotice(page: Page): Locator {
  return page
    .getByRole("region", { name: "Notifications F6" })
    .getByRole("listitem")
    .filter({ hasText: "Back on page 14" });
}

async function openGuideSettings(
  page: Page,
  platform: Platform | undefined,
): Promise<void> {
  await page.goto(
    platform === "ios" ? "/settings/reading/tap-zones" : "/settings/reading",
  );
}

function setting(page: Page, name: string): Locator {
  return page.getByRole("switch", { name });
}

test.describe("the tap guide", { tag: "@native" }, () => {
  test.use({ hasSeenReaderGuide: false });

  test("is on in Settings > Reader until turned off, and then a new book opens without it", async ({
    page,
    platform,
  }) => {
    await openGuideSettings(page, platform);
    await expect(setting(page, "Tap guide")).toBeChecked();

    await setting(page, "Tap guide").click();
    await openBook(page);

    await expect(guide(page)).toBeHidden();
  });

  test("plays once more from Replay the tap guide, even with the guide off", async ({
    page,
    platform,
  }) => {
    await openGuideSettings(page, platform);
    await setting(page, "Tap guide").click();
    await page.getByRole("button", { name: "Replay the tap guide" }).click();
    await expect(
      page
        .getByRole("region", { name: "Notifications F6" })
        .getByText("The guide will show the next time you open a book."),
    ).toBeVisible();

    await openBook(page);
    await expect(guide(page)).toBeVisible();
    await guide(page).getByRole("button", { name: "Got it" }).click();
    await page.reload();

    await expect(
      page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
    ).toBeAttached();
    await expect(guide(page)).toBeHidden();
  });
});

test.describe("the tap guide under a notice", { tag: "@native" }, () => {
  test.use({ hasSeenReaderGuide: false });

  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform === "android", "Android opens a book quietly");
    await page.addInitScript((key) => {
      localStorage.setItem(key, "on");
    }, RESUME_NOTICE_KEY);
  });

  test("closes from Got it once the resume notice has come to rest", async ({
    page,
  }) => {
    await openBook(page);
    await expect(resumeNotice(page)).toBeVisible();
    await settle(resumeNotice(page));

    expect(
      boxesOverlap(await boxOf(guide(page)), await boxOf(resumeNotice(page))),
    ).toBe(false);
    await guide(page).getByRole("button", { name: "Got it" }).click();

    await expect(guide(page)).toBeHidden();
  });

  test("keeps Got it and the whole notice in reach in a short window", async ({
    page,
  }) => {
    await page.setViewportSize(SHORT_WINDOW);
    await openBook(page);
    await expect(resumeNotice(page)).toBeVisible();
    await settle(resumeNotice(page));

    expect((await boxOf(resumeNotice(page))).y).toBeGreaterThanOrEqual(0);
    await guide(page).getByRole("button", { name: "Got it" }).click();

    await expect(guide(page)).toBeHidden();
  });
});

test.describe("the resume notice on Android", { tag: "@native" }, () => {
  test.use({ platform: "android" });

  test("never shows, even when it was turned on before", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.readerHints.resumeNotice", "on");
    });

    await openBook(page);

    await expect(
      page.getByRole("img", { name: "Page 14", exact: true }),
    ).toBeVisible();
    await expect(resumeNotice(page)).toHaveCount(0);
  });
});

async function recordStatusLine(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heardStatus: heard });
    new MutationObserver(() => {
      const line = document.querySelector("main > p[role='status']");
      if (line !== null && heard.at(-1) !== line.textContent) {
        heard.push(line.textContent);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

function heardStatus(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as { heardStatus: string[] }).heardStatus,
  );
}

const SAVED_PAGE_LINE = `Page 14 of ${String(PAGE_COUNT)}`;

test.describe("the page line", { tag: "@native" }, () => {
  test("speaks the saved page once a book opens on Android", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "only Android drops the resume notice");
    await recordStatusLine(page);

    await openBook(page);

    await expect.poll(() => heardStatus(page)).toEqual(["", SAVED_PAGE_LINE]);
  });

  test("holds the saved page from the start elsewhere", async ({
    page,
    platform,
  }) => {
    test.skip(platform === "android", "Android speaks it once the book opens");
    await recordStatusLine(page);

    await openBook(page);

    await expect(
      page.getByRole("img", { name: "Page 14", exact: true }),
    ).toBeVisible();
    expect((await heardStatus(page))[0]).toBe(SAVED_PAGE_LINE);
  });
});

test.describe("the resume notice", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(
      platform === "android",
      "Android opens a book quietly and has no resume notice setting",
    );
  });

  test("says where a book opened once it is turned on", async ({ page }) => {
    await page.goto("/settings/reading");
    const resume = setting(page, "Show the resume notice");
    await resume.setChecked(true);
    await expect(resume).toBeChecked();

    await openBook(page);

    await expect(resumeNotice(page)).toBeVisible();
  });

  test("opens a book quietly once it is turned off", async ({ page }) => {
    await page.goto("/settings/reading");
    const resume = setting(page, "Show the resume notice");
    await resume.setChecked(false);
    await expect(resume).not.toBeChecked();

    await openBook(page);

    await expect(
      page.getByRole("img", { name: "Page 14", exact: true }),
    ).toBeVisible();
    await expect(resumeNotice(page)).toHaveCount(0);
  });
});
