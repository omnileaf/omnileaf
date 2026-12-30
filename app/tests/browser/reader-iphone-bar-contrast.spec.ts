import type { Page } from "@playwright/test";

import { fakeProtocolRoute } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { jump } from "./jump-to-page.ts";
import { barInks, type Ink } from "./reader-bar-inks.ts";
import {
  BOOK_ID,
  holdControls,
  READER_MORE,
  readerBackend,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";

const SETTINGS_KEY = "omnileaf.readerSettings.all";
const PAGES = { white: "#ffffff", grey: "#808080", black: "#000000" } as const;
const LOOKS = [
  { name: "dark bars", colorScheme: "dark", controls: "dark" },
  { name: "light bars", colorScheme: "light", controls: "matchApp" },
] as const;
const READ_AT = { words: 4.5, icon: 3 } as const satisfies Record<
  Ink["kind"],
  number
>;
const SAVED_PAGE = 14;
const JUMPED_TO = "20";

testOnlyInItsWebview("ios");

test.use({
  platform: "ios",
  viewport: { width: 390, height: 844 },
  backend: {
    ...readerBackend({ ...DEFAULT_BACKEND, appInfo: () => fakeAppInfo("ios") }),
    openBook: () => ({
      ...readerBook({
        reading: { state: "started", page: SAVED_PAGE },
        startPage: SAVED_PAGE - 1,
      }),
      secondsPerPage: 60,
    }),
  },
});

/** Opens the book on pages of one colour from edge to edge, with every quick setting that can be lit switched on. */
async function openOnPagesOf(
  page: Page,
  background: keyof typeof PAGES,
  controls: (typeof LOOKS)[number]["controls"],
): Promise<void> {
  await page.addInitScript(
    ({ key, look }) => {
      localStorage.setItem(key, look);
    },
    {
      key: SETTINGS_KEY,
      look: JSON.stringify({
        background,
        controls,
        light: { isOn: true, brightness: 100, warmth: 0 },
      }),
    },
  );
  await servePages(page);
  await page.route(fakeProtocolRoute("omni"), (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="2700"><rect width="1800" height="2700" fill="${PAGES[background]}"/></svg>`,
    }),
  );
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

function hardToRead(inks: readonly Ink[]): Ink[] {
  return inks.filter(({ kind, contrast }) => contrast < READ_AT[kind]);
}

for (const { name, colorScheme, controls } of LOOKS) {
  test.describe(`an iPhone's ${name}`, { tag: "@native" }, () => {
    test.use({ colorScheme });

    for (const background of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
      for (const scale of [1, LARGEST_TEXT_SCALE]) {
        test(`can be read over a ${background} page at ${String(scale * 100)}% text`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openOnPagesOf(page, background, controls);
          await holdControls(page.getByRole("button", { name: READER_MORE }));
          await jump(page, JUMPED_TO);
          await holdControls(page.getByRole("button", { name: READER_MORE }));
          const back = page.getByRole("button", {
            name: `Return to page ${String(SAVED_PAGE)}`,
          });
          await expect(back).toBeVisible();
          await settle(page.locator("main > header"));
          const lower = page.locator("main > div:has(input[type=range])");
          const bars = page.locator("main > header").or(lower);

          const inks = await barInks(page, bars);
          expect(inks.map((ink) => ink.name)).toEqual(
            expect.arrayContaining([
              "Sample Series 01",
              "Left to right",
              `${JUMPED_TO} / 30`,
              `Return to page ${String(SAVED_PAGE)}`,
            ]),
          );
          expect(hardToRead(inks)).toEqual([]);

          const slider = await lower.locator("input[type=range]").boundingBox();
          if (slider === null) {
            throw new Error("the slider has no box");
          }
          const middle = slider.y + slider.height / 2;
          await page.mouse.move(slider.x + slider.width / 2, middle);
          await page.mouse.down();
          await page.mouse.move(slider.x + slider.width / 3, middle);
          await expect(lower.getByRole("list")).toBeVisible();
          await settle(lower);
          expect(hardToRead(await barInks(page, lower))).toEqual([]);
          await page.mouse.up();

          const count = page.locator("[data-reader-resting-count]");
          await page
            .getByRole("button", { name: "Hide the controls", exact: true })
            .dispatchEvent("click", { detail: 1 });
          await expect(count).toBeVisible();
          await expect(page.locator("main > header")).toHaveCSS("opacity", "0");
          expect(hardToRead(await barInks(page, count.locator("..")))).toEqual(
            [],
          );
        });
      }
    }
  });
}
