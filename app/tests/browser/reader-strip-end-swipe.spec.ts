import type { Locator, Page } from "@playwright/test";

import type { WireOpening } from "./reader-book.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  markStripSeen,
  NEXT_BOOK,
  NOT_STARTED,
  pinchTo,
  readerBackend,
  readerBook,
  servePages,
  servePageSized,
  waitForTheBook,
} from "./reader-book.ts";
import type { Point } from "./touch-finger.ts";

const SHORT_PAGE = { width: 800, height: 200 };
const TALL_PAGE = { width: 800, height: 2400 };
const DRAG_STEPS = 10;
const SWIPE_PX = 200;
const WITHIN_THE_SLOP_PX = 6;
const JUST_PAST_THE_SLOP_PX = 30;
const LEFT_TO_SCROLL_PX = 80;
const BOUNCE_PX = 60;
const PINCHED = 2;

let sizes: readonly (typeof SHORT_PAGE)[] = [];
let opening: WireOpening = NOT_STARTED;
let heard: string[] = [];

test.use({
  reducedMotion: "reduce",
  backend: {
    ...readerBackend(DEFAULT_BACKEND),
    openBook: (id) => {
      const book = readerBook(opening, sizes.length);
      return {
        ...book,
        id,
        pages: book.pages.map((entry, index) => ({
          ...entry,
          size: sizes[index] ?? SHORT_PAGE,
        })),
      };
    },
    readingRestored: (_id, index) => {
      heard.push(`restored ${String(index + 1)}`);
      return null;
    },
    pageShown: (_id, index) => {
      heard.push(`shown ${String(index + 1)}`);
      return null;
    },
    turnedPastEnd: () => {
      heard.push("past end");
      return null;
    },
  },
});

test.skip(({ isMobile }) => !isMobile, "a finger needs a touch screen");

test.beforeEach(() => {
  sizes = [SHORT_PAGE];
  opening = NOT_STARTED;
  heard = [];
});

type Touch = "touchstart" | "touchmove" | "touchend" | "touchcancel";
type SendTouch = (
  type: Touch,
  touching: readonly Point[],
  lifted?: Point,
) => Promise<void>;

const DEVTOOLS_TYPES = {
  touchstart: "touchStart",
  touchmove: "touchMove",
  touchend: "touchEnd",
  touchcancel: "touchCancel",
} as const satisfies Record<Touch, string>;

function strip(page: Page): Locator {
  return page.locator("[data-strip]");
}

function upNext(page: Page): Locator {
  return page.getByRole("heading", {
    level: 2,
    name: `${BOOK_TITLE} finished`,
  });
}

/** Sends real touches through Chromium's DevTools protocol, and as events carrying the same touches to WebKit, which has no protocol for them and lets no script make a `Touch`. */
async function touchesOn(page: Page, browserName: string): Promise<SendTouch> {
  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);
    return async (type, touching) => {
      await session.send("Input.dispatchTouchEvent", {
        type: DEVTOOLS_TYPES[type],
        touchPoints: touching.map((point, id) => ({ id, ...point })),
      });
    };
  }
  const { x, y } = await middleOf(page);
  const target = await page.evaluateHandle(
    (at) => document.elementFromPoint(at.x, at.y),
    { x, y },
  );
  return async (type, touching, lifted) => {
    await target.evaluate(
      (element, sent) => {
        if (element === null) {
          throw new Error("nothing is drawn under the finger");
        }
        const touches = sent.touching.map(({ x, y }) => ({
          clientX: x,
          clientY: y,
        }));
        element.dispatchEvent(
          Object.assign(new Event(sent.type, { bubbles: true }), {
            touches,
            changedTouches:
              sent.lifted === undefined
                ? touches
                : [{ clientX: sent.lifted.x, clientY: sent.lifted.y }],
          }),
        );
      },
      { type, touching, lifted },
    );
  };
}

async function middleOf(page: Page): Promise<Point> {
  const { x, y, width, height } = await boxOf(strip(page));
  return { x: x + width / 2, y: y + height / 2 };
}

