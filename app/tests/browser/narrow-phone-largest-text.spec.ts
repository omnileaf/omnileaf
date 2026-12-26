import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { type Screen, SCREENS, visit } from "./screens.ts";
import { devToolsFinger } from "./touch-finger.ts";

const PHONES = ["android", "ios"] as const;
type Phone = (typeof PHONES)[number];
const WIDTHS = [320, 360] as const;
const HEIGHT = 640;
const ANDROID_LARGEST_PERCENT = 200;
const SUBPIXEL = 0.5;
const FITTING_SCREENS = {
  android: [
    "library a newer Omnileaf wrote",
    "library that couldn't be opened",
    "series details",
    "series details adding a person",
  ],
  ios: [
    "series",
    "series with a long title",
    "series with its More menu open",
    "series with its sort menu open",
  ],
} as const satisfies Record<Phone, readonly string[]>;
const HELD_CONTROLS = [
  { role: "link", name: /^Back to / },
  { role: "link", name: /^Next chapter/ },
  { role: "button", name: /^Bookmark this page/ },
  { role: "button", name: "Reading settings" },
] as const;

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen is called ${name}`);
  }
  return found;
}

function atTheLargestSystemText(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    watchSystemFontScale: async (channel) => {
      await channel.send(ANDROID_LARGEST_PERCENT);
      return null;
    },
  };
}

/** The largest text a person can set: Android's own over the app's, which its web view draws as a zoom of the type alone, and the top of the range the app follows on an iPhone. */
async function growTextToTheLargest(page: Page, phone: Phone): Promise<void> {
  if (phone === "ios") {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    return;
  }
  await page.addInitScript((percent) => {
    localStorage.setItem("omnileaf.textSize", "largest");
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = `html { text-size-adjust: ${String(percent)}%; }`;
      document.head.append(style);
    });
  }, ANDROID_LARGEST_PERCENT);
}

async function expectNothingPastTheWindow(
  page: Page,
  width: number,
): Promise<void> {
  expect(await sidewaysOverflow(page, "body")).toEqual([]);
  expect(await page.evaluate(() => window.innerWidth)).toBe(width);
}

async function expectWithinTheWindow(
  part: Locator,
  width: number,
): Promise<void> {
  const box = await boxOf(part);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + SUBPIXEL);
}

async function hold(control: Locator, phone: Phone): Promise<void> {
  if (phone === "ios") {
    await control.hover();
    return;
  }
  const { x, y, width, height } = await boxOf(control);
  await devToolsFinger(
    control.page(),
    { x: x + width / 2, y: y + height / 2 },
    { steps: 1 },
  );
}

function label(page: Page): Locator {
  return page.locator("[data-tooltip-content]");
}

for (const phone of PHONES) {
  test.describe(
    `with the largest text on a narrow ${phone} phone`,
    { tag: "@native" },
    () => {
      test.beforeEach(async ({ platform, page }) => {
        test.skip(platform !== phone, "each phone in its own web view");
        await growTextToTheLargest(page, phone);
      });

      for (const width of WIDTHS) {
        test.describe(`${String(width)} wide`, () => {
          test.use({ viewport: { width, height: HEIGHT } });

          test.describe("in the reader", () => {
            test.use({
              backend: atTheLargestSystemText(
                readerBackend(
                  phone === "ios" ? onPlatform("ios").backend : DEFAULT_BACKEND,
                ),
              ),
            });

            test.beforeEach(async ({ page }) => {
              await servePages(page);
              await page.goto(`/read/${BOOK_ID}`);
              await waitForTheBook(page);
              const settings = page.getByRole("button", {
                name: "Reading settings",
                exact: true,
              });
              if (!(await settings.isVisible())) {
                await page.keyboard.press("m");
              }
              await expect(settings).toBeVisible();
            });

            test("keeps the page and both bars to the window", async ({
              page,
            }) => {
              await expectNothingPastTheWindow(page, width);
              for (const bar of [
                page.locator("main header").first(),
                page.getByRole("group", { name: "Quick settings" }),
                page.getByRole("slider", { name: /page/i }).first(),
              ]) {
                await expectWithinTheWindow(bar, width);
              }
            });

            for (const { role, name } of HELD_CONTROLS) {
              test(`keeps the label of ${String(name)} to the window`, async ({
                page,
              }) => {
                await hold(
                  page.getByRole(role, { name, exact: true }).first(),
                  phone,
                );
                await expect(label(page)).toBeVisible();
                await settle(label(page));

                await expectNothingPastTheWindow(page, width);
                await expectWithinTheWindow(label(page), width);
              });
            }

            test("keeps Reading settings to the window when a key opens it", async ({
              page,
            }) => {
              await page
                .getByRole("button", { name: "Reading settings", exact: true })
                .focus();
              await page.keyboard.press("Enter");
              const sheet = page.getByRole("dialog", {
                name: "Reading settings",
              });
              await settle(sheet);
              if (phone === "android") {
                await expect(label(page)).toBeVisible();
                await expectWithinTheWindow(label(page), width);
              }

              await expectNothingPastTheWindow(page, width);
              await expectWithinTheWindow(sheet, width);
            });
          });

          for (const name of FITTING_SCREENS[phone]) {
            const screen = screenNamed(name);

            test.describe(name, () => {
              test.use({
                backend: atTheLargestSystemText(screen.backend(phone)),
              });

              test("stays within the window's width", async ({ page }) => {
                await visit(page, screen, phone);

                await expectNothingPastTheWindow(page, width);
              });
            });
          }
        });
      }
    },
  );
}
