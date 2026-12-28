import type { CDPSession, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";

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
const MIDDLE = { across: 0.5, down: 0.5 };
const PHONE = { width: 390, height: 844 };
const LEFT_EDGE_X = 39;
const CENTRE_X = 195;
const RIGHT_EDGE_X = 351;
const TOP_BAND_Y = 100;
const MID_HEIGHT_Y = 420;
const BOTTOM_CORNER_Y = 800;
const ABOVE_TOP_EDGE_Y = 230;
const BELOW_TOP_EDGE_Y = 245;
const ABOVE_BOTTOM_EDGE_Y = 570;
const BELOW_BOTTOM_EDGE_Y = 580;

type TapAction = "previous" | "next" | "controls";

interface Probe {
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

const BAND_PROBES: readonly Probe[] = [
  { name: "top band", x: CENTRE_X, y: TOP_BAND_Y },
  {
    name: "left edge above the top band's edge",
    x: LEFT_EDGE_X,
    y: ABOVE_TOP_EDGE_Y,
  },
  {
    name: "left edge below the top band's edge",
    x: LEFT_EDGE_X,
    y: BELOW_TOP_EDGE_Y,
  },
  {
    name: "right edge above the top band's edge",
    x: RIGHT_EDGE_X,
    y: ABOVE_TOP_EDGE_Y,
  },
  {
    name: "right edge below the top band's edge",
    x: RIGHT_EDGE_X,
    y: BELOW_TOP_EDGE_Y,
  },
  {
    name: "centre above the top band's edge",
    x: CENTRE_X,
    y: ABOVE_TOP_EDGE_Y,
  },
  {
    name: "centre below the top band's edge",
    x: CENTRE_X,
    y: BELOW_TOP_EDGE_Y,
  },
  {
    name: "centre above the bottom zone's edge",
    x: CENTRE_X,
    y: ABOVE_BOTTOM_EDGE_Y,
  },
  {
    name: "centre below the bottom zone's edge",
    x: CENTRE_X,
    y: BELOW_BOTTOM_EDGE_Y,
  },
  { name: "left column at mid-height", x: LEFT_EDGE_X, y: MID_HEIGHT_Y },
  { name: "right column at mid-height", x: RIGHT_EDGE_X, y: MID_HEIGHT_Y },
  { name: "bottom-left corner", x: LEFT_EDGE_X, y: BOTTOM_CORNER_Y },
  { name: "bottom-right corner", x: RIGHT_EDGE_X, y: BOTTOM_CORNER_Y },
];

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

function hideZone(page: Page) {
  return page.locator(
    '[data-tap-zones] > button[aria-label="Hide the controls"]',
  );
}

async function pageNumber(page: Page): Promise<number> {
  const said = await page
    .getByRole("slider", { name: "Page" })
    .getAttribute("aria-valuetext");
  return Number(/Page (\d+)/.exec(said ?? "")?.[1]);
}

async function actionAt(
  page: Page,
  session: CDPSession,
  { x, y }: Probe,
): Promise<TapAction> {
  const before = await pageNumber(page);

  await touch(page, session, {
    across: x / PHONE.width,
    down: y / PHONE.height,
  });

  await expect
    .poll(
      async () =>
        (await hideZone(page).count()) > 0 ||
        (await pageNumber(page)) !== before,
    )
    .toBe(true);
  if ((await hideZone(page).count()) > 0) {
    await touch(page, session, MIDDLE);
    await expect(hideZone(page)).toHaveCount(0);
    return "controls";
  }
  return (await pageNumber(page)) < before ? "previous" : "next";
}

async function actionsAt(
  page: Page,
  session: CDPSession,
): Promise<Record<string, TapAction>> {
  const actions: Record<string, TapAction> = {};
  for (const probe of BAND_PROBES) {
    actions[probe.name] = await actionAt(page, session, probe);
  }
  return actions;
}

const BOARD_BANDS_LEFT_TO_RIGHT: Record<string, TapAction> = {
  "top band": "previous",
  "left edge above the top band's edge": "previous",
  "left edge below the top band's edge": "previous",
  "right edge above the top band's edge": "previous",
  "right edge below the top band's edge": "next",
  "centre above the top band's edge": "previous",
  "centre below the top band's edge": "controls",
  "centre above the bottom zone's edge": "controls",
  "centre below the bottom zone's edge": "next",
  "left column at mid-height": "previous",
  "right column at mid-height": "next",
  "bottom-left corner": "previous",
  "bottom-right corner": "next",
};

const BOARD_BANDS_RIGHT_TO_LEFT: Record<string, TapAction> = {
  ...BOARD_BANDS_LEFT_TO_RIGHT,
  "left edge below the top band's edge": "next",
  "right edge below the top band's edge": "previous",
  "left column at mid-height": "next",
  "right column at mid-height": "previous",
  "bottom-left corner": "next",
  "bottom-right corner": "previous",
};

const EVEN_BANDS_LEFT_TO_RIGHT: Record<string, TapAction> = {
  ...BOARD_BANDS_LEFT_TO_RIGHT,
  "left edge below the top band's edge": "previous",
  "right edge below the top band's edge": "previous",
  "centre below the top band's edge": "previous",
  "centre below the bottom zone's edge": "controls",
  "bottom-left corner": "next",
  "bottom-right corner": "next",
};

const EVEN_BANDS_RIGHT_TO_LEFT: Record<string, TapAction> = {
  ...EVEN_BANDS_LEFT_TO_RIGHT,
  "left column at mid-height": "next",
  "right column at mid-height": "previous",
};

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

  test("ends the top band at 28% and the middle at 68% of the phone's height, as the board draws them", async ({
    page,
  }) => {
    test.skip(!isPhoneWide(page), "a phone draws the board's bands");
    const session = await openWithLShape(page);

    const actions = await actionsAt(page, session);

    expect(actions).toEqual(BOARD_BANDS_LEFT_TO_RIGHT);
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

    test("mirrors the board's bands read right to left on a phone", async ({
      page,
    }) => {
      test.skip(!isPhoneWide(page), "a phone draws the board's bands");
      const session = await openWithLShape(page);

      const actions = await actionsAt(page, session);

      expect(actions).toEqual(BOARD_BANDS_RIGHT_TO_LEFT);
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

const readRightToLeft = (backend: FakeBackend): FakeBackend => ({
  ...backend,
  openBook: () => ({
    ...readerBook(OPENING),
    readingDirection: "rightToLeft",
  }),
});

const iPhoneReader: FakeBackend = {
  ...readerBackend(DEFAULT_BACKEND, OPENING),
  appInfo: () => fakeAppInfo("ios"),
};

const EVEN_BAND_GUARDS = [
  {
    name: "an iPhone",
    backend: iPhoneReader,
    isPhone: true,
    direction: "left to right",
    expected: EVEN_BANDS_LEFT_TO_RIGHT,
  },
  {
    name: "an iPhone",
    backend: readRightToLeft(iPhoneReader),
    isPhone: true,
    direction: "right to left",
    expected: EVEN_BANDS_RIGHT_TO_LEFT,
  },
  {
    name: "an Android tablet",
    backend: androidReader,
    isPhone: false,
    direction: "left to right",
    expected: EVEN_BANDS_LEFT_TO_RIGHT,
  },
  {
    name: "an Android tablet",
    backend: readRightToLeft(androidReader),
    isPhone: false,
    direction: "right to left",
    expected: EVEN_BANDS_RIGHT_TO_LEFT,
  },
] as const;

test.describe("L-shaped tap zones elsewhere", () => {
  for (const guard of EVEN_BAND_GUARDS) {
    test.describe(`on ${guard.name}, read ${guard.direction}`, () => {
      test.use({ backend: guard.backend });

      test("keeps the bands at three tenths, four and three, with the bottom band across the width", async ({
        page,
      }) => {
        test.skip(
          isPhoneWide(page) !== guard.isPhone,
          `${guard.name} is drawn at its own width`,
        );
        const session = await openWithLShape(page);

        const actions = await actionsAt(page, session);

        expect(actions).toEqual(guard.expected);
      });
    });
  }
});

/** A phone sets each zone in a choice dialog, as its other settings, and a tablet in a menu under a field. */
async function assignZone(
  page: Page,
  zone: string,
  action: string,
): Promise<void> {
  if (isPhoneWide(page)) {
    await page.getByRole("button", { name: new RegExp(`^${zone} `) }).tap();
    await page
      .getByRole("dialog", { name: zone })
      .getByRole("radio", { name: action, exact: true })
      .tap();
    return;
  }
  await page.getByRole("combobox", { name: zone, exact: true }).tap();
  await page
    .getByRole("listbox", { name: zone })
    .getByRole("option", { name: action, exact: true })
    .tap();
}

test.describe("custom tap zones on Android", { tag: "@native" }, () => {
  test.use({ backend: androidReader });

  test("opens the controls from the left and turns from the middle on a touch screen", async ({
    page,
  }) => {
    await page.addInitScript((guide) => {
      localStorage.setItem(guide, "seen");
    }, "omnileaf.readerGuide.zones.custom");
    await page.goto("/settings/reading");
    await page.getByRole("button", { name: /^Tap zones/ }).tap();
    await page
      .getByRole("dialog", { name: "Tap zones" })
      .getByRole("radio", { name: "Custom" })
      .tap();
    await assignZone(page, "Left", "Menu");
    await assignZone(page, "Middle", "Next page");

    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
    ).toBeAttached();
    const session = await page.context().newCDPSession(page);
    const menu = page.locator("[data-tap-zones] > button").first();
    const label = await menu.getAttribute("aria-label");

    await touch(page, session, { across: 0.1, down: 0.5 });
    await expect(menu).not.toHaveAttribute("aria-label", label ?? "");
    await touch(page, session, MIDDLE);

    await expectOnPage(page, 15);
  });
});
