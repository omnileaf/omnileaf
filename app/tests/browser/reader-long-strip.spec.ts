import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  onPlatform,
  test,
  settle,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_SERIES_ID,
  BOOK_ID,
  BOOK_TITLE,
  NEXT_BOOK,
  NOT_STARTED,
  PAGE_COUNT,
  pressControl,
  readerBackend,
  READER_MORE,
  readerBook,
  servePages,
  servePageSized,
  waitForTheBook,
  type WireOpening,
} from "./reader-book.ts";

const STRIP_WIDTH = 800;
const STRIP_HEIGHT = 2400;
const SCREEN_SHARE = 0.8;
const CLOSE_PX = 4;
const SHARE_CLOSE = 0.01;
const LANDSCAPE = { width: 844, height: 390 };
const PORTRAIT = { width: 390, height: 844 };
const PORTRAIT_OVER_KEYBOARD = { width: 390, height: 500 };
const SETTINGS_BESIDE_STRIP = { width: 900, height: 800 };
const SHORT_PAGE = { width: 800, height: 200 };
const TALLER_THAN_ITS_PLACEHOLDER = { width: 800, height: 6000 };
const STARTED_ON_14: WireOpening = {
  reading: { state: "started", page: 14 },
  startPage: 13,
};

function stripBackend(opening: WireOpening = NOT_STARTED): FakeBackend {
  return {
    ...readerBackend(DEFAULT_BACKEND, opening),
    openBook: () => {
      const book = readerBook(opening);
      return {
        ...book,
        pages: book.pages.map((page) => ({
          ...page,
          size: { width: STRIP_WIDTH, height: STRIP_HEIGHT },
        })),
      };
    },
  };
}

function strip(page: Page): Locator {
  return page.locator("[data-strip]");
}

function slider(page: Page): Locator {
  return page.getByRole("slider", { name: "Page" });
}

function stripPage(page: Page, number: number): Locator {
  return strip(page).getByRole("img", {
    name: `Page ${String(number)}`,
    exact: true,
  });
}

/** Waits for frames as well as the book, as a WebKit just started can stall for seconds after its first one, holding any scroll until the next. */
async function openStrip(
  page: Page,
  stored: Record<string, string> = {},
  serveOthers: () => Promise<void> = async () => {},
) {
  await page.addInitScript((entries) => {
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    localStorage.setItem("omnileaf.readerGuide.strip", "seen");
    localStorage.setItem(
      "omnileaf.stripFound.0190a3e4-0000-8000-8000-0000000000a1",
      "seen",
    );
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, value);
    }
  }, stored);
  await servePages(page);
  await serveOthers();
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await framesPassed(page);
}

async function scrollTopOf(page: Page): Promise<number> {
  return strip(page).evaluate((element) => element.scrollTop);
}

async function heightOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("not on screen");
  }
  return box.height;
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(slider(page)).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

