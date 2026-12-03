import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { entry } from "./history-entries.ts";
import { median } from "./median.ts";

const ROWS = 50;
const HOUR_MS = 3_600_000;
const ROW_SPACING_MS = 7 * HOUR_MS;
const NEWEST_READ_MS = Date.UTC(2026, 9, 8, 21);
const WARM_UP_INSERTS = 5;
const TIMED_INSERTS = 31;
const RESTYLE_BUDGET_MS = 2.5;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    readingHistory: () => ({
      entries: Array.from({ length: ROWS }, (_, index) =>
        entry(
          index + 1,
          new Date(NEWEST_READ_MS - index * ROW_SPACING_MS).toISOString(),
          { state: "page", page: 3, pageCount: 24 },
        ),
      ),
      next: null,
    }),
  },
});

function timeRowInserts({
  warmUps,
  timed,
}: {
  warmUps: number;
  timed: number;
}): number[] {
  const row = document.querySelector("a[data-history-book]")?.closest("li");
  const list = row?.parentElement;
  if (
    row === null ||
    row === undefined ||
    list === null ||
    list === undefined
  ) {
    throw new Error("History shows no row to copy");
  }
  const timeOneInsert = (): number => {
    const copy = row.cloneNode(true);
    if (!(copy instanceof HTMLElement)) {
      throw new Error("a copied History row is not an element");
    }
    const start = performance.now();
    list.append(copy);
    void getComputedStyle(copy).getPropertyValue("color");
    const took = performance.now() - start;
    copy.remove();
    void getComputedStyle(list).getPropertyValue("color");
    return took;
  };
  for (let insert = 0; insert < warmUps; insert += 1) {
    timeOneInsert();
  }
  return Array.from({ length: timed }, timeOneInsert);
}

test("restyles one row inserted into fifty History rows within the budget", async ({
  page,
}) => {
  await page.goto("/history");
  await expect(page.locator("a[data-history-book]")).toHaveCount(ROWS);

  const timings = await page.evaluate(timeRowInserts, {
    warmUps: WARM_UP_INSERTS,
    timed: TIMED_INSERTS,
  });

  const description = `median ${median(timings).toFixed(2)} ms over ${String(TIMED_INSERTS)} inserts, budget ${String(RESTYLE_BUDGET_MS)} ms`;
  test.info().annotations.push({ type: "row insert restyle", description });
  process.stdout.write(`row insert restyle: ${description}\n`);
  expect(median(timings), description).toBeLessThanOrEqual(RESTYLE_BUDGET_MS);
});
