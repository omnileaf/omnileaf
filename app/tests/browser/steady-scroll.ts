import type { Page } from "@playwright/test";

import { expect, framesPassed } from "./fixtures.ts";

const SAME_PLACE_PX = 1;
const RESTS_FOR_MS = 500;

export interface Steps {
  readonly px: number;
  readonly count: number;
}

/** Scrolls the page a step at a time, and tells which covers on the screen moved by anything else than was scrolled, in the frame that answers each step, before the next or while the page rested afterwards, as every frame waited for costs a busy browser a whole repaint. */
export function strayCovers(
  page: Page,
  { px, count }: Steps,
): Promise<readonly string[]> {
  return page.getByRole("main").evaluate(
    async (main, [step, steps, slack]) => {
      const drawn = (): Promise<void> =>
        new Promise((resolve) => {
          requestAnimationFrame(() => {
            setTimeout(resolve);
          });
        });
      const covers = (): ReadonlyMap<string, number> => {
        const view = main.getBoundingClientRect();
        return new Map(
          [...main.querySelectorAll<HTMLElement>("li[aria-posinset]")]
            .map((cell) => ({ cell, box: cell.getBoundingClientRect() }))
            .filter(({ box }) => box.bottom > view.top && box.top < view.bottom)
            .map(({ cell, box }) => {
              const group = cell.closest<HTMLElement>(
                "[data-library-cover-group]",
              )?.dataset.libraryCoverGroup;
              return [
                `${group ?? ""} ${cell.textContent.replaceAll(/\s+/gu, " ")}`,
                box.top,
              ] as const;
            }),
        );
      };
      const stray: string[] = [];
      const start = main.scrollTop;
      const compare = (
        before: ReadonlyMap<string, number>,
        by: number,
        when: string,
      ): void => {
        const now = covers();
        if (now.size === 0) {
          stray.push(`no cover on the screen ${when}`);
        }
        for (const [name, top] of now) {
          const was = before.get(name);
          if (was !== undefined && Math.abs(was - top - by) > slack) {
            stray.push(
              `${name.trim()} moved ${String(Math.round(was - top))} px, not ${String(by)}, ${when}`,
            );
          }
        }
      };
      for (let taken = 0; taken < steps; taken += 1) {
        const before = covers();
        const furthest = main.scrollHeight - main.clientHeight;
        const from = main.scrollTop;
        const by = Math.min(Math.max(from + step, 0), furthest) - from;
        main.scrollBy({ top: by, behavior: "instant" });
        await drawn();
        compare(before, by, `at step ${String(taken + 1)}`);
      }
      if (main.scrollTop === start) {
        stray.push("nothing scrolled");
      }
      const rested = covers();
      await new Promise((resolve) => {
        setTimeout(resolve, 400);
      });
      compare(rested, 0, "at rest");
      return stray;
    },
    [px, count, SAME_PLACE_PX] as const,
  );
}

/** Goes to a place partway down the page at once, as pulling the scroll handle there does, again until covers are read there and the page no longer grows. */
export async function jumpPartway(page: Page, share: number): Promise<void> {
  const main = page.getByRole("main");
  await expect
    .poll(async () => {
      const heightThen = await main.evaluate((element, part) => {
        element.scrollTop =
          (element.scrollHeight - element.clientHeight) * part;
        return element.scrollHeight;
      }, share);
      await framesPassed(page);
      return main.evaluate((element, height) => {
        const view = element.getBoundingClientRect();
        const isRead = [...element.querySelectorAll("li[aria-posinset]")].some(
          (cell) => {
            const box = cell.getBoundingClientRect();
            return box.top < view.bottom && box.bottom > view.top;
          },
        );
        return isRead && element.scrollHeight === height;
      }, heightThen);
    })
    .toBe(true);
  await framesPassed(page);
}

/** Where the page comes to rest, once it has stood still for a while. */
export function restingTop(page: Page): Promise<number> {
  return page.getByRole("main").evaluate(
    (main, stillFor) =>
      new Promise<number>((resolve) => {
        let top = main.scrollTop;
        let since = performance.now();
        const look = (now: number): void => {
          if (main.scrollTop !== top) {
            top = main.scrollTop;
            since = now;
          }
          if (now - since >= stillFor) {
            resolve(top);
          } else {
            requestAnimationFrame(look);
          }
        };
        requestAnimationFrame(look);
      }),
    RESTS_FOR_MS,
  );
}
