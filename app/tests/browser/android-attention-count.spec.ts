import type { Locator } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  MISSING_COMICS,
  setTextScale,
  test,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);
const COUNTS = [1, 23, 100];
const TEXT_SCALES = [1, 1.3, LARGEST_TEXT_SCALE];
const HALF_A_PIXEL = 0.5;
const ICON_FOOT = 10;
const WINDOWS = [
  { name: "a phone upright", width: 412, height: 915 },
  { name: "a phone on its side", width: 915, height: 412 },
  { name: "a tablet", width: 820, height: 1180 },
];

/** By how much a badge is too small for its own count, across and along the lines of its text. */
function lackingRoom(badge: Locator): Promise<Record<string, number>> {
  return badge.evaluate((element, tolerance) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const words = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const line = Number.parseFloat(getComputedStyle(element).lineHeight);
    return Object.fromEntries(
      Object.entries({
        left: box.left - words.left,
        right: words.right - box.right,
        height: line - box.height,
      }).filter(([, lacking]) => lacking > tolerance),
    );
  }, HALF_A_PIXEL);
}

for (const count of COUNTS) {
  test.describe(
    `a count of ${String(count)} beside Needs attention`,
    { tag: "@native" },
    () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySeries: pagedSeries(() => LIBRARY),
          librarySeriesCount: () => LIBRARY.length,
          missingLibraryFolders: () =>
            Array.from({ length: count }, (_, at) => ({
              ...MISSING_COMICS,
              folder: {
                ...MISSING_COMICS.folder,
                id: `5a4d1e00-0000-4000-8002-${String(at).padStart(12, "0")}`,
              },
            })),
        },
      });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's red count");
      });

      for (const { name, width, height } of WINDOWS) {
        for (const scale of TEXT_SCALES) {
          test(`leaves the foot of the warning icon in sight at ${String(scale * 100)}% text on ${name}`, async ({
            page,
          }) => {
            await page.setViewportSize({ width, height });
            await setTextScale(page, scale);
            await page.goto("/");
            const button = page
              .getByRole("main")
              .getByRole("button", { name: /need.*attention/iu });

            const icon = await boxOf(button.locator("svg, [data-icon]"));
            const badge = await boxOf(button.locator("[data-slot=badge]"));

            expect(icon.y + icon.height - (badge.y + badge.height)).toBeCloseTo(
              ICON_FOOT,
              0,
            );
            expect(badge.y).toBeGreaterThanOrEqual(0);
          });

          test(`stays inside its badge at ${String(scale * 100)}% text on ${name}`, async ({
            page,
          }) => {
            await page.setViewportSize({ width, height });
            await setTextScale(page, scale);
            for (const path of ["/", "/settings"]) {
              await page.goto(path);
              const badges = page
                .getByRole("button", { name: /need.*attention/iu })
                .locator("[data-slot=badge]")
                .filter({ visible: true });
              await expect(badges.first()).toHaveText(String(count));

              for (const badge of await badges.all()) {
                expect(await lackingRoom(badge), path).toEqual({});
                const box = await boxOf(badge);
                expect(box.width, path).toBeGreaterThanOrEqual(
                  box.height - HALF_A_PIXEL,
                );
              }
            }
          });
        }
      }
    },
  );
}
