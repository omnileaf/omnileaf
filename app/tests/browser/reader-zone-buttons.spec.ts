import type { Locator, Page } from "@playwright/test";

import { scrollTopOf } from "./auto-scroll.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  openLongStrip,
  PAGE_COUNT,
  readerBackend,
  readerBook,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";

const LOOK_KEY = "omnileaf.readerSettings.all";
const GUIDES_SEEN = [
  "omnileaf.readerGuide.leftToRight",
  "omnileaf.readerGuide.rightToLeft",
  "omnileaf.readerGuide.zones.lShape",
];
const ON_PAGE_14 = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;
const CONTROLS = /^(Show|Hide) the controls$/;

async function openBookWith(page: Page, look: object): Promise<void> {
  await page.addInitScript(
    ({ key, value, guides }) => {
      localStorage.setItem(key, value);
      for (const guide of guides) {
        localStorage.setItem(guide, "seen");
      }
    },
    { key: LOOK_KEY, value: JSON.stringify(look), guides: GUIDES_SEEN },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function zones(page: Page): Locator {
  return page.locator("[data-tap-zones]");
}

function zone(page: Page, name: string | RegExp): Locator {
  return zones(page).getByRole("button", { name, exact: true });
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

async function clickWithNoPointer(button: Locator): Promise<void> {
  await button.dispatchEvent("click");
}

test.describe(
  "the reader's tap zones for a screen reader",
  { tag: "@native" },
  () => {
    test.describe("a book read left to right", () => {
      test.use({ backend: readerBackend(DEFAULT_BACKEND, ON_PAGE_14) });

      test("names the L-shaped zones as buttons, top, left, middle, right and bottom", async ({
        page,
      }) => {
        await openBookWith(page, { tapZones: "lShape" });

        await expect(zones(page)).toMatchAriaSnapshot(`
          - button "Previous page"
          - button "Previous page"
          - button ${String(CONTROLS)}
          - button "Next page"
          - button "Next page"
        `);
      });

      test("names the edge zones as buttons, left to right", async ({
        page,
      }) => {
        await openBookWith(page, { tapZones: "edges" });

        await expect(zones(page)).toMatchAriaSnapshot(`
          - button "Previous page"
          - button ${String(CONTROLS)}
          - button "Next page"
        `);
      });

      test("turns the page and shows the controls when a screen reader activates a zone", async ({
        page,
      }) => {
        await openBookWith(page, { tapZones: "edges" });
        await expectOnPage(page, 14);

        await clickWithNoPointer(zone(page, "Next page"));
        await expectOnPage(page, 15);
        await clickWithNoPointer(zone(page, "Previous page"));
        await expectOnPage(page, 14);
        const controls = zone(page, CONTROLS);
        const before = await controls.getAttribute("aria-label");
        await clickWithNoPointer(controls);

        await expect(controls).not.toHaveAttribute("aria-label", before ?? "");
      });
    });

    test.describe("a book read right to left", () => {
      test.use({
        backend: {
          ...readerBackend(DEFAULT_BACKEND, ON_PAGE_14),
          openBook: () => ({
            ...readerBook(ON_PAGE_14),
            readingDirection: "rightToLeft",
          }),
        },
      });

      test("names the left zone Next page and the right one Previous page", async ({
        page,
      }) => {
        await openBookWith(page, { tapZones: "edges" });

        await expect(zones(page)).toMatchAriaSnapshot(`
          - button "Next page"
          - button ${String(CONTROLS)}
          - button "Previous page"
        `);
      });

      test("turns on from the left zone and back from the right one when a screen reader activates them", async ({
        page,
      }) => {
        await openBookWith(page, { tapZones: "edges" });
        await expectOnPage(page, 14);

        await clickWithNoPointer(zone(page, "Next page"));
        await expectOnPage(page, 15);
        await clickWithNoPointer(zone(page, "Previous page"));

        await expectOnPage(page, 14);
      });
    });

    test.describe("the long strip", () => {
      test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

      test("names its zones Scroll up, the controls and Scroll down, top to bottom", async ({
        page,
      }) => {
        await openLongStrip(page);

        await expect(zones(page)).toMatchAriaSnapshot(`
          - button "Scroll up"
          - button ${String(CONTROLS)}
          - button "Scroll down"
        `);
      });

      test("scrolls down and back up when a screen reader activates Scroll down and Scroll up", async ({
        page,
      }) => {
        await openLongStrip(page);
        const start = await scrollTopOf(page);

        await clickWithNoPointer(zone(page, "Scroll down"));
        await expect.poll(() => scrollTopOf(page)).toBeGreaterThan(start);
        await clickWithNoPointer(zone(page, "Scroll up"));

        await expect.poll(() => scrollTopOf(page)).toBe(start);
      });
    });
  },
);
