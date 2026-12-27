import type { Locator, Page } from "@playwright/test";

/** In the task of the tap, before any step through history can land. */
export const AT_ONCE = "at once";
/** Longer than any step through history takes to land, so one too many would show. */
const QUIET_MS = 600;
/** Enough for the page to update in the task of a tap, which no step through history can land in. */
const MICROTASKS_TO_UPDATE = 50;

/** Presses Back by the name Android's shell calls, all in one task, and lets every step land. Answers whether each Back stayed in the app, as the shell closes the app for one that did not. */
export async function pressBack(page: Page, times = 1): Promise<boolean[]> {
  const stayed = await page.evaluate(
    (presses) =>
      Array.from(
        { length: presses },
        () => window.__omnileafStepBack?.() ?? false,
      ),
    times,
  );
  await page.waitForTimeout(QUIET_MS);
  return stayed;
}

interface Backs {
  /** How long after the tap Back is pressed: a number of milliseconds, or in the task of the tap. */
  readonly after: typeof AT_ONCE | number;
  readonly times?: number;
  /** Something to tap while what the button closes is still closing. */
  readonly thenTap?: Locator;
  /** Something to tap once Back was pressed. */
  readonly lastTap?: LastTap;
}

export interface LastTap {
  readonly on: Locator;
  /** How long after Back it is tapped: a number of milliseconds, or in the task of the Back. */
  readonly after: typeof AT_ONCE | number;
  /** How long the page is too busy to take anything in between, which makes the tap later still. */
  readonly busyFor?: number;
}

/** Presses Back from inside the page by the name Android's shell calls, since a call from the test would come too late, and lets every step land. Answers whether each Back stayed in the app, as the shell closes the app for one that did not. */
export async function clickThenBack(
  button: Locator,
  { after, times = 1, thenTap, lastTap }: Backs,
): Promise<boolean[]> {
  const next = await thenTap?.elementHandle();
  const last = await lastTap?.on.elementHandle();
  return button.evaluate(
    async (
      element,
      { tapped, wait, presses, tappedLast, lastWait, busyFor, quiet, ticks },
    ) => {
      const pass = (time: number): Promise<void> =>
        new Promise((resolve) => {
          setTimeout(resolve, time);
        });
      const updatePage = async (): Promise<void> => {
        for (let tick = 0; tick < ticks; tick += 1) {
          await Promise.resolve();
        }
      };
      (element as HTMLElement).click();
      await updatePage();
      if (tapped !== undefined) {
        (tapped as HTMLElement).click();
        await updatePage();
      }
      if (typeof wait === "number") {
        await pass(wait);
      }
      const stayed: boolean[] = [];
      for (let press = 0; press < presses; press += 1) {
        stayed.push(window.__omnileafStepBack?.() ?? false);
      }
      const freeAgain = performance.now() + busyFor;
      while (performance.now() < freeAgain);
      if (typeof lastWait === "number") {
        await pass(lastWait);
      }
      if (tappedLast !== undefined) {
        (tappedLast as HTMLElement).click();
      }
      await pass(quiet);
      return stayed;
    },
    {
      tapped: next,
      wait: after,
      presses: times,
      tappedLast: last,
      lastWait: lastTap?.after,
      busyFor: lastTap?.busyFor ?? 0,
      quiet: QUIET_MS,
      ticks: MICROTASKS_TO_UPDATE,
    },
  );
}
