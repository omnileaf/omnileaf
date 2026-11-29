import type { CDPSession, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  PAGE_COUNT,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

const LOOK_KEY = "omnileaf.readerSettings.all";
const GUIDES_SEEN = [
  "omnileaf.readerGuide.leftToRight",
  "omnileaf.readerGuide.rightToLeft",
  "omnileaf.readerGuide.zones.lShape",
];
const OPENING = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;
const BOTTOM_LEFT = { across: 0.1, down: 0.95 };
const BOTTOM_RIGHT = { across: 0.9, down: 0.95 };
const BOTTOM_MIDDLE = { across: 0.5, down: 0.95 };

interface Spot {
  readonly across: number;
  readonly down: number;
}

const androidReader = {
  ...readerBackend(DEFAULT_BACKEND, OPENING),
  appInfo: () => fakeAppInfo("android"),
};

test.skip(
  ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
  "real touches go through Chromium's DevTools protocol on a touch screen",
);

function isPhoneWide(page: Page): boolean {
  return viewportOf(page).width < MEDIUM_MIN_WIDTH;
}

async function openWithLShape(page: Page): Promise<CDPSession> {
  await page.addInitScript(
    ({ key, value, guides }) => {
      localStorage.setItem(key, value);
      for (const guide of guides) {
        localStorage.setItem(guide, "seen");
      }
    },
    {
      key: LOOK_KEY,
      value: JSON.stringify({ tapZones: "lShape" }),
      guides: GUIDES_SEEN,
    },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
  const session = await page.context().newCDPSession(page);
  const hide = page.locator(
    '[data-tap-zones] > button[aria-label="Hide the controls"]',
  );
  if ((await hide.count()) > 0) {
    await touch(page, session, { across: 0.5, down: 0.5 });
    await expect(hide).toHaveCount(0);
  }
  return session;
}

async function touch(
  page: Page,
  session: CDPSession,
  { across, down }: Spot,
): Promise<void> {
  const box = await page.locator("[data-tap-zones]").boundingBox();
  if (box === null) {
    throw new Error("the tap zones are not on screen");
  }
  const at = { x: box.x + box.width * across, y: box.y + box.height * down };
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

test.describe("L-shaped tap zones on Android", { tag: "@native" }, () => {
  test.use({ backend: androidReader });

  test("turns back from the bottom-left corner on a phone, as the left column runs to the bottom", async ({
    page,
  }) => {
    test.skip(!isPhoneWide(page), "a phone draws the columns to the bottom");
    const session = await openWithLShape(page);

    await touch(page, session, BOTTOM_LEFT);
    await expectOnPage(page, 13);
    await touch(page, session, BOTTOM_MIDDLE);
    await expectOnPage(page, 14);
    await touch(page, session, BOTTOM_RIGHT);

    await expectOnPage(page, 15);
  });

  test("keeps the bottom band across the width on a tablet", async ({
    page,
  }) => {
    test.skip(isPhoneWide(page), "a tablet keeps its older zones");
    const session = await openWithLShape(page);

    await touch(page, session, BOTTOM_LEFT);

    await expectOnPage(page, 15);
  });
});

test.describe(
  "L-shaped tap zones on Android, read right to left",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...androidReader,
        openBook: () => ({
          ...readerBook(OPENING),
          readingDirection: "rightToLeft",
        }),
      },
    });

    test("turns back from the bottom-right corner on a phone and on from the bottom-left", async ({
      page,
    }) => {
      test.skip(!isPhoneWide(page), "a phone draws the columns to the bottom");
      const session = await openWithLShape(page);

      await touch(page, session, BOTTOM_RIGHT);
      await expectOnPage(page, 13);
      await touch(page, session, BOTTOM_LEFT);
      await expectOnPage(page, 14);
      await touch(page, session, BOTTOM_MIDDLE);

      await expectOnPage(page, 15);
    });
  },
);
