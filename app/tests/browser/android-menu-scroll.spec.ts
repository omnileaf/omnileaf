import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  openFakeApp,
  test,
} from "./fixtures.ts";
import { OPEN_MENU } from "./open-menu.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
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
  readonly firstChoice: Locator;
  readonly outside: Locator;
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
async function pastTheMenu({ page, menu }: OpenMenu): Promise<number> {
  const { y, height } = await boxOf(menu);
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
        menu,
        firstChoice: menu.getByRole("menuitem").first(),
        outside: covers.getByRole("link").nth(2),
      };
    },
  },
  {
    name: "the reader's More menu",
    open: async (page) => {
      await page.setViewportSize(SHORT_WINDOW);
      await openReader(page, { fit: "width" });
      await page.getByRole("button", { name: READER_MORE }).click();
      const menu = page.getByRole("menu");
      return {
        page,
        menu,
        firstChoice: menu.getByRole("menuitem").first(),
        outside: page.locator("[data-shown-page]"),
      };
    },
  },
  {
    name: "the Reading mode select",
    open: async (page) => {
      await page.setViewportSize(SHORT_WINDOW);
      await openReader(page, {});
      await page
        .getByRole("button", { name: "Reading settings", exact: true })
        .click();
      const sheet = page.getByRole("dialog", { name: "Reading settings" });
      await sheet.getByRole("combobox", { name: "Reading mode" }).click();
      const menu = page.getByRole("listbox", { name: "Reading mode" });
      return {
        page,
        menu,
        firstChoice: menu.getByRole("option").first(),
        outside: sheet.getByRole("radio", { name: "Two pages" }),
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
        await expect(shown.menu).toBeVisible();
        const before = await watchScrollersBehindTheMenu(shown.page);
        const outside = await middleOf(shown.outside);

        await dragAFinger(shown.page, outside, { x: 0, y: -DRAG_PX });

        await twoFrames(shown.page);
        expect(await scrollersBehindTheMenu(shown.page)).toEqual(before);
        await closeTheMenu(shown);
        await dragAFinger(shown.page, outside, { x: 0, y: -DRAG_PX });
        await expect
          .poll(() => scrollersBehindTheMenu(shown.page))
          .not.toEqual(before);
      });

      test(`stays put under ${kind.name} for a drag that starts on it and leaves it`, async ({
        page,
      }) => {
        const shown = await kind.open(page);
        await expect(shown.menu).toBeVisible();
        const before = await watchScrollersBehindTheMenu(shown.page);
        const start = await middleOf(shown.firstChoice);

        await dragAFinger(shown.page, start, {
          x: 0,
          y: (await pastTheMenu(shown)) - start.y,
        });

        await twoFrames(shown.page);
        expect(await scrollersBehindTheMenu(shown.page)).toEqual(before);
      });

      test(`stays put under ${kind.name} for a wheel over the page or the menu, and scrolls for it once it closes`, async ({
        page,
      }) => {
        const shown = await kind.open(page);
        await expect(shown.menu).toBeVisible();
        const before = await watchScrollersBehindTheMenu(shown.page);
        const outside = await middleOf(shown.outside);

        await turnAWheel(shown.page, outside);
        await turnAWheel(shown.page, await middleOf(shown.menu));

        await expect(shown.menu).toBeVisible();
        await twoFrames(shown.page);
        expect(await scrollersBehindTheMenu(shown.page)).toEqual(before);
        await closeTheMenu(shown);
        await turnAWheel(shown.page, outside);
        await expect
          .poll(() => scrollersBehindTheMenu(shown.page))
          .not.toEqual(before);
      });
    }
  },
);