async function drag(
  page: Page,
  send: SendTouch,
  stops: readonly Point[],
  onTheWay: () => Promise<void> = async () => {},
): Promise<void> {
  let at = await middleOf(page);
  const start = at;
  await send("touchstart", [at]);
  for (const stop of stops) {
    const from = at;
    for (let step = 1; step <= DRAG_STEPS; step++) {
      at = {
        x: from.x + ((start.x + stop.x - from.x) * step) / DRAG_STEPS,
        y: from.y + ((start.y + stop.y - from.y) * step) / DRAG_STEPS,
      };
      await send("touchmove", [at]);
    }
  }
  await framesPassed(page);
  await onTheWay();
  await send("touchend", [], at);
  await framesPassed(page);
}

async function openStrip(page: Page): Promise<void> {
  await markStripSeen(page, {
    [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
  });
  await servePages(page);
  for (const [index, size] of sizes.entries()) {
    await servePageSized(page, index, size);
  }
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(strip(page)).toBeVisible();
  await expect.poll(() => heard).toHaveLength(1);
  const heightOfAll = sizes.reduce(
    (height, size) => height + size.height / size.width,
    0,
  );
  await expect
    .poll(() =>
      strip(page).evaluate((element) => {
        const pages = [...element.querySelectorAll("img")].map((image) =>
          image.getBoundingClientRect(),
        );
        const width = pages[0]?.width ?? 0;
        return pages.reduce((height, box) => height + box.height, 0) / width;
      }),
    )
    .toBeCloseTo(heightOfAll, 1);
  await framesPassed(page);
}

async function expectStillReading(
  page: Page,
  reports: readonly string[],
): Promise<void> {
  await framesPassed(page);
  await expect(upNext(page)).toHaveCount(0);
  expect(heard).toEqual(reports);
}

const UP = [{ x: 0, y: -SWIPE_PX }];

test.describe("a swipe up at the end of a strip", { tag: "@native" }, () => {
  test("finishes a strip of one short page", async ({ page, browserName }) => {
    await openStrip(page);

    await drag(page, await touchesOn(page, browserName), UP);

    await expect(upNext(page)).toBeVisible();
    expect(heard).toEqual(["restored 1", "past end"]);
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`, "u"));
  });

  test("reads the last page of a strip that is all on screen, however short the swipe", async ({
    page,
    browserName,
  }) => {
    sizes = [SHORT_PAGE, SHORT_PAGE, SHORT_PAGE];
    opening = { reading: { state: "started", page: 2 }, startPage: 1 };
    await openStrip(page);

    await drag(page, await touchesOn(page, browserName), [
      { x: 0, y: -JUST_PAST_THE_SLOP_PX },
    ]);

    await expect(upNext(page)).toBeVisible();
    expect(heard).toEqual(["restored 2", "shown 3", "past end"]);
  });

  test("scrolls a long strip to its end first, and finishes it with the next swipe", async ({
    page,
    browserName,
  }) => {
    sizes = [TALL_PAGE, TALL_PAGE, TALL_PAGE];
    await openStrip(page);
    const leftToScroll = () =>
      strip(page).evaluate(
        (element) =>
          element.scrollHeight - element.clientHeight - element.scrollTop,
      );
    await strip(page).evaluate((element, left) => {
      element.scrollTop = element.scrollHeight - element.clientHeight - left;
    }, LEFT_TO_SCROLL_PX);
    const read = ["restored 1", "shown 3"];
    await expect.poll(() => heard).toEqual(read);
    const send = await touchesOn(page, browserName);

    await drag(page, send, UP, async () => {
      if (browserName !== "chromium") {
        await strip(page).evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
      }
    });
    await expect.poll(leftToScroll).toBeLessThan(1);
    await expectStillReading(page, read);

    await drag(page, send, UP);
    await expect(upNext(page)).toBeVisible();
    expect(heard).toEqual([...read, "past end"]);
  });

  for (const { finger, stops } of [
    {
      finger: "comes back to where it began",
      stops: [...UP, { x: 0, y: -WITHIN_THE_SLOP_PX }],
    },
    { finger: "goes sideways", stops: [{ x: 120, y: -60 }] },
    { finger: "goes down", stops: [{ x: 0, y: SWIPE_PX }] },
    {
      finger: "goes down before it goes up",
      stops: [{ x: 0, y: SWIPE_PX }, ...UP],
    },
  ]) {
    test(`reads nothing when the finger ${finger}`, async ({
      page,
      browserName,
    }) => {
      await openStrip(page);
      const send = await touchesOn(page, browserName);

      await drag(page, send, stops);
      await expectStillReading(page, ["restored 1"]);

      await drag(page, send, UP);
      await expect(upNext(page)).toBeVisible();
    });
  }

  for (const joins of ["at once", "on the way"] as const) {
    test(`reads nothing when a second finger joins ${joins}`, async ({
      page,
      browserName,
    }) => {
      await openStrip(page);
      const send = await touchesOn(page, browserName);
      const first = await middleOf(page);
      const second = { x: first.x + 60, y: first.y + 60 };
      const up = (point: Point, by: number) => ({ ...point, y: point.y - by });

      if (joins === "at once") {
        await send("touchstart", [first, second]);
      } else {
        await send("touchstart", [first]);
        await send("touchmove", [up(first, SWIPE_PX / 2)]);
        await send("touchstart", [up(first, SWIPE_PX / 2), second]);
      }
      await send("touchmove", [up(first, SWIPE_PX), up(second, SWIPE_PX)]);
      await send("touchend", [up(first, SWIPE_PX)], up(second, SWIPE_PX));
      await send("touchend", [], up(first, SWIPE_PX));

      await expectStillReading(page, ["restored 1"]);
    });
  }

  test("reads nothing when the system takes the touch away", async ({
    page,
    browserName,
  }) => {
    await openStrip(page);
    const send = await touchesOn(page, browserName);
    const start = await middleOf(page);

    await send("touchstart", [start]);
    await send("touchmove", [{ ...start, y: start.y - SWIPE_PX }]);
    await send("touchcancel", []);

    await expectStillReading(page, ["restored 1"]);
  });

  test("reads nothing while the strip is pinched larger", async ({
    page,
    browserName,
  }) => {
    await openStrip(page);
    const send = await touchesOn(page, browserName);
    await pinchTo(page, PINCHED);
    await framesPassed(page);

    await drag(page, send, UP);

    await expectStillReading(page, ["restored 1"]);
  });

  test("shows what's up next and writes nothing while progress is locked", async ({
    page,
    browserName,
  }) => {
    sizes = [SHORT_PAGE, SHORT_PAGE, SHORT_PAGE];
    opening = { reading: { state: "started", page: 2 }, startPage: 1 };
    await openStrip(page);
    await expect(
      page.getByRole("button", { name: "Show the controls" }),
    ).toBeVisible();
    await page.keyboard.press("m");
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .click();
    const lock = page.getByRole("switch", { name: "Lock progress" });
    await lock.press("Space");
    await expect(lock).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(lock).toHaveCount(0);

    await drag(page, await touchesOn(page, browserName), UP);

    await expect(
      page.getByRole("link", { name: `Read ${NEXT_BOOK.title}` }),
    ).toBeVisible();
    expect(heard).toEqual(["restored 2"]);
  });

  test("counts once on a strip that bounces past its end", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === "chromium", "only iOS bounces a strip");
    sizes = [SHORT_PAGE, SHORT_PAGE, SHORT_PAGE];
    opening = { reading: { state: "started", page: 2 }, startPage: 1 };
    await openStrip(page);
    const bounceTo = (past: number) =>
      strip(page).evaluate((element, top) => {
        Object.defineProperty(element, "scrollTop", {
          configurable: true,
          get: () => top,
          set: () => undefined,
        });
        element.dispatchEvent(new Event("scroll"));
      }, past);

    await drag(page, await touchesOn(page, browserName), UP, () =>
      bounceTo(BOUNCE_PX),
    );
    for (const past of [BOUNCE_PX / 2, 0]) {
      await bounceTo(past);
      await framesPassed(page);
    }

    await expect(upNext(page)).toBeVisible();
    expect(heard).toEqual(["restored 2", "shown 3", "past end"]);
  });
});
