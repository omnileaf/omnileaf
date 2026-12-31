import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";

const PAST_DOUBLE_TAP_MS = 400;
const NEAR_PX = 1;
const SIDES = { left: 0.1, right: 0.9 } as const;
/** The area between those that turn the page, which is the one a double tap zooms on. */
const MIDDLE_SIDES = { left: 0.4, right: 0.6 } as const;
const OPENED_ON = 5;
const ENDS = { left: -1, right: 1 } as const;

type Side = keyof typeof SIDES;

const OPENED_BEFORE = {
  ...NOT_STARTED,
  startPage: OPENED_ON - 1,
};

test.use({
  backend: { ...DEFAULT_BACKEND, openBook: () => readerBook(OPENED_BEFORE) },
});

function reader(page: Page): Locator {
  return page.locator("[data-shown-page]");
}

function tapAreas(page: Page): Locator {
  return page.locator("[data-tap-zones]");
}

async function openReader(
  page: Page,
  direction: "leftToRight" | "rightToLeft",
): Promise<void> {
  await markStripSeen(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: direction,
    "omnileaf.readerGuide.leftToRight": "seen",
    "omnileaf.readerGuide.rightToLeft": "seen",
    "omnileaf.readerSettings.all": JSON.stringify({
      layout: "one",
      ...INSTANT_TURNS,
      fit: "original",
    }),
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(
    page.locator('[data-shown-page] img[alt="Page 5"][data-decoded]'),
  ).toBeVisible();
}

/** Scrolls the page sideways as far as it goes, and checks that it cannot go further and has gone some way. */
async function scrollToEnd(page: Page, end: Side): Promise<void> {
  const range = await reader(page).evaluate((element, towards) => {
    const across = element.scrollWidth - element.clientWidth;
    element.scrollBy({
      left: -towards * 2 * across,
      behavior: "instant",
    });
    const from = element.scrollLeft;
    element.scrollBy({ left: towards * 2 * across, behavior: "instant" });
    return { across, went: Math.abs(element.scrollLeft - from) };
  }, ENDS[end]);
  expect(range.across).toBeGreaterThan(0);
  expect(Math.abs(range.went - range.across)).toBeLessThanOrEqual(NEAR_PX);
  await framesPassed(page);
}

async function expectAreasOverTheScreen(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const screen = await boxOf(reader(page));
      const areas = await boxOf(tapAreas(page));
      return Math.max(
        Math.abs(areas.x - screen.x),
        Math.abs(areas.y - screen.y),
        Math.abs(areas.width - screen.width),
        Math.abs(areas.height - screen.height),
      );
    })
    .toBeLessThanOrEqual(NEAR_PX);
}

/** Taps with a finger's events, which every engine pairs however slowly it takes real taps, on whatever lies under the finger. */
async function tap(page: Page, share: number, times: 1 | 2): Promise<void> {
  const screen = await boxOf(reader(page));
  await page.evaluate(
    async ({ x, y, ms, times }) => {
      await new Promise((past) => {
        setTimeout(past, ms);
      });
      for (let nth = 0; nth < times; nth += 1) {
        for (const type of ["pointerdown", "pointerup", "click"]) {
          document.elementFromPoint(x, y)?.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              clientX: x,
              clientY: y,
              pointerType: "touch",
              isPrimary: true,
              pointerId: 21 + nth,
              detail: type === "click" ? 1 : 0,
            }),
          );
        }
      }
    },
    {
      x: screen.x + screen.width * share,
      y: screen.y + screen.height / 2,
      ms: PAST_DOUBLE_TAP_MS,
      times,
    },
  );
}

for (const direction of ["leftToRight", "rightToLeft"] as const) {
  const forward: Side = direction === "leftToRight" ? "right" : "left";
  for (const end of ["left", "right"] as const) {
    for (const side of ["left", "right"] as const) {
      test(
        `zooms in and out with a double tap ${side} of the middle of a wide page scrolled to its ${end} end, read ${direction}`,
        { tag: "@native" },
        async ({ page }) => {
          await openReader(page, direction);
          const zoomed = page.getByText(/^200%/u);
          await scrollToEnd(page, end);
          await expectAreasOverTheScreen(page);

          await tap(page, MIDDLE_SIDES[side], 2);
          await expect(zoomed).toBeVisible();

          await scrollToEnd(page, end);
          await expectAreasOverTheScreen(page);
          await tap(page, MIDDLE_SIDES[side], 2);
          await expect(zoomed).toBeHidden();
          await expect(reader(page)).toHaveAttribute(
            "data-shown-page",
            String(OPENED_ON),
          );
        },
      );

      test(
        `turns with a tap on the ${side} of a wide page scrolled to its ${end} end, read ${direction}`,
        { tag: "@native" },
        async ({ page }) => {
          await openReader(page, direction);
          await scrollToEnd(page, end);

          await tap(page, SIDES[side], 1);

          await expect(reader(page)).toHaveAttribute(
            "data-shown-page",
            String(side === forward ? OPENED_ON + 1 : OPENED_ON - 1),
          );
        },
      );
    }
  }
}
