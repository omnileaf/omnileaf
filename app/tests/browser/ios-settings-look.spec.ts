import type { Locator, Page } from "@playwright/test";

import { brokenWords } from "./broken-words.ts";
import {
  accessibilityViolations,
  boxesOverlap,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  pixelAt,
  screenshotPixels,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

interface Group {
  readonly row: string;
  readonly heading?: string | RegExp;
  readonly note?: string;
}

interface GroupedPage {
  readonly name: string;
  readonly path: string;
  readonly groups: readonly Group[];
}

const PAGES: readonly GroupedPage[] = [
  {
    name: "Privacy and security",
    path: "privacy",
    groups: [
      { row: "Permissions", note: "Nothing leaves this" },
      {
        row: "Ask each time",
        heading: "Crash reports",
        note: "You see a report before",
      },
    ],
  },
  {
    name: "Screenshot mode",
    path: "privacy/screenshot-mode",
    groups: [
      { row: "Blank the pages in the reader" },
      { row: "Long-press the Omnileaf icon", heading: "Turn it on quickly" },
    ],
  },
  {
    name: "Storage",
    path: "storage",
    groups: [
      { row: "Everything else", heading: /^On this (phone|tablet)$/ },
      { row: "Cached pages", note: "When space runs low" },
    ],
  },
  {
    name: "Advanced",
    path: "advanced",
    groups: [
      { row: "Animations" },
      { row: "Offer Undo", heading: "Undo" },
      { row: "Check folders for new books" },
    ],
  },
  {
    name: "Animations",
    path: "advanced/animations",
    groups: [{ row: "Sheets and menus", note: "Reduce motion in your" }],
  },
  {
    name: "Reader",
    path: "reading",
    groups: [
      { row: "Reading mode" },
      { row: "Show page count" },
      { row: "Skip Up next", heading: "End of a book" },
      { row: "Swipe right", heading: "Swiping a book" },
    ],
  },
  {
    name: "18+ content",
    path: "library/adult-content",
    groups: [
      { row: "Blur covers" },
      { row: "Use age ratings from book details" },
    ],
  },
  {
    name: "Library",
    path: "library",
    groups: [
      { row: "Add a folder", heading: "Folders" },
      { row: "Library tabs" },
    ],
  },
  {
    name: "Appearance",
    path: "appearance",
    groups: [{ row: "System", heading: "Light or dark", note: "Follows your" }],
  },
  {
    name: "Language",
    path: "general/language",
    groups: [{ row: "Use the system language" }],
  },
  {
    name: "Open-source licences",
    path: "about/licences",
    groups: [{ row: "anyhow", heading: "Apache-2.0 OR MIT" }],
  },
  {
    name: "Report a problem",
    path: "about/report",
    groups: [{ row: "Version and device" }],
  },
];
const LOOKS = {
  light: { ground: [242, 242, 247], plate: "rgb(255, 255, 255)" },
  dark: { ground: [0, 0, 0], plate: "rgb(28, 28, 30)" },
} as const;
const PLATE_RADIUS = "26px";
const PLATE_INSET_PX = 16;
const TEXT_INSET_PX = 16;
const WORDS_GAP_PX = 8;
const SUBPIXEL = 1;
/** The leading over the words of a note that stands beside an icon. */
const NOTE_LEADING_PX = 2;
const HEADING_TYPE = { size: "17px", weight: "590" };
const NOTE_TYPE = { size: "13px", weight: "400" };
const NARROW_PHONE = { width: 320, height: 640 };
/** Narrows DejaVu Sans, which a computer without the iPhone's font falls back to, to about that font's width. */
const STAND_IN_FONT = `
  @font-face { font-family: "Stand-in"; src: local("DejaVu Sans"); size-adjust: 91%; }
  :root, body { --font-ui: "Stand-in" !important; font-family: "Stand-in" !important; }
`;
/** Package names, which hold no space to break at. */
const MAY_BREAK: readonly string[] = ["Open-source licences"];

function shown(page: Page, words: string): Locator {
  return page
    .getByRole("main")
    .getByText(words)
    .filter({ visible: true })
    .first();
}

/** The nearest rounded plate around a row's words. */
function plateAround(words: Locator): Promise<{
  radius: string;
  border: string;
  colour: string;
  left: number;
  top: number;
  bottom: number;
} | null> {
  return words.evaluate((element, radius) => {
    let part: Element | null = element;
    while (part !== null && getComputedStyle(part).borderRadius !== radius) {
      part = part.parentElement;
    }
    if (part === null) {
      return null;
    }
    const drawn = getComputedStyle(part);
    const box = part.getBoundingClientRect();
    return {
      radius: drawn.borderRadius,
      border: drawn.borderWidth,
      colour: drawn.backgroundColor,
      left: box.left,
      top: box.top,
      bottom: box.bottom,
    };
  }, PLATE_RADIUS);
}

function typeOf(words: Locator): Promise<typeof HEADING_TYPE> {
  return words.evaluate((element) => {
    const drawn = getComputedStyle(element);
    return { size: drawn.fontSize, weight: drawn.fontWeight };
  });
}

function wordsLeft(words: Locator): Promise<number> {
  return words.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().left;
  });
}

