import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import type { Locator, Page } from "@playwright/test";

import { fakeProtocolRoute } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  readerBook,
  servePages,
} from "./reader-book.ts";

const PAGE_COUNT = 172;
const OPENED_ON = 148;
const POSITION = "· 148 / 172";
const PHONE_HEIGHT = 780;
const PHONE_WIDTHS = [320, 360, 412] as const;
const WIDE_ENOUGH = 600;
const BAR = "main [role=group]:has([role=status])";
const WORDS = { en: english, "en-XA": pseudo } as const;
type Language = keyof typeof WORDS;
const TEXT_SCALES = [1, LARGEST_TEXT_SCALE] as const;

const BOOK = readerBook(
  {
    reading: { state: "started", page: OPENED_ON },
    startPage: OPENED_ON - 1,
  },
  PAGE_COUNT,
);
const SPREAD = { width: 2 * PAGE_WIDTH, height: PAGE_HEIGHT };
const BOOK_OF_SPREADS = {
  ...BOOK,
  pages: BOOK.pages.map((page) => ({
    ...page,
    size: SPREAD,
  })),
};

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () => BOOK,
    pagePanels: () => ({
      kind: "panels",
      size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
      panels: [
        { x: 0, y: 0, width: 700, height: 900 },
        { x: 900, y: 300, width: 800, height: 1200 },
      ],
    }),
  },
});

const statusIn = (page: Page): Locator => page.locator(BAR).getByRole("status");
const positionIn = (page: Page): Locator =>
  page.locator("[data-page-position]");

async function serveSpreads(page: Page): Promise<void> {
  await page.route(fakeProtocolRoute("omni"), (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(SPREAD.width)}" height="${String(SPREAD.height)}"><rect width="100%" height="100%" fill="gray"/></svg>`,
    }),
  );
}

async function openIn(
  page: Page,
  view: "reader_guided_panels" | "reader_split_spread",
  language: Language = "en",
): Promise<void> {
  const words = WORDS[language];
  await page.addInitScript((chosen) => {
    localStorage.setItem("omnileaf.language", chosen);
  }, language);
  await (view === "reader_split_spread"
    ? serveSpreads(page)
    : servePages(page));
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-reader-preview]")).toBeAttached();
  await page
    .getByRole("button", { name: words.series_book_more.split("{")[0] ?? "" })
    .click();
  await settle(page.getByRole("dialog").or(page.getByRole("menu")).first());
  await page.getByText(words[view], { exact: true }).click();
  await expect(statusIn(page)).toContainText("2");
}

/** How much of the page number shows, as one that doesn't fit beside the words is cut away whole. */
async function shareShown(page: Page): Promise<number> {
  return positionIn(page).evaluate((element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    const words = text.getBoundingClientRect();
    const room = (element.parentElement ?? element).getBoundingClientRect();
    const across =
      Math.min(words.right, room.right) - Math.max(words.left, room.left);
    const down =
      Math.min(words.bottom, room.bottom) - Math.max(words.top, room.top);
    return (
      (Math.max(across, 0) * Math.max(down, 0)) / (words.width * words.height)
    );
  });
}

interface Widths {
  readonly words: number;
  readonly both: number;
  readonly room: number;
  readonly widestRoom: number;
}

/** What the words need alone and with the page number, the room between the arrows, and that room with Full page above them. */
async function widthsIn(page: Page): Promise<Widths> {
  return page.locator(BAR).evaluate((bar) => {
    const status = bar.querySelector<HTMLElement>("[role=status]");
    const number = bar.querySelector<HTMLElement>("[data-page-position]");
    const [previous, next] = [...bar.querySelectorAll("button")].slice(1);
    if (!status || !number || !previous || !next) {
      throw new Error("the bar lacks its words, its page number or an arrow");
    }
    const onOneLine = (part: HTMLElement): number => {
      part.style.whiteSpace = "nowrap";
      const text = document.createRange();
      text.selectNodeContents(part);
      const { width } = text.getBoundingClientRect();
      part.style.whiteSpace = "";
      return width;
    };
    const gap = parseFloat(getComputedStyle(bar).columnGap);
    const before = previous.getBoundingClientRect();
    const after = next.getBoundingClientRect();
    const words = onOneLine(status);
    const paddingOf = (box: Element): number => {
      const { paddingLeft, paddingRight } = getComputedStyle(box);
      return parseFloat(paddingLeft) + parseFloat(paddingRight);
    };
    const place = bar.parentElement?.parentElement ?? bar;
    return {
      words,
      both: words + gap + onOneLine(number),
      room: after.left - before.right - 2 * gap,
      widestRoom:
        place.clientWidth -
        paddingOf(place) -
        paddingOf(bar) -
        before.width -
        after.width -
        2 * gap,
    };
  });
}

