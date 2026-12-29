import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  PAGE_COUNT,
  readerBackend,
  readerBook,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";

const PHONE = { width: 390, height: 844 };
const SMALL_PHONES = [
  { width: 320, height: 568 },
  { width: 568, height: 320 },
];
const LARGE_BUTTON = 50;
const CARD_RADIUS = "26px";
const CARD_LIFT = 16;
const PAGE_CENTRE = 0.5;
const STRIP_FOUND_KEY = `omnileaf.stripFound.${BOOK_SERIES_ID}`;
const ON_IPHONE = {
  ...DEFAULT_BACKEND,
  appInfo: () => fakeAppInfo("ios"),
};
testOnlyInItsWebview("ios");

test.use({ platform: "ios", viewport: PHONE });

function largeText(page: Page, scale: number): Promise<void> {
  return page.evaluate((value) => {
    document.documentElement.style.setProperty("--text-scale", String(value));
  }, scale);
}

function insideTheScreen(page: Page, locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return (
      box.top >= 0 &&
      box.left >= 0 &&
      box.right <= window.innerWidth &&
      box.bottom <= window.innerHeight
    );
  });
}

function linesOf(button: Locator): Promise<number> {
  return button.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set([...range.getClientRects()].map(({ top }) => top)).size;
  });
}

test.describe(
  "the note of a long strip on an iPhone",
  { tag: "@native" },
  () => {
    test.use({ backend: tallStripBackend(ON_IPHONE) });

    function note(page: Page): Locator {
      return page.getByRole("note", { name: "Opened as a long strip" });
    }

    async function openStrip(page: Page): Promise<void> {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await expect(note(page)).toBeVisible();
    }

    test("stands at the foot as a round card with two round buttons of one width", async ({
      page,
    }) => {
      await openStrip(page);
      const card = await boxOf(note(page));
      const change = await boxOf(
        note(page).getByRole("button", { name: "Change" }),
      );
      const done = await boxOf(
        note(page).getByRole("button", { name: "Got it" }),
      );

      await expect(note(page)).toHaveCSS("border-top-left-radius", CARD_RADIUS);
      await expect(note(page).locator("svg, [data-icon]")).toHaveCount(0);
      expect(PHONE.height - card.y - card.height).toBeCloseTo(CARD_LIFT, 0);
      expect(change.y).toBe(done.y);
      expect(change.width).toBeCloseTo(done.width, 0);
      expect([change.height, done.height]).toEqual([
        LARGE_BUTTON,
        LARGE_BUTTON,
      ]);
      await expect(page.locator("[data-reader-resting-count]")).toHaveCount(0);
    });

    test("keeps its title and both buttons whole on a small iPhone at 200% text", async ({
      page,
    }) => {
      await openStrip(page);
      await largeText(page, 2);
      for (const size of SMALL_PHONES) {
        await page.setViewportSize(size);
        const parts = [
          note(page).getByRole("heading"),
          note(page).getByRole("button", { name: "Change" }),
          note(page).getByRole("button", { name: "Got it" }),
        ];

        for (const part of parts) {
          await expect.poll(() => insideTheScreen(page, part)).toBe(true);
        }
        for (const button of parts.slice(1)) {
          expect(await linesOf(button)).toBe(1);
        }
      }
    });

    test("keeps the names of the zones clear of the card on a small iPhone", async ({
      page,
    }) => {
      await page.addInitScript((key) => {
        localStorage.setItem(key, "seen");
      }, STRIP_FOUND_KEY);
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      const guide = page.getByRole("note", { name: "Tap to scroll" });
      await expect(guide).toBeVisible();
      for (const scale of [1, 1.3, 2]) {
        await largeText(page, scale);
        for (const size of SMALL_PHONES) {
          await page.setViewportSize(size);
          const names = page.locator("[data-zone-name]");
          await expect(names).toHaveText(["Scroll up", "Show the controls"]);
          const card = await boxOf(guide);
          for (const name of await names.all()) {
            const { y, height } = await boxOf(name);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y + height).toBeLessThanOrEqual(card.y);
          }
          expect(
            await insideTheScreen(
              page,
              guide.getByRole("button", { name: "Got it" }),
            ),
          ).toBe(true);
        }
      }
    });
  },
);

