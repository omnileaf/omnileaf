import type { Locator, Page } from "@playwright/test";

import { expect, framesPassed } from "./fixtures.ts";
import { untilSettled } from "./library-frames.ts";

const SLACK_PX = 2;
const FRAMES_WATCHED = 10;
const BOOK_ROWS = ":is(li, tr) a[href^='/read/']";

interface ListFrame {
  readonly rows: number;
  readonly isLoading: boolean;
  /** Where the row that was opened is on the screen, or nothing while it isn't drawn there. */
  readonly top: number | null;
}

export interface OpenedRow {
  readonly href: string;
  readonly top: number;
}

declare global {
  interface Window {
    __omnileafListFrames?: ListFrame[];
  }
}

/** Waits for the browser to draw the rows a list starts with, told by an observer that only a drawn frame reaches, as a cold browser can take seconds over the first one. */
async function firstRowsDrawn(page: Page): Promise<void> {
  await page
    .getByRole("main")
    .locator("li, tr")
    .first()
    .evaluate(
      (row) =>
        new Promise<void>((resolve) => {
          new IntersectionObserver((_, observer) => {
            observer.disconnect();
            resolve();
          }).observe(row);
        }),
    );
}

/** Scrolls until the list draws `row`, from the top again after the end, and tells the page of each scroll itself, as a busy browser can run a held clock's animation frames long before it reports the scroll. */
export async function scrollUntilDrawn(
  page: Page,
  row: Locator,
): Promise<void> {
  await firstRowsDrawn(page);
  await expect
    .poll(
      async () => {
        if ((await row.count()) === 0) {
          await page.getByRole("main").evaluate((scroller) => {
            const { scrollTop, clientHeight, scrollHeight } = scroller;
            const isAtEnd = scrollTop + clientHeight >= scrollHeight - 1;
            scroller.scrollTop = isAtEnd ? 0 : scrollTop + clientHeight / 2;
            scroller.dispatchEvent(new Event("scroll"));
          });
          await framesPassed(page);
        }
        return row.count();
      },
      { intervals: [0] },
    )
    .toBe(1);
}

/** Notes every frame drawn once the screen shown now has gone, by an observer told only of what was laid out, as a held clock runs animation frames the browser never draws. */
export async function recordFrames(
  page: Page,
  { href }: Pick<OpenedRow, "href">,
  listed: string = BOOK_ROWS,
): Promise<void> {
  await page.evaluate(
    ([opened, rows]) => {
      const frames: ListFrame[] = [];
      window.__omnileafListFrames = frames;
      const left =
        document.querySelector("main h1") ?? document.querySelector("main");
      const openedId = opened.split("/").at(-1) ?? opened;
      const note = (): void => {
        const screen = document.querySelector("main");
        const shown = screen?.getBoundingClientRect();
        const links = [
          ...(screen?.querySelectorAll<HTMLElement>(rows) ?? []),
        ].filter((link) => {
          const { height, top, bottom } = link.getBoundingClientRect();
          return (
            shown !== undefined &&
            height > 0 &&
            bottom > shown.top &&
            top < shown.bottom
          );
        });
        frames.push({
          rows: links.length,
          isLoading:
            screen?.querySelector("[role='status'][aria-label^='Loading']") !=
            null,
          top:
            links
              .find(
                (link) =>
                  link.getAttribute("href") === opened ||
                  link.id.endsWith(openedId),
              )
              ?.getBoundingClientRect().top ?? null,
        });
      };
      const eachFrame = new IntersectionObserver((seen) => {
        const wasStillDrawn = seen.some(
          ({ target, boundingClientRect }) =>
            target === left && boundingClientRect.height > 0,
        );
        if (left?.isConnected === false && !wasStillDrawn) {
          note();
        }
        watchNextFrame();
      });
      function watchNextFrame(): void {
        eachFrame.disconnect();
        eachFrame.observe(document.documentElement);
        if (left?.isConnected === true) {
          eachFrame.observe(left);
        }
      }
      watchNextFrame();
    },
    [href, listed] as const,
  );
}

export function framesNow(page: Page): Promise<ListFrame[]> {
  return page.evaluate(() => window.__omnileafListFrames ?? []);
}

export async function severalFramesDrawn(page: Page): Promise<void> {
  const before = (await framesNow(page)).length;
  await expect
    .poll(async () => (await framesNow(page)).length)
    .toBeGreaterThan(before + FRAMES_WATCHED);
}

function distinct(frames: readonly ListFrame[]): ListFrame[] {
  return frames.filter(
    (frame, index) =>
      JSON.stringify(frame) !== JSON.stringify(frames[index - 1]),
  );
}

export async function expectEveryFrameWhereItWas(
  page: Page,
  { top }: Pick<OpenedRow, "top">,
): Promise<void> {
  await untilSettled(
    page,
    () => framesNow(page),
    (frame, first) => frame.rows > 0 && frame.top === first.top,
  );
  const frames = distinct(await framesNow(page));
  expect(
    frames.filter(
      (frame) =>
        frame.isLoading ||
        frame.top === null ||
        Math.abs(frame.top - top) > SLACK_PX,
    ),
    `the row was left at ${String(top)}:\n${JSON.stringify(frames)}`,
  ).toEqual([]);
}

export async function expectNothingKept(page: Page): Promise<void> {
  expect(
    distinct(await framesNow(page)).filter((frame) => frame.rows > 0),
  ).toEqual([]);
}

export async function followLinkInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
}
