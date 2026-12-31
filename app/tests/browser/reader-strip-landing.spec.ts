import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import { jump } from "./jump-to-page.ts";
import {
  AS_ANDROID_SERVES,
  BOOK_ID,
  BOOK_SERIES_ID,
  holdControls,
  markStripSeen,
  READER_MORE,
  servePages,
  tallStripBook,
} from "./reader-book.ts";

const BOOK_PAGES = 200;
const LANDING_PAGE = 100;
const PAGES_READ_AHEAD = 3;
const SCROLL_PX = 40;
const SHOWN_BY_ROUNDING_PX = 1;
const FRAMES_WATCHED = 90;

/** Every page asked for, answered at once until `hold`, then only once let go of. */
class HeldPages {
  asked: number[] = [];
  #isHolding = false;
  readonly #held = new Map<number, () => void>();

  hold(): void {
    this.asked = [];
    this.#isHolding = true;
  }

  letGoOf(index: number): void {
    this.#held.get(index)?.();
    this.#held.delete(index);
  }

  letGo(): void {
    this.#isHolding = false;
    for (const answer of this.#held.values()) {
      answer();
    }
    this.#held.clear();
  }

  async answer(index: number): Promise<void> {
    this.asked.push(index);
    if (this.#isHolding) {
      await new Promise<void>((answered) => {
        this.#held.set(index, answered);
      });
    }
  }

  inOrder(): number[] {
    return this.asked.toSorted((one, other) => one - other);
  }
}

async function openStrip(page: Page, pages: HeldPages): Promise<void> {
  await markStripSeen(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
  });
  await servePages(page, (_, index) => pages.answer(index), AS_ANDROID_SERVES);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-strip]")).toBeVisible();
}

function pagesOnScreen(page: Page): Promise<number[]> {
  return page.locator("[data-strip]").evaluate((strip, hair) => {
    const view = strip.getBoundingClientRect();
    return [...strip.querySelectorAll('img[alt^="Page "]')].flatMap(
      (image, index) => {
        const box = image.getBoundingClientRect();
        return box.bottom > view.top + hair && box.top < view.bottom - hair
          ? [index]
          : [];
      },
    );
  }, SHOWN_BY_ROUNDING_PX);
}

async function expectScreenAskedForAlone(
  page: Page,
  pages: HeldPages,
): Promise<void> {
  await expect.poll(() => pages.asked.length).toBeGreaterThan(0);
  await framesPassed(page);
  await framesPassed(page);
  expect(pages.inOrder()).toEqual(await pagesOnScreen(page));
}

async function expectReadAhead(page: Page, pages: HeldPages): Promise<void> {
  await expect
    .poll(async () => {
      const onScreen = await pagesOnScreen(page);
      return pages.asked.includes(Math.max(...onScreen) + PAGES_READ_AHEAD);
    })
    .toBe(true);
}

function pictureOf(page: Page, number: number): Locator {
  return page.locator(`[data-strip] img[alt="Page ${String(number)}"]`);
}

function isDrawn(page: Page, number: number): Promise<boolean> {
  return pictureOf(page, number).evaluate(
    (image) => image instanceof HTMLImageElement && image.naturalWidth > 0,
  );
}

function heightOf(page: Page, number: number): Promise<number> {
  return pictureOf(page, number).evaluate((image) => image.clientHeight);
}

function topsOverFrames(page: Page, number: number): Promise<number[]> {
  return pictureOf(page, number).evaluate(async (image, frames) => {
    const tops = new Set<number>();
    for (let frame = 0; frame < frames; frame += 1) {
      await new Promise(requestAnimationFrame);
      tops.add(Math.round(image.getBoundingClientRect().top));
    }
    return [...tops];
  }, FRAMES_WATCHED);
}

async function pressSlider(
  page: Page,
  platform: Platform | undefined,
): Promise<void> {
  await holdControls(page.getByRole("button", { name: READER_MORE }));
  const track = await boxOf(
    platform === "android" || platform === "ios"
      ? page.locator("[data-scrubber]")
      : page.getByRole("slider", { name: "Page" }),
  );
  await page.mouse.click(track.x + track.width / 2, track.y + track.height / 2);
}

test.describe("a long strip that jumps", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => tallStripBook(null, BOOK_PAGES),
    },
  });

  for (const { by, go } of [
    {
      by: "the page number",
      go: (page: Page): Promise<void> => jump(page, String(LANDING_PAGE)),
    },
    { by: "the page slider", go: pressSlider },
  ]) {
    test(`asks for the page it lands on by ${by} before any beside it`, async ({
      page,
      platform,
    }) => {
      const pages = new HeldPages();
      await openStrip(page, pages);
      await expectReadAhead(page, pages);

      pages.hold();
      await go(page, platform);

      await expectScreenAskedForAlone(page, pages);
      pages.letGo();
      await expectReadAhead(page, pages);
    });
  }

  test("reads ahead at once when a scroll follows the jump before its page has come", async ({
    page,
  }) => {
    const pages = new HeldPages();
    await openStrip(page, pages);
    await expectReadAhead(page, pages);
    pages.hold();
    await jump(page, String(LANDING_PAGE));
    await expectScreenAskedForAlone(page, pages);

    await page.locator("[data-strip]").evaluate((strip, by) => {
      strip.scrollTop += by;
    }, SCROLL_PX);

    await expect
      .poll(async () =>
        pages.asked.includes(Math.max(...(await pagesOnScreen(page))) + 1),
      )
      .toBe(true);
    pages.letGo();
  });
});

test.describe("a long strip opened where reading stopped", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => ({
        ...tallStripBook(null, BOOK_PAGES),
        reading: { state: "started", page: LANDING_PAGE },
        startPage: LANDING_PAGE - 1,
      }),
    },
  });

  test("asks for the page it opens on before any beside it", async ({
    page,
  }) => {
    const pages = new HeldPages();
    pages.hold();

    await openStrip(page, pages);

    await expectScreenAskedForAlone(page, pages);
    pages.letGo();
    await expectReadAhead(page, pages);
  });
});

test.describe("a long strip of pages of no recorded size", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => {
        const book = tallStripBook(null, BOOK_PAGES);
        return {
          ...book,
          pages: book.pages.map((page) => ({ ...page, size: null })),
        };
      },
    },
  });

  test("keeps its place while the pages around the one jumped to take their own heights", async ({
    page,
  }) => {
    const pages = new HeldPages();
    await openStrip(page, pages);
    await expectReadAhead(page, pages);
    pages.hold();
    await jump(page, String(LANDING_PAGE));
    await expect.poll(() => pages.asked).toContain(LANDING_PAGE - 1);
    pages.letGoOf(LANDING_PAGE - 1);
    await expect.poll(() => isDrawn(page, LANDING_PAGE)).toBe(true);
    const above = await heightOf(page, LANDING_PAGE - 1);
    const tops = topsOverFrames(page, LANDING_PAGE);

    pages.letGo();

    await expect
      .poll(() => heightOf(page, LANDING_PAGE - 1))
      .toBeLessThan(above);
    expect(await tops).toHaveLength(1);
  });
});
