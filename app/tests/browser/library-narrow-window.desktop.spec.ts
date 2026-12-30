import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(12);
const SMALLEST_WINDOW = { width: 360, height: 480 } as const;

test.use({
  viewport: SMALLEST_WINDOW,
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
    libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, showsItemCounts: true }),
  },
});

for (const platform of ["linux", "macos", "windows"] as const) {
  test.describe(`the smallest window on ${platform}`, () => {
    test.use({ platform });

    test("keeps the Library title, its whole count and its buttons inside the bar", async ({
      page,
    }) => {
      await page.goto("/");
      const bar = page.locator("[data-page-toolbar]");
      const title = bar.getByRole("heading", { level: 1, name: "Library" });
      const count = bar.getByText("12 series");
      await expect(title).toBeVisible();
      await expect(count).toBeAttached();

      const barBox = await boxOf(bar);
      for (const part of [title, count, bar.getByRole("button").last()]) {
        const box = await boxOf(part);
        expect(box.y).toBeGreaterThanOrEqual(barBox.y);
        expect(box.y + box.height).toBeLessThanOrEqual(
          barBox.y + barBox.height,
        );
      }
      for (const words of [title, count.locator("..")]) {
        expect(
          await words.evaluate(
            ({ scrollWidth, clientWidth }) => scrollWidth - clientWidth,
          ),
        ).toBeLessThanOrEqual(0);
      }
      expect((await boxOf(count)).y).toBeGreaterThan((await boxOf(title)).y);
    });
  });
}