test.describe("a page that won't show on an iPhone", { tag: "@native" }, () => {
  test.use({ backend: readerBackend(ON_IPHONE) });

  async function openFailing(page: Page): Promise<void> {
    await servePages(page, async (route, index) => {
      if (index === 0) {
        await route.abort();
        await new Promise(() => undefined);
      }
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect(problem(page)).toBeVisible();
  }

  function problem(page: Page): Locator {
    return page.getByRole("region", { name: "This page couldn’t be shown." });
  }

  test("puts Next page over Try again, as two round buttons of one width", async ({
    page,
  }) => {
    await openFailing(page);
    const next = await boxOf(
      problem(page).getByRole("button", { name: "Next page" }),
    );
    const again = await boxOf(
      problem(page).getByRole("button", { name: "Try again" }),
    );

    expect(next.y + next.height).toBeLessThan(again.y);
    expect([next.x, next.width]).toEqual([again.x, again.width]);
    expect([next.height, again.height]).toEqual([LARGE_BUTTON, LARGE_BUTTON]);
  });

  test("keeps both buttons on a small iPhone at 200% text, and its words scroll", async ({
    page,
  }) => {
    await openFailing(page);
    await largeText(page, 2);
    for (const size of SMALL_PHONES) {
      await page.setViewportSize(size);
      for (const name of ["Next page", "Try again"]) {
        await expect
          .poll(() =>
            insideTheScreen(page, problem(page).getByRole("button", { name })),
          )
          .toBe(true);
      }
      const words = problem(page).getByRole("status");
      await expect
        .poll(() =>
          words.evaluate((element) => {
            element.scrollTop = element.scrollHeight;
            return element.scrollTop;
          }),
        )
        .toBeGreaterThan(0);
    }
  });

  test("shows the controls from a tap on words that scroll", async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "a finger taps the page");
    await openFailing(page);
    await largeText(page, 2);
    const small = { width: 320, height: 568 };
    await page.setViewportSize(small);
    const bar = page.locator("main > header");
    await expect(bar).toHaveCSS("opacity", "0", { timeout: 15_000 });
    const words = await boxOf(problem(page).getByRole("status"));

    await page.touchscreen.tap(
      small.width * PAGE_CENTRE,
      words.y + words.height * PAGE_CENTRE,
    );

    await expect(bar).toHaveCSS("opacity", "1");
  });
});

test.describe("a slow page on an iPhone", { tag: "@native" }, () => {
  test.use({ backend: readerBackend(ON_IPHONE) });

  test("turns the system's activity indicator over the page's number", async ({
    page,
  }) => {
    await servePages(page, async (_route, index) => {
      if (index === 0) {
        await new Promise(() => undefined);
      }
    });
    await page.goto(`/read/${BOOK_ID}`);

    await expect(page.getByText("Loading page 1")).toBeVisible();
    await expect(
      page.locator("[data-slot='activity-indicator'] rect"),
    ).toHaveCount(8);
  });
});

test.describe("a damaged book on an iPhone", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...readerBackend(ON_IPHONE),
      openBook: () => ({
        ...readerBook(NOT_STARTED),
        damage: { promisedPages: PAGE_COUNT + 6, cause: "archiveEndsEarly" },
      }),
    },
  });

  test("says what is missing in a round warning card", async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);
    const alert = page.getByRole("alert");

    await expect(alert).toHaveCSS("border-top-left-radius", CARD_RADIUS);
    await expect(alert).toHaveCSS(
      "background-color",
      await tokenColour(page, "--warning-soft", "dark"),
    );
  });
});

test.describe(
  "a book opened from outside the library on an iPhone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...ON_IPHONE,
        openBook: () => ({ ...readerBook(NOT_STARTED), isInLibrary: false }),
      },
    });

    test("leaves the way back in reach over its banner", async ({ page }) => {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      const banner = page
        .getByRole("status")
        .filter({ hasText: "Opened from Files" });
      const back = page
        .locator("main > header")
        .getByRole("link", { name: "Back to the library" });
      await expect(banner).toBeVisible();

      for (const scale of [1, 2]) {
        await largeText(page, scale);
        const bar = await boxOf(page.locator("main > header"));
        const link = await boxOf(back);
        const { y } = await boxOf(banner);
        expect(y).toBeGreaterThanOrEqual(bar.y + bar.height);
        expect(y).toBeGreaterThanOrEqual(link.y + link.height);
      }
    });
  },
);
