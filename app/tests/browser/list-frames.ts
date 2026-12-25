import type { Page } from "@playwright/test";

import { expect } from "./fixtures.ts";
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

/** Notes every frame drawn once the screen shown now has gone, after it is laid out. */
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
      const { port1: drawn, port2: drawing } = new MessageChannel();
      drawn.onmessage = note;
      const eachFrame = (): void => {
        if (left?.isConnected === false) {
          drawing.postMessage(undefined);
        }
        requestAnimationFrame(eachFrame);
      };
      requestAnimationFrame(eachFrame);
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