/** How many lines the words take. */
async function linesOfWords(page: Page): Promise<number> {
  return statusIn(page).evaluate((status) => {
    const text = document.createRange();
    text.selectNodeContents(status);
    return new Set(
      [...text.getClientRects()].map((line) => Math.round(line.top)),
    ).size;
  });
}

test(
  "shows the page beside the panel, on the same line",
  { tag: "@native" },
  async ({ page }) => {
    await page.setViewportSize({ width: WIDE_ENOUGH, height: PHONE_HEIGHT });
    await openIn(page, "reader_guided_panels");
    await expect(statusIn(page)).toHaveText("Panel 1 of 2");
    await expect(positionIn(page)).toHaveText(POSITION);
    await settle(positionIn(page));

    expect(await shareShown(page)).toBeCloseTo(1, 1);
    const words = await boxOf(statusIn(page));
    const number = await boxOf(positionIn(page));
    expect(number.y).toBeCloseTo(words.y, 0);
    expect(number.x).toBeGreaterThan(words.x + words.width);

    await page.keyboard.press("ArrowRight");
    await expect(statusIn(page)).toHaveText("Panel 2 of 2");
    await expect(positionIn(page)).toHaveText(POSITION);
    await page.keyboard.press("ArrowRight");
    await expect(positionIn(page)).toHaveText("· 149 / 172");
  },
);

test.describe("in a book of spreads", () => {
  test.use({
    backend: { ...DEFAULT_BACKEND, openBook: () => BOOK_OF_SPREADS },
  });

  test(
    "shows the page beside the half of a split spread",
    { tag: "@native" },
    async ({ page }) => {
      await page.setViewportSize({ width: WIDE_ENOUGH, height: PHONE_HEIGHT });
      await openIn(page, "reader_split_spread");

      await expect(statusIn(page)).toHaveText("Half 1 of 2");
      await expect(positionIn(page)).toHaveText(POSITION);
    },
  );
});

test(
  "reads the panel alone to a screen reader",
  { tag: "@native" },
  async ({ page }) => {
    await openIn(page, "reader_guided_panels");

    await expect(positionIn(page)).toBeAttached();
    const heard = await page.locator(BAR).ariaSnapshot();
    expect(heard).toContain("- status: Panel 1 of 2\n");
    expect(heard).not.toContain(String(OPENED_ON));
  },
);

test(
  "leaves the page out while Show page count is off",
  { tag: "@native" },
  async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ showsPageCount: false }),
      );
    });
    await openIn(page, "reader_guided_panels");

    await expect(statusIn(page)).toHaveText("Panel 1 of 2");
    await expect(positionIn(page)).toHaveCount(0);
  },
);

for (const language of ["en", "en-XA"] as const) {
  for (const scale of TEXT_SCALES) {
    for (const width of PHONE_WIDTHS) {
      test(
        `shows the page whole or not at all ${String(width)} px wide in ${language} with text at ${String(scale)}`,
        { tag: "@native" },
        async ({ page }) => {
          await openIn(page, "reader_guided_panels", language);
          await page.setViewportSize({ width, height: PHONE_HEIGHT });
          await setTextScale(page, scale);
          await settle(positionIn(page));

          const { words, both, room, widestRoom } = await widthsIn(page);
          expect(await shareShown(page)).toBeCloseTo(both <= room ? 1 : 0, 1);
          expect((await linesOfWords(page)) === 1).toBe(words <= widestRoom);
          const line = await boxOf(statusIn(page).locator(".."));
          const status = await boxOf(statusIn(page));
          expect(line.height).toBeCloseTo(status.height, 0);
          expect(await sidewaysOverflow(page, BAR)).toEqual([]);
        },
      );
    }
  }
}
