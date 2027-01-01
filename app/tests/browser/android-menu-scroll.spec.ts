import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  openFakeApp,
  settle,
  test,
} from "./fixtures.ts";
import { OPEN_MENU } from "./open-menu.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  pressControl,
  READER_MORE,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const DRAG_PX = 240;
const DRAG_STEPS = 8;
const WHEEL_PX = 400;
const SHORT_WINDOW = { width: 390, height: 520 };
const READER_LOOK_KEY = "omnileaf.readerSettings.all";

test.use({ backend: readerBackend(DEFAULT_BACKEND) });

declare global {
  interface Window {
    omnileafScrollers?: Element[];
  }
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface OpenMenu {
  readonly page: Page;
  readonly menu: Locator;
  readonly dragChoice: Locator;
  readonly outside: () => Point | Promise<Point>;
  readonly backdrop?: Locator;
  readonly dragUp?: boolean;
}

interface MenuKind {
  readonly name: string;
  readonly open: (page: Page) => Promise<OpenMenu>;
}

/** Finds every element outside the open menu that a person could scroll, so a gesture under the menu shows whether any of them moved. */
async function watchScrollersBehindTheMenu(page: Page): Promise<string[]> {
  await page.evaluate((openMenu) => {
    const menus = [...document.querySelectorAll(openMenu)];
    const scrolls = (element: Element): boolean => {
      const { overflowX, overflowY } = getComputedStyle(element);
      return [overflowX, overflowY].some(
        (overflow) => overflow === "auto" || overflow === "scroll",
      );
    };
    window.omnileafScrollers = [
      ...(document.scrollingElement === null
        ? []
        : [document.scrollingElement]),
      ...[...document.body.querySelectorAll("*")].filter(
        (element) =>
          scrolls(element) && !menus.some((menu) => menu.contains(element)),
      ),
    ];
  }, OPEN_MENU);
  const scrollers = await scrollersBehindTheMenu(page);
  expect(scrollers.some((scroller) => scroller.endsWith("can scroll"))).toBe(
    true,
  );
  return scrollers;
}

function scrollersBehindTheMenu(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window.omnileafScrollers ?? []).map((element) =>
      element.isConnected
        ? `${element.tagName.toLowerCase()} at ${String(element.scrollLeft)},${String(element.scrollTop)}${
            element.scrollHeight > element.clientHeight ||
            element.scrollWidth > element.clientWidth
              ? " can scroll"
              : ""
          }`
        : "gone",
    ),
  );
}

function twoFrames(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

async function settleMenu(menu: Locator): Promise<void> {
  await expect(menu).toBeVisible();
  await menu.evaluate(async (element) => {
    await Promise.all(
      [
        ...element.getAnimations(),
        ...(element.closest("[role=dialog]")?.getAnimations() ?? []),
      ].map((animation) => animation.finished),
    );
  });
}

async function checkHit(target: Locator, point: Point): Promise<void> {
  expect(
    await target.evaluate(
      (element, { x, y }) => element.contains(document.elementFromPoint(x, y)),
      point,
    ),
  ).toBe(true);
}

async function expectScrollAfterClosing(
  shown: OpenMenu,
  point: Point,
  gesture: () => Promise<void>,
): Promise<void> {
  await closeTheMenu(shown);
  await twoFrames(shown.page);
  const scroller = await shown.page.evaluateHandle(({ x, y }) => {
    let element = document.elementFromPoint(x, y);
    while (element) {
      if (
        element.scrollHeight > element.clientHeight &&
        ["auto", "scroll"].includes(getComputedStyle(element).overflowY)
      ) {
        return element;
      }
      element = element.parentElement;
    }
    throw new Error("No scrollable surface under the gesture");
  }, point);
  const offset = () => scroller.evaluate((element) => element.scrollTop);
  const before = await offset();
  await gesture();
  await expect.poll(offset).toBeGreaterThan(before);
  await scroller.dispose();
}

async function middleOf(locator: Locator): Promise<Point> {
  const box = await boxOf(locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function dragAFinger(page: Page, start: Point, by: Point): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [start],
  });
  for (let step = 1; step <= DRAG_STEPS; step += 1) {
    await devtools.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: start.x + (by.x * step) / DRAG_STEPS,
          y: start.y + (by.y * step) / DRAG_STEPS,
        },
      ],
    });
  }
  await devtools.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await devtools.detach();
}

async function turnAWheel(page: Page, over: Point): Promise<void> {
  await page.mouse.move(over.x, over.y);
  await page.mouse.wheel(0, WHEEL_PX);
}

/** A height beyond the open menu with room to land on, above it or below it. */
async function pastTheMenu({ page, menu, dragUp }: OpenMenu): Promise<number> {
  const { y, height } = await boxOf(menu);
  if (dragUp) return y / 2;
  const below = (page.viewportSize()?.height ?? 0) - (y + height);
  return below > y ? y + height + below / 2 : y / 2;
}

async function closeTheMenu(shown: OpenMenu): Promise<void> {
  if ((await shown.menu.count()) > 0) {
    await shown.page.keyboard.press("Escape");
  }
  await expect(shown.menu).toHaveCount(0);
}

