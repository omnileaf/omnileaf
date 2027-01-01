import type { Locator, Page } from "@playwright/test";

import { expect, framesOrAMomentPassed } from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

export const DEEP = 1500;
const SLACK_PX = 2;
const ROOM_ABOVE_PX = 8;
const UNHURRIED_MS = 500;
const REACHED_WITHIN_MS = 20_000;

export function idOf(number: number): string {
  return sampleSeries(1, number)[0]?.id ?? "";
}

export function tile(page: Page, number: number): Locator {
  return page.locator(`main [data-series-id="${idOf(number)}"]`);
}

export async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(tile(page, 1)).toBeVisible();
}

/** Scrolls the way a reader flinging down does, until the row holding the series sits just under whatever covers the top of the list. */
export async function scrollToTop(
  page: Page,
  number: number,
  position = number,
): Promise<void> {
  await expect
    .poll(
      () =>
        page.getByRole("main").evaluate(
          (main, { id, index, above }) => {
            const rows = [
              ...main.querySelectorAll<HTMLElement>("li[aria-posinset]"),
            ];
            const first = rows[0];
            const next = rows.find(
              (row) =>
                first !== undefined &&
                row.getBoundingClientRect().top >
                  first.getBoundingClientRect().top + 1,
            );
            if (first === undefined || next === undefined) {
              return Number.POSITIVE_INFINITY;
            }
            const columns = rows.indexOf(next);
            const stride =
              next.getBoundingClientRect().top -
              first.getBoundingClientRect().top;
            const found = main
              .querySelector(`[data-series-id="${id}"]`)
              ?.closest("li");
            const top =
              found?.getBoundingClientRect().top ??
              first.getBoundingClientRect().top +
                (Math.floor(index / columns) -
                  Math.floor(
                    (Number(first.getAttribute("aria-posinset")) - 1) / columns,
                  )) *
                  stride;
            const view = main.getBoundingClientRect();
            const covered = Math.max(
              view.top,
              ...[
                ...main.querySelectorAll(
                  ":scope > *, [data-page-wrapper] [data-page-wrapper] > *",
                ),
              ]
                .filter((bar) => getComputedStyle(bar).position === "sticky")
                .map((bar) => bar.getBoundingClientRect())
                .filter((bar) => bar.top < view.top + view.height / 2)
                .map((bar) => bar.bottom),
            );
            const distance = top - covered - above;
            main.scrollBy(0, distance);
            return found === undefined || found === null
              ? Number.POSITIVE_INFINITY
              : Math.abs(distance);
          },
          { id: idOf(number), index: position - 1, above: ROOM_ABOVE_PX },
        ),
      { timeout: REACHED_WITHIN_MS },
    )
    .toBeLessThan(SLACK_PX);
  await framesOrAMomentPassed(page);
}

/** Where the bars pinned over the start of the list end. */
export function bottomOfBars(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => {
    const view = main.getBoundingClientRect();
    return Math.max(
      view.top,
      ...[
        ...main.querySelectorAll(
          ":scope > *, [data-page-wrapper] [data-page-wrapper] > *",
        ),
      ]
        .filter((bar) => getComputedStyle(bar).position === "sticky")
        .map((bar) => bar.getBoundingClientRect())
        .filter((bar) => bar.top < view.top + view.height / 2)
        .map((bar) => bar.bottom),
    );
  });
}

export interface SeenRow {
  readonly numbers: readonly number[];
  readonly top: number;
}

export async function rowOf(page: Page, number: number): Promise<SeenRow> {
  const row = await page.getByRole("main").evaluate((main, id) => {
    const found = main.querySelector(`[data-series-id="${id}"]`)?.closest("li");
    if (found === undefined || found === null) {
      return undefined;
    }
    const { top } = found.getBoundingClientRect();
    const numbers = [...main.querySelectorAll("li[aria-posinset]")]
      .filter((row) => Math.abs(row.getBoundingClientRect().top - top) < 1)
      .map((row) =>
        Number(
          row
            .querySelector("[data-series-id]")
            ?.getAttribute("data-series-id")
            ?.slice(-12),
        ),
      );
    return { numbers, top };
  }, idOf(number));
  return row ?? { numbers: [], top: Number.NaN };
}

export interface Anchor {
  readonly number: number;
  readonly top: number;
}

/** Reads from deep in the list, and says which series starts the row at the top of the view. */
export async function readDeep(page: Page): Promise<Anchor> {
  await scrollToTop(page, DEEP);
  const row = await rowOf(page, DEEP);
  const [first] = row.numbers;
  if (first === undefined) {
    throw new Error("no row of series at the top of the view");
  }
  return { number: first, top: row.top };
}

export async function expectKept(
  page: Page,
  { number, top }: Anchor,
): Promise<void> {
  await expect
    .poll(async () => Math.abs((await rowOf(page, number)).top - top))
    .toBeLessThanOrEqual(SLACK_PX);
}

/** Expects the row where it was, or right under the bars where they have grown over that place. */
export async function expectKeptInSight(
  page: Page,
  { number, top }: Anchor,
): Promise<void> {
  await expect
    .poll(async () => {
      const inSight = Math.max(top, await bottomOfBars(page));
      return Math.abs((await rowOf(page, number)).top - inSight);
    })
    .toBeLessThanOrEqual(SLACK_PX);
}

export function filterPanel(page: Page): Locator {
  return page
    .getByRole("dialog", { name: "Sort and filter" })
    .or(page.getByRole("complementary", { name: "Sort and filter" }));
}

/** A phone's filter is a sheet over the list and a desktop's is docked beside it. */
export async function closeFilterPanel(page: Page): Promise<void> {
  const docked = page.getByRole("complementary", { name: "Sort and filter" });
  if (await docked.isVisible()) {
    await pressInPlace(docked.getByRole("button", { name: "Close" }));
  } else {
    await page.keyboard.press("Escape");
  }
  await expect(filterPanel(page)).toHaveCount(0);
}

/** Presses a control without Playwright first scrolling the list to centre it, which a pinned bar's or panel's control never needs. */
export async function pressInPlace(control: Locator): Promise<void> {
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await control.dispatchEvent("click");
}

export async function pickReadState(page: Page, name: string): Promise<void> {
  const panel = filterPanel(page);
  const picker = panel.getByRole("combobox", { name: "Read state" });
  const choice = panel.getByRole("radio", { name, exact: true }).first();
  await expect(picker.or(choice).first()).toBeVisible();
  if (await picker.isVisible()) {
    await picker.selectOption({ label: name });
    return;
  }
  await pressInPlace(choice);
  await expect(choice).toBeChecked();
}

export async function expectListed(page: Page, count: number): Promise<void> {
  await expect
    .poll(() =>
      page
        .getByRole("main")
        .evaluate((main) =>
          main.querySelector("li[aria-posinset]")?.getAttribute("aria-setsize"),
        ),
    )
    .toBe(String(count));
}

export function densityStep(options: Locator, name: "Fewer" | "More"): Locator {
  return options
    .getByRole("button", { name: `${name} covers per row` })
    .filter({ visible: true });
}

/** Covers only move for a change made at rest, so this lets the last scroll or change grow old. */
export async function untilUnhurried(page: Page): Promise<void> {
  await page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const from = performance.now();
        const frame = (now: number): void => {
          if (now - from >= ms) {
            resolve(undefined);
          } else {
            requestAnimationFrame(frame);
          }
        };
        requestAnimationFrame(frame);
      }),
    UNHURRIED_MS,
  );
}
