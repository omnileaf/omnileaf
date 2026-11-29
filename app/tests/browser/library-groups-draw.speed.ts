import type { Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { median } from "./median.ts";
import { sampleSeries } from "./series-catalog.ts";

const WRITER_COUNT = 300;
const EVERY_SECTION_DRAWN_BUDGET_MS = 3000;
const WARM_UP_OPENINGS = 1;
const OPENINGS = 3;

declare global {
  interface Window {
    __omnileafEverySectionDrawnAt?: number | undefined;
  }
}

function writerName(number: number): string {
  return `Author ${String(number).padStart(3, "0")}`;
}

const WRITERS = Array.from({ length: WRITER_COUNT }, (_, index) => ({
  name: writerName(index + 1),
  seriesCount: 1,
}));

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: sampleSeries(WRITER_COUNT), next: null }),
    librarySeriesCount: () => WRITER_COUNT,
    libraryWriters: () => ({ writers: WRITERS, next: null }),
    writerSeries: (writer) => ({
      series: sampleSeries(1, Number(writer.slice(-3))),
      next: null,
    }),
    writerSeriesCount: () => 1,
    libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" }),
  },
});

function timeEverySectionDrawn(sections: number): void {
  const isEverySectionDrawn = (): boolean =>
    [
      ...document.querySelectorAll(
        "section[aria-labelledby] ul[aria-label='Series']",
      ),
    ].filter(
      (grid) =>
        grid.parentElement instanceof HTMLElement &&
        grid.parentElement.style.getPropertyValue("--rows-size") !== "",
    ).length >= sections;
  const watch = (): void => {
    if (!isEverySectionDrawn()) {
      requestAnimationFrame(watch);
      return;
    }
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.__omnileafEverySectionDrawnAt = performance.now();
      });
    });
  };
  requestAnimationFrame(watch);
}

async function openTheGroupedLibraryTimed(page: Page): Promise<number> {
  await page.goto("/");
  const drawn = await page.waitForFunction(
    () => window.__omnileafEverySectionDrawnAt,
  );
  return Number(await drawn.jsonValue());
}

test("draws every section of a library grouped by three hundred writers within the budget", async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(timeEverySectionDrawn, WRITER_COUNT);
  const timings: number[] = [];

  for (let opening = 0; opening < WARM_UP_OPENINGS; opening += 1) {
    await openTheGroupedLibraryTimed(page);
  }
  for (let opening = 0; opening < OPENINGS; opening += 1) {
    timings.push(await openTheGroupedLibraryTimed(page));
  }

  await expect(
    page.getByRole("region", { name: writerName(WRITER_COUNT) }),
  ).toBeAttached();
  const description = `median ${median(timings).toFixed(0)} ms of ${timings.map((ms) => `${ms.toFixed(0)} ms`).join(", ")}, budget ${String(EVERY_SECTION_DRAWN_BUDGET_MS)} ms`;
  test.info().annotations.push({ type: "every section drawn", description });
  process.stdout.write(`every section drawn: ${description}\n`);
  expect(median(timings), description).toBeLessThanOrEqual(
    EVERY_SECTION_DRAWN_BUDGET_MS,
  );
});