test.describe("the iPhone's settings pages", { tag: "@native" }, () => {
  test.use({ backend: sampleLibraryOn("ios") });
  testOnlyInItsWebview("ios");

  for (const { name, path, groups } of PAGES) {
    for (const [scheme, look] of Object.entries(LOOKS)) {
      test(`sets ${name} on plates on the ${scheme} grouped ground`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: scheme as keyof typeof LOOKS });
        await page.goto(`/settings/${path}`);
        const isPhone = viewportOf(page).width < MEDIUM_MIN_WIDTH;

        for (const { row } of groups) {
          await shown(page, row).scrollIntoViewIfNeeded();
          const plate = await plateAround(shown(page, row));
          expect(plate, `the plate around ${row}`).toMatchObject({
            border: "0px",
            colour: look.plate,
          });
          if (isPhone) {
            expect(plate?.left).toBeCloseTo(PLATE_INSET_PX, 0);
          }
        }
        const { width, height } = viewportOf(page);
        const edge = { x: width - 4, y: height / 2, width: 2, height: 2 };
        const pixels = await screenshotPixels(page, edge);
        expect(pixelAt(pixels, 0, 0).slice(0, 3)).toEqual(look.ground);
      });
    }
  }

  for (const { name, path, groups } of PAGES) {
    const worded = groups.filter(
      ({ heading, note }) => heading !== undefined || note !== undefined,
    );
    if (worded.length === 0) {
      continue;
    }
    test(`sets ${name}'s headings above the plates and its notes under them`, async ({
      page,
    }) => {
      await page.goto(`/settings/${path}`);

      for (const { row, heading, note } of worded) {
        await shown(page, row).scrollIntoViewIfNeeded();
        const plate = await plateAround(shown(page, row));
        if (plate === null) {
          throw new Error(`no plate around ${row}`);
        }
        const textLeft = plate.left + TEXT_INSET_PX;
        if (heading !== undefined) {
          const title = page
            .getByRole("heading", { name: heading, exact: true })
            .filter({ visible: true });
          const box = await boxOf(title);
          expect(
            Math.abs(plate.top - (box.y + box.height) - WORDS_GAP_PX),
            `${String(heading)} above its plate`,
          ).toBeLessThanOrEqual(SUBPIXEL);
          expect(await wordsLeft(title)).toBeCloseTo(textLeft, 0);
          expect(await typeOf(title)).toEqual(HEADING_TYPE);
        }
        if (note !== undefined) {
          const words = shown(page, note);
          const box = await boxOf(words);
          expect(
            Math.abs(box.y - plate.bottom - WORDS_GAP_PX),
            `${note} under its plate`,
          ).toBeLessThanOrEqual(NOTE_LEADING_PX);
          expect(await typeOf(words)).toEqual(NOTE_TYPE);
        }
      }
    });
  }

  test("ticks the chosen row of a checked list and nothing else", async ({
    page,
  }) => {
    await page.goto("/settings/library/adult-content");
    const rows = page.getByRole("radio");

    await expect(rows).toHaveCount(3);
    await expect(page.getByRole("radio", { name: "Show" })).toBeChecked();
    await expect(rows.locator("svg")).toHaveCount(1);

    await page.getByRole("radio", { name: "Hide" }).click();

    await expect(page.getByRole("radio", { name: "Hide" })).toBeChecked();
    await expect(
      page.getByRole("radio", { name: "Hide" }).locator("svg"),
    ).toHaveCount(1);
    await expect(rows.locator("svg")).toHaveCount(1);
  });

  test("says how many animations are on at the end of their row", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    const row = page.getByRole("link", { name: /Animations/ });
    const title = await boxOf(row.getByText("Animations"));
    const value = await boxOf(row.getByText("All on"));

    expect(value.x).toBeGreaterThan(title.x + title.width);
    expect(Math.abs(value.y - title.y)).toBeLessThanOrEqual(SUBPIXEL);
  });

  for (const { name, path } of PAGES) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`keeps ${name} readable in ${colorScheme} high contrast`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme, contrast: "more" });
        await page.goto(`/settings/${path}`);
        await expect(page.getByRole("main")).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test.describe(`${name} at the largest text on a narrow phone`, () => {
      test.use({ viewport: NARROW_PHONE });

      test("cuts no word and sets none under a control", async ({ page }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.goto(`/settings/${path}`);
        await page.addStyleTag({ content: STAND_IN_FONT });
        await page.evaluate(() => document.fonts.ready);
        const main = page.getByRole("main");
        await expect(main).toBeVisible();

        expect(await sidewaysOverflow(page)).toEqual([]);
        if (!MAY_BREAK.includes(name)) {
          expect(await brokenWords(main)).toEqual([]);
        }
        for (const row of await page.locator("[data-setting-row]").all()) {
          const control = await boxOf(row.getByRole("switch"));
          for (const words of await row
            .locator("[id$='-label'], [id$='-description']")
            .all()) {
            expect(boxesOverlap(await boxOf(words), control)).toBe(false);
          }
        }
      });
    });
  }
});