async function openReader(page: Page, look: object): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      localStorage.setItem(key, value);
    },
    { key: READER_LOOK_KEY, value: JSON.stringify(look) },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

const KINDS: readonly MenuKind[] = [
  {
    name: "the Library's More menu",
    open: async (page) => {
      const library = await openFakeApp(
        page.context(),
        sampleLibraryOn("android"),
      );
      await serveSampleArt(library);
      await library.goto("/");
      const covers = library.getByRole("list", { name: "Series" });
      await expect(covers.getByRole("link").first()).toBeVisible();
      await library
        .getByRole("button", { name: "More for the library", exact: true })
        .click();
      const menu = library.getByRole("menu");
      return {
        page: library,
        dragUp: true,
        menu,
        dragChoice: menu.getByRole("menuitem").last(),
        outside: () => middleOf(covers.getByRole("link").nth(2)),
      };
    },
  },
  {
    name: "the reader's More menu",
    open: async (page) => {
      const viewport = { width: 520, height: 700 };
      await page.setViewportSize(viewport);
      await openReader(page, { fit: "width" });
      await pressControl(page.getByRole("button", { name: READER_MORE }));
      const menu = page.getByRole("menu");
      return {
        page,
        menu,
        dragChoice: menu.getByRole("menuitem").first(),
        backdrop: page.locator("[data-dialog-overlay]"),
        outside: async () => {
          const header = await boxOf(page.locator("main > header"));
          const sheet = await boxOf(page.getByRole("dialog"));
          return {
            x: viewport.width / 2,
            y: (header.y + header.height + sheet.y) / 2,
          };
        },
      };
    },
  },
  {
    name: "the Reading mode select",
    open: async (page) => {
      await page.setViewportSize(SHORT_WINDOW);
      await openReader(page, {});
      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      await panelAtRest(page);
      const sheet = page.getByRole("dialog", { name: "Reading settings" });
      await sheet.getByRole("button", { name: "Expand", exact: true }).tap();
      await settle(sheet);
      const select = sheet.locator("[data-reading-mode]");
      await select.click();
      const menu = page.getByRole("listbox", { name: "Reading mode" });
      return {
        page,
        menu,
        dragChoice: menu.getByRole("option").first(),
        outside: () => middleOf(select),
      };
    },
  },
];

test.describe(
  "the page under an open menu on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's own menus and selects");
    });

    for (const kind of KINDS) {
      test(`stays put under ${kind.name} for a drag outside it, and scrolls for that drag once it closes`, async ({
        page,
      }) => {
        const shown = await kind.open(page);
        await settleMenu(shown.menu);
        const before = await watchScrollersBehindTheMenu(shown.page);
        const outside = await shown.outside();
        await checkHit(
          shown.backdrop ?? shown.page.locator("[data-menu-shield]:visible"),
          outside,
        );

        await dragAFinger(shown.page, outside, {
          x: 0,
          y: -Math.min(DRAG_PX, outside.y / 2),
        });

        await twoFrames(shown.page);
        expect(await scrollersBehindTheMenu(shown.page)).toEqual(before);
        await expectScrollAfterClosing(shown, outside, () =>
          dragAFinger(shown.page, outside, {
            x: 0,
            y: -Math.min(DRAG_PX, outside.y / 2),
          }),
        );
      });

      test(`stays put under ${kind.name} for a drag that starts on it and leaves it`, async ({
        page,
      }) => {
        const shown = await kind.open(page);
        await settleMenu(shown.menu);
        const before = await watchScrollersBehindTheMenu(shown.page);
        const start = await middleOf(shown.dragChoice);

        const drag = { x: 0, y: (await pastTheMenu(shown)) - start.y };
        await checkHit(shown.menu, start);
        await dragAFinger(shown.page, start, drag);

        await twoFrames(shown.page);
        expect(await scrollersBehindTheMenu(shown.page)).toEqual(before);
        if (shown.dragUp) {
          await expectScrollAfterClosing(shown, start, () =>
            dragAFinger(shown.page, start, drag),
          );
        }
      });

      test(`stays put under ${kind.name} for a wheel over the page or the menu, and scrolls for it once it closes`, async ({
        page,
      }) => {
        const shown = await kind.open(page);
        await settleMenu(shown.menu);
        const before = await watchScrollersBehindTheMenu(shown.page);
        const outside = await shown.outside();
        await checkHit(
          shown.backdrop ?? shown.page.locator("[data-menu-shield]:visible"),
          outside,
        );

        await turnAWheel(shown.page, outside);
        const inside = await middleOf(shown.menu);
        await checkHit(shown.menu, inside);
        await turnAWheel(shown.page, inside);

        await expect(shown.menu).toBeVisible();
        await twoFrames(shown.page);
        expect(await scrollersBehindTheMenu(shown.page)).toEqual(before);
        await expectScrollAfterClosing(shown, outside, () =>
          turnAWheel(shown.page, outside),
        );
      });
    }
  },
);
