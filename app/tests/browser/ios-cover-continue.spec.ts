import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryDisplay,
} from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  targetOf,
  test,
  tokenColour,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const BOOK = "5a4d1e00-0000-4000-8001-000004000003";
const LIBRARY = sampleSeries(4).map((series) => ({
  ...series,
  continuesFrom: BOOK,
}));
const DISC = 34;
const TOUCH_TARGET = 44;
const DISPLAYS = ["grid", "compact"] satisfies LibraryDisplay[];

test.describe(
  "the Continue circle on an iPhone's covers",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "ios", "the iPhone's own look");
    });

    for (const display of DISPLAYS) {
      test.describe(`in the ${display} view`, () => {
        test.use({
          backend: {
            ...DEFAULT_BACKEND,
            librarySeries: () => ({ series: LIBRARY, next: null }),
            librarySeriesCount: () => LIBRARY.length,
            libraryView: () => ({
              ...DEFAULT_LIBRARY_VIEW,
              display,
              onCovers: {
                ...DEFAULT_LIBRARY_VIEW.onCovers,
                showsContinueButton: true,
              },
            }),
          },
        });

        test("is as pale as the covers' badges, around a filled dark triangle", async ({
          page,
        }) => {
          await page.goto("/");
          const disc = page.getByRole("link", { name: /^Continue/ }).first();
          const box = await boxOf(disc);

          expect(box.width).toBe(DISC);
          expect(box.height).toBe(DISC);
          expect((await targetOf(disc)).height).toBeGreaterThanOrEqual(
            TOUCH_TARGET,
          );
          await expect(disc).toHaveCSS(
            "background-color",
            await tokenColour(page, "--native-color-cover-badge"),
          );
          await expect(disc.locator("[data-icon=play]:visible")).toHaveCSS(
            "color",
            await tokenColour(page, "--native-color-on-cover-badge"),
          );
          await expect(disc.locator("svg, [data-icon]:visible")).toHaveCount(1);
        });
      });
    }
  },
);