test.describe("a book of tall pages", () => {
  test.use({ backend: stripBackend() });

  test("opens as a long strip, its pages edge to edge", async ({ page }) => {
    await openStrip(page);

    await expect(strip(page)).toBeVisible();
    const first = await stripPage(page, 1).boundingBox();
    const second = await stripPage(page, 2).boundingBox();
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    if (first !== null && second !== null) {
      expect(Math.abs(first.y + first.height - second.y)).toBeLessThan(1);
    }
  });

  test("says which page the middle of the screen is on as the strip scrolls", async ({
    page,
  }) => {
    await openStrip(page);
    const pageHeight = await heightOf(stripPage(page, 1));

    const middle = await strip(page).evaluate((element, height) => {
      element.scrollTop = height * 9.2;
      return element.scrollTop + element.clientHeight / 2;
    }, pageHeight);

    await expectOnPage(page, Math.floor(middle / pageHeight) + 1);
  });

  test("scrolls most of a screen down from the bottom of the screen and back up from the top", async ({
    page,
  }) => {
    await openStrip(page);
    const screen = await strip(page).evaluate(
      (element) => element.clientHeight,
    );

    await page.getByRole("button", { name: "Scroll down" }).click();
    await expect
      .poll(() => scrollTopOf(page))
      .toBeGreaterThan(screen * SCREEN_SHARE - CLOSE_PX);
    await page.getByRole("button", { name: "Scroll up" }).click();
    await expect.poll(() => scrollTopOf(page)).toBeLessThan(CLOSE_PX);
  });

  test("scrolls down with the down arrow", async ({ page }) => {
    await openStrip(page);

    await page.keyboard.press("ArrowDown");

    await expect.poll(() => scrollTopOf(page)).toBeGreaterThan(CLOSE_PX);
  });

  test("shows what's up next on scrolling on from the bottom of the strip", async ({
    page,
  }) => {
    await openStrip(page);
    await strip(page).evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expectOnPage(page, PAGE_COUNT);

    await page.keyboard.press("ArrowDown");

    await expect(
      page.getByRole("heading", { level: 2, name: `${BOOK_TITLE} finished` }),
    ).toBeVisible();
  });

  test("scrolls to a page chosen on the slider", async ({ page }) => {
    await openStrip(page);
    const pageHeight = await heightOf(stripPage(page, 1));
    await slider(page).focus();

    await page.keyboard.press("End");

    await expectOnPage(page, PAGE_COUNT);
    await expect
      .poll(() => scrollTopOf(page))
      .toBeGreaterThan(pageHeight * (PAGE_COUNT - 2));
  });

  test("leaves the page layout and direction out of its controls", async ({
    page,
  }) => {
    await openStrip(page);

    await expect(
      page.getByRole("group", { name: "Quick settings" }),
    ).toHaveCount(0);
  });

  test("pages through it once a direction is chosen for the series", async ({
    page,
  }) => {
    await openStrip(page, {
      [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight",
    });

    await expect(page.locator('img[alt="Page 1"]')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
  });

  test("blanks each page, naming it, in Screenshot mode", async ({ page }) => {
    await openStrip(page, {
      "omnileaf.screenshotMode": JSON.stringify({
        activity: { kind: "on" },
        options: {
          blankReaderPages: true,
          showLabel: true,
          turnOffAfterAnHour: false,
        },
      }),
    });

    await expect(
      strip(page).getByRole("img", {
        name: `Page 1 of ${String(PAGE_COUNT)}`,
      }),
    ).toBeVisible();
    await expect(strip(page).locator("img")).toHaveCount(0);
  });
});

test.describe("a long strip read before", () => {
  test.use({ backend: stripBackend(STARTED_ON_14) });

  test("opens at the top of the page reading reached", async ({ page }) => {
    await openStrip(page);
    const pageHeight = await heightOf(stripPage(page, 1));

    await expectOnPage(page, 14);
    await expect
      .poll(async () => Math.abs((await scrollTopOf(page)) - pageHeight * 13))
      .toBeLessThan(CLOSE_PX);
  });
});

test.describe("a long strip whose next book is slow to open", () => {
  test.use({
    backend: {
      ...stripBackend(),
      openBook: async (...opening) => {
        if (opening[0] === NEXT_BOOK.id) {
          await new Promise(() => undefined);
        }
        return stripBackend().openBook(...opening);
      },
    },
  });

  test("names the next book in the reader's heading while that book opens", async ({
    page,
  }) => {
    await openStrip(page);
    await strip(page).evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expectOnPage(page, PAGE_COUNT);
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("heading", { level: 2, name: `${BOOK_TITLE} finished` }),
    ).toBeVisible();

    await page.keyboard.press("ArrowDown");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      NEXT_BOOK.title,
    );
  });
});

