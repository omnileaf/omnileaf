import type { Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { holdToBudget } from "./hold-to-budget.ts";
import { median } from "./median.ts";
import { sampleSeries } from "./series-catalog.ts";

const WRITER_COUNT = 300;
const EVERY_SECTION_DRAWN_BUDGET_MS = 300;
const WARM_UP_OPENINGS = 1;
const OPENINGS = 3;

const LISTING_COMMAND = "library_writers";

declare global {
  interface Window {
    __omnileafListingAnsweredAt?: number | undefined;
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

function noteTheListingAnswer(command: string): void {
  const internals: unknown = Reflect.get(window, "__TAURI_INTERNALS__");
  const invoke: unknown =
    typeof internals === "object" && internals !== null
      ? Reflect.get(internals, "invoke")
      : undefined;
  if (
    typeof internals !== "object" ||
    internals === null ||
    typeof invoke !== "function"
  ) {
    throw new Error("the page has no fake backend to time");
  }
  Reflect.set(
    internals,
    "invoke",
    async (asked: string, args: unknown): Promise<unknown> => {
      const answer: unknown = await Reflect.apply(invoke, internals, [
        asked,
        args,
      ]);
      if (asked === command) {
        window.__omnileafListingAnsweredAt ??= performance.now();
      }
      return answer;
    },
  );
}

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

async function drawTheGroupedLibraryTimed(page: Page): Promise<number> {
  await page.goto("/");
  const drawn = await page.waitForFunction(() =>
    window.__omnileafEverySectionDrawnAt === undefined ||
    window.__omnileafListingAnsweredAt === undefined
      ? undefined
      : window.__omnileafEverySectionDrawnAt -
        window.__omnileafListingAnsweredAt,
  );
  return Number(await drawn.jsonValue());
}

test("draws every section of a library grouped by three hundred writers within the budget once the writers are listed", async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(noteTheListingAnswer, LISTING_COMMAND);
  await page.addInitScript(timeEverySectionDrawn, WRITER_COUNT);
  const timings: number[] = [];
  const added: string[] = [];
  await page.addInitScript((by) => {
    localStorage.setItem("trial-slowed-by", by);
  }, process.env["TRIAL_SLOWED_BY"] ?? "");

  for (let opening = 0; opening < WARM_UP_OPENINGS; opening += 1) {
    await drawTheGroupedLibraryTimed(page);
  }
  for (let opening = 0; opening < OPENINGS; opening += 1) {
    timings.push(await drawTheGroupedLibraryTimed(page));
    added.push(
      await page.evaluate(
        () => document.documentElement.dataset["trialAdded"] ?? "0",
      ),
    );
  }

  process.stdout.write(`trial slowdown added ms ${added.join(", ")}\n`);
  await expect(
    page.getByRole("region", { name: writerName(WRITER_COUNT) }),
  ).toBeAttached();
  holdToBudget({
    name: "every section drawn",
    statistic: "median",
    figure: median(timings),
    unit: "ms",
    detail: `of ${timings.map((ms) => `${ms.toFixed(0)} ms`).join(", ")}`,
    budget: EVERY_SECTION_DRAWN_BUDGET_MS,
  });
});