test.describe("a long strip that changes size", () => {
  const shortBookPages = 5;
  let bookPages: number;
  let opening: WireOpening;
  let sizes: Map<number, typeof SHORT_PAGE | null>;
  let reports: string[];

  const recordingBackend = (base: FakeBackend): FakeBackend => ({
    ...readerBackend(base),
    openBook: () => {
      const book = readerBook(opening, bookPages);
      return {
        ...book,
        pages: book.pages.map((entry, index) => {
          const size = sizes.get(index);
          return size === undefined ? entry : { ...entry, size };
        }),
      };
    },
    readingRestored: (_id, index) => {
      reports.push(`restored ${String(index + 1)}`);
      return null;
    },
    pageShown: (_id, index) => {
      reports.push(`shown ${String(index + 1)}`);
      return null;
    },
  });

  test.use({
    reducedMotion: "reduce",
    backend: recordingBackend(DEFAULT_BACKEND),
  });

  test.beforeEach(() => {
    bookPages = shortBookPages;
    opening = NOT_STARTED;
    sizes = new Map();
    reports = [];
  });

  async function openAsStrip(
    page: Page,
    serveOthers?: () => Promise<void>,
    stored: Record<string, string> = {},
  ): Promise<void> {
    await openStrip(
      page,
      {
        [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
        ...stored,
      },
      serveOthers,
    );
    await expect.poll(() => reports).toHaveLength(1);
  }

  async function scrollPagesDown(page: Page, pages: number): Promise<void> {
    await strip(page).evaluate((element, down) => {
      const [first, second] = [...element.querySelectorAll("img")].map(
        (image) => image.getBoundingClientRect().top,
      );
      element.scrollTop = ((second ?? 0) - (first ?? 0)) * down;
    }, pages);
  }

  async function pagesAboveTop(page: Page): Promise<number> {
    return strip(page).evaluate((element) => {
      const { top } = element.getBoundingClientRect();
      const boxes = [...element.querySelectorAll("img")].map((image) =>
        image.getBoundingClientRect(),
      );
      const index = boxes.findLastIndex((box) => box.top <= top + 0.5);
      const box = boxes[index];
      return box === undefined ? 0 : index + (top - box.top) / box.height;
    });
  }

  async function expectHeldAt(page: Page, pages: number): Promise<void> {
    await expect
      .poll(async () => Math.abs((await pagesAboveTop(page)) - pages))
      .toBeLessThan(SHARE_CLOSE);
    await framesPassed(page);
    await framesPassed(page);
  }

  for (const { on, down } of [
    { on: 3, down: 2.7 },
    { on: 2, down: 1.8 },
  ]) {
    test(`keeps its place on page ${String(on)} and reads no other when turned upright`, async ({
      page,
    }) => {
      await page.setViewportSize(LANDSCAPE);
      await openAsStrip(page);
      await scrollPagesDown(page, down);
      const read = ["restored 1", `shown ${String(on)}`];
      await expect.poll(() => reports).toEqual(read);

      await page.setViewportSize(PORTRAIT);

      await expectHeldAt(page, down);
      expect(reports).toEqual(read);
    });
  }

  for (const { change, other } of [
    { change: "turned on its side and back", other: LANDSCAPE },
    {
      change: "shortened by a keyboard and back",
      other: PORTRAIT_OVER_KEYBOARD,
    },
  ]) {
    test(`comes back to its place with nothing read when ${change}`, async ({
      page,
    }) => {
      await page.setViewportSize(PORTRAIT);
      await openAsStrip(page);
      await scrollPagesDown(page, 2.4);
      const read = ["restored 1", "shown 4"];
      await expect.poll(() => reports).toEqual(read);
      const top = await scrollTopOf(page);

      await page.setViewportSize(other);
      await expectHeldAt(page, 2.4);
      await page.setViewportSize(PORTRAIT);
      await expectHeldAt(page, 2.4);

      expect(Math.abs((await scrollTopOf(page)) - top)).toBeLessThan(1);
      expect(reports).toEqual(read);
    });
  }

  test("comes back from a size too tall for its place, with the end never read", async ({
    page,
  }) => {
    await page.setViewportSize(LANDSCAPE);
    await openAsStrip(page);
    await scrollPagesDown(page, 3.6);
    const read = ["restored 1", "shown 4"];
    await expect.poll(() => reports).toEqual(read);

    await page.setViewportSize(PORTRAIT);
    await expect
      .poll(() =>
        strip(page).evaluate(
          (element) =>
            element.scrollHeight - element.clientHeight - element.scrollTop,
        ),
      )
      .toBeLessThan(1);
    await framesPassed(page);
    expect(reports).toEqual(read);

    await page.setViewportSize(LANDSCAPE);
    await expectHeldAt(page, 3.6);
    expect(reports).toEqual(read);
  });

  test("reads on from its place once scrolled after a change of size", async ({
    page,
  }) => {
    await page.setViewportSize(LANDSCAPE);
    await openAsStrip(page);
    await scrollPagesDown(page, 2.7);
    await expect.poll(() => reports).toEqual(["restored 1", "shown 3"]);
    await page.setViewportSize(PORTRAIT);
    await expectHeldAt(page, 2.7);

    const held = await scrollTopOf(page);
    await strip(page).evaluate((element) => {
      element.scrollTop -= 20;
    });
    await expect.poll(() => scrollTopOf(page)).toBeLessThan(held);
    await framesPassed(page);
    expect(reports).toEqual(["restored 1", "shown 3"]);

    await strip(page).evaluate((element) => {
      element.scrollTop += 60;
    });
    await expect
      .poll(() => reports)
      .toEqual(["restored 1", "shown 3", "shown 4"]);
    await strip(page).evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect
      .poll(() => reports)
      .toEqual(["restored 1", "shown 3", "shown 4", "shown 5"]);
  });

  test("keeps a scroll made in the moment its size changes", async ({
    page,
  }) => {
    await page.setViewportSize(LANDSCAPE);
    await openAsStrip(page);
    await scrollPagesDown(page, 1.2);
    await expect.poll(() => reports).toEqual(["restored 1", "shown 2"]);

    const { pageHeight, scrolled } = await strip(page).evaluate((element) => {
      const down = element.clientHeight * 2;
      if (element instanceof HTMLElement) {
        element.style.right = `${String(element.clientWidth / 2)}px`;
      }
      element.scrollTop += down;
      const image = element.querySelector("img");
      return {
        pageHeight: image?.getBoundingClientRect().height ?? 0,
        scrolled: down,
      };
    });

    await expectHeldAt(page, 1.2 + scrolled / pageHeight);
    expect(reports).toEqual(["restored 1", "shown 2", "shown 3"]);
  });

  test("keeps its place and reads nothing as Reading settings opens and closes beside it", async ({
    page,
  }) => {
    await page.setViewportSize(SETTINGS_BESIDE_STRIP);
    await openAsStrip(page);
    await scrollPagesDown(page, 3.4);
    const read = ["restored 1", "shown 4"];
    await expect.poll(() => reports).toEqual(read);
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
    await page.keyboard.press("m");
    const lock = page.getByRole("switch", { name: "Lock progress" });

    await pressControl(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    );
    await panelAtRest(page);
    await expect(lock).toBeVisible();
    await expectHeldAt(page, 3.4);
    expect(reports).toEqual(read);

    await page
      .getByRole("button", { name: /^(Close reading settings|Done)$/ })
      .click();
    await expect(lock).toHaveCount(0);
    await expectHeldAt(page, 3.4);
    expect(reports).toEqual(read);
  });

  for (const { change, isOpenFirst } of [
    { change: "opens and closes", isOpenFirst: false },
    { change: "closes and opens", isOpenFirst: true },
  ]) {
    test(`keeps its place and reads nothing as Reading settings ${change} before the next frame, a picture loading between`, async ({
      page,
    }) => {
      sizes.set(0, null);
      await page.setViewportSize(SETTINGS_BESIDE_STRIP);
      await openAsStrip(page);
      await expect(
        page.getByRole("button", { name: "Show the controls" }),
      ).toBeVisible();
      await page.keyboard.press("m");
      const settings = page.getByRole("button", {
        name: "Reading settings",
        exact: true,
      });
      await pressControl(settings);
      const lock = page.getByRole("switch", { name: "Lock progress" });
      await expect(lock).toBeVisible();
      if (!isOpenFirst) {
        await page
          .getByRole("button", { name: /^(Close reading settings|Done)$/ })
          .click();
        await expect(lock).toHaveCount(0);
        await expect(settings).toBeVisible();
      }
      await framesPassed(page);
      await scrollPagesDown(page, 2.4);
      const read = ["restored 1", "shown 3"];
      await expect.poll(() => reports).toEqual(read);
      await expectHeldAt(page, 2.4);

      const widths = await strip(page).evaluate(async (element, isOpen) => {
        const press = async (name: RegExp): Promise<number> => {
          const before = element.clientWidth;
          [...document.querySelectorAll("button")]
            .find((button) =>
              name.test(button.ariaLabel ?? button.textContent.trim()),
            )
            ?.click();
          for (
            let turn = 0;
            turn < 1000 && element.clientWidth === before;
            turn++
          ) {
            await Promise.resolve();
          }
          return element.clientWidth;
        };
        const opens = /^Reading settings$/u;
        const closes = /^(Close reading settings|Done)$/u;
        const start = element.clientWidth;
        let framesDrawn = 0;
        requestAnimationFrame(() => {
          framesDrawn += 1;
        });
        const between = await press(isOpen ? closes : opens);
        element.querySelector("img")?.dispatchEvent(new Event("load"));
        const end = await press(isOpen ? opens : closes);
        return { start, between, end, framesDrawn };
      }, isOpenFirst);
      expect(widths.between).not.toBe(widths.start);
      expect(widths.end).toBe(widths.start);
      expect(widths.framesDrawn).toBe(0);

      await expectHeldAt(page, 2.4);
      expect(reports).toEqual(read);
      await strip(page).evaluate((element) => {
        element.scrollTop += 5;
      });
      await expectHeldAt(page, 2.4);
      expect(reports).toEqual(read);
    });
  }

  test("reads nothing when a page above grows to its picture", async ({
    page,
  }) => {
    bookPages = shortBookPages + 1;
    opening = { reading: { state: "started", page: 4 }, startPage: 3 };
    sizes = new Map([
      [2, null],
      [3, SHORT_PAGE],
    ]);
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openAsStrip(page, async () => {
      await servePageSized(page, 2, TALLER_THAN_ITS_PLACEHOLDER, released);
      await servePageSized(page, 3, SHORT_PAGE);
    });
    await expectHeldAt(page, 3);

    release();

    await expect
      .poll(() =>
        stripPage(page, 3).evaluate(
          (image) => image instanceof HTMLImageElement && image.naturalHeight,
        ),
      )
      .toBe(TALLER_THAN_ITS_PLACEHOLDER.height);
    await expectHeldAt(page, 3);
    expect(reports).toEqual(["restored 4"]);
  });

  for (const cropsBorders of [false, true]) {
    test(`gives pages of no recorded size their pictures' shapes around the reader's place, with borders ${cropsBorders ? "cropped" : "whole"}`, async ({
      page,
    }) => {
      const pictures = [
        SHORT_PAGE,
        SHORT_PAGE,
        TALLER_THAN_ITS_PLACEHOLDER,
        SHORT_PAGE,
        TALLER_THAN_ITS_PLACEHOLDER,
      ];
      sizes = new Map(pictures.map((_, index) => [index, null]));
      opening = { reading: { state: "started", page: 3 }, startPage: 2 };
      let release = (): void => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      await openAsStrip(
        page,
        async () => {
          for (const [index, picture] of pictures.entries()) {
            await servePageSized(page, index, picture, released);
          }
        },
        { "omnileaf.readerSettings.all": JSON.stringify({ cropsBorders }) },
      );
      await scrollPagesDown(page, 2.4);
      await expectHeldAt(page, 2.4);
      const read = ["restored 3"];
      expect(reports).toEqual(read);

      release();

      const shapeOf = (number: number) =>
        stripPage(page, number).evaluate((image) => {
          const box = image.getBoundingClientRect();
          return box.height / box.width;
        });
      for (const [index, { width, height }] of pictures.entries()) {
        if (index > 0) {
          await expect
            .poll(() => shapeOf(index + 1))
            .toBeCloseTo(height / width, 1);
        }
      }
      await expectHeldAt(page, 2.4);
      expect(reports).toEqual(read);

      await strip(page).evaluate((element) => {
        element.scrollTop = 0;
      });
      await expect
        .poll(() => shapeOf(1))
        .toBeCloseTo(SHORT_PAGE.height / SHORT_PAGE.width, 1);
      await framesPassed(page);
      expect(reports).toEqual([...read, "shown 1"]);
    });
  }

  test("reads no later page when pages of no recorded size shrink to their pictures and bring the end on screen", async ({
    page,
  }) => {
    sizes = new Map(
      Array.from({ length: shortBookPages }, (_, index) => [index, null]),
    );
    opening = { reading: { state: "started", page: 3 }, startPage: 2 };
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openAsStrip(page, async () => {
      for (let index = 0; index < shortBookPages; index++) {
        await servePageSized(page, index, SHORT_PAGE, released);
      }
    });
    await expectHeldAt(page, 2);

    release();

    await expect(stripPage(page, shortBookPages)).toBeInViewport({ ratio: 1 });
    await framesPassed(page);
    await framesPassed(page);
    expect(reports).toEqual(["restored 3"]);
  });

  async function turnUprightFrom(page: Page, down: number): Promise<void> {
    await page.setViewportSize(LANDSCAPE);
    await openAsStrip(page);
    await scrollPagesDown(page, down);
    await expect.poll(() => reports).toHaveLength(2);
    await page.setViewportSize(PORTRAIT);
    await framesPassed(page);
  }

  async function freshControls(page: Page): Promise<void> {
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
    await page.keyboard.press("m");
  }

  for (const { choice, choose } of [
    {
      choice: "the End key",
      choose: (page: Page) => page.keyboard.press("End"),
    },
    {
      choice: "a tap that scrolls down",
      choose: (page: Page) =>
        page.getByRole("button", { name: "Scroll down" }).click(),
    },
    {
      choice: "Jump to page",
      choose: async (page: Page) => {
        await freshControls(page);
        await pressControl(page.getByRole("button", { name: READER_MORE }));
        await panelAtRest(page);
        await page
          .getByRole("menuitem", { name: "Jump to page" })
          .or(page.getByRole("button", { name: "Jump to page" }))
          .click();
        const dialog = page.getByRole("dialog", { name: "Jump to page" });
        await settle(dialog);
        await dialog.getByRole("textbox", { name: "Page number" }).fill("5");
        await dialog.getByRole("button", { name: "Jump", exact: true }).click();
      },
    },
    {
      choice: "auto scroll that pauses at the end",
      choose: async (page: Page) => {
        await freshControls(page);
        await pressControl(
          page.getByRole("button", { name: "Start auto scroll" }),
        );
      },
    },
  ]) {
    test(`reads the last page by ${choice} with nothing left to scroll`, async ({
      page,
    }) => {
      await turnUprightFrom(page, 3.6);
      expect(reports).toEqual(["restored 1", "shown 4"]);

      await choose(page);

      await expect
        .poll(() => reports)
        .toEqual(["restored 1", "shown 4", "shown 5"]);
    });
  }

  test("finishes a step whose strip changes size on the way", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize(LANDSCAPE);
    await openAsStrip(page);
    await scrollPagesDown(page, 1.2);
    await expect.poll(() => reports).toEqual(["restored 1", "shown 2"]);

    const share = await strip(page).evaluate((element) => {
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
      );
      if (element instanceof HTMLElement) {
        element.style.right = `${String(element.clientWidth / 2)}px`;
      }
      const image = element.querySelector("img");
      return (
        element.clientHeight / (image?.getBoundingClientRect().height ?? 0)
      );
    });

    await expectHeldAt(page, 1.2 + share * SCREEN_SHARE);
  });

  test.describe("with Android's page slider", () => {
    test.use({ backend: recordingBackend(onPlatform("android").backend) });

    async function downSlider(page: Page) {
      const { x, y, width, height } = await boxOf(
        page.locator("[data-scrubber]"),
      );
      return { x: x + width / 2, bottom: y + height };
    }

    async function handleAt(page: Page): Promise<number> {
      const { y, height } = await boxOf(page.locator("[data-scrubber-handle]"));
      return y + height / 2;
    }

    for (const { drag, from, named, before } of [
      { drag: "back to the very end", from: 3.6, named: 5, before: 4 },
      { drag: "up a little", from: 2.7, named: 4, before: 3 },
    ]) {
      test(`reads the page the slider names once dragged ${drag}`, async ({
        page,
      }) => {
        await turnUprightFrom(page, from);
        expect(reports).toEqual(["restored 1", `shown ${String(before)}`]);
        const { x, bottom } = await downSlider(page);
        const handle = await handleAt(page);
        await freshControls(page);
        await page.mouse.move(x, handle);
        await page.mouse.down();
        await page.mouse.move(x, handle - 12, { steps: 4 });
        if (named === shortBookPages) {
          await page.mouse.move(x, bottom + 5, { steps: 4 });
        }
        const says = `Page ${String(named)} of ${String(shortBookPages)}`;
        await expect(slider(page)).toHaveAttribute("aria-valuetext", says);

        await page.mouse.up();

        await expect
          .poll(() => reports)
          .toEqual([
            "restored 1",
            `shown ${String(before)}`,
            `shown ${String(named)}`,
          ]);
        await expect(slider(page)).toHaveAttribute("aria-valuetext", says);
      });
    }

    test("reads the last page by the slider's End key with nothing left to scroll", async ({
      page,
    }) => {
      await turnUprightFrom(page, 3.6);
      await freshControls(page);

      await slider(page).press("End");

      await expect
        .poll(() => reports)
        .toEqual(["restored 1", "shown 4", "shown 5"]);
    });
  });
});
