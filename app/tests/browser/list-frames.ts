import type { Locator, Page } from "@playwright/test";

import { expect, framesPassed } from "./fixtures.ts";
import { untilSettled } from "./library-frames.ts";
import { screenArrived } from "./sideways-overflow.ts";

const SLACK_PX = 2;
const FRAMES_WATCHED = 10;
const BOOK_ROWS = ":is(li, tr) a[href^='/read/']";
const LOADING = "[role='status'][aria-label^='Loading']";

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

/** Resolves in a frame the browser draws, told by an observer that only such a frame reaches, while a held clock runs animation frames that draw nothing. */
function frameDrawn(shown: Locator): Promise<void> {
  return shown.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        new IntersectionObserver((_, observer) => {
          observer.disconnect();
          resolve();
        }).observe(element);
      }),
  );
}

/** Waits for the browser to draw the rows a list starts with, as a cold browser can take seconds over the first frame. */
async function firstRowsDrawn(page: Page): Promise<void> {
  await frameDrawn(page.getByRole("main").locator("li, tr").first());
}

/** Waits until what the page shows now is on the screen, which the browser has finished drawing only once it starts on another frame. */
export async function screenDrawn(page: Page): Promise<void> {
  const shown = page.locator("body");
  await frameDrawn(shown);
  await frameDrawn(shown);
}

/** Takes a row for off the screen when the list takes it away before it is measured. */
function isOnScreen(row: Locator): Promise<boolean> {
  return row.evaluateAll((drawn) => {
    const [one] = drawn;
    const screen = one?.closest("main")?.getBoundingClientRect();
    if (one === undefined || drawn.length > 1 || screen === undefined) {
      return false;
    }
    const { top, bottom, height } = one.getBoundingClientRect();
    return height > 0 && bottom > screen.top && top < screen.bottom;
  });
}

/** A row of a list by its place among all of them, each named by the address it opens. */
export interface RowPlace {
  readonly hrefs: readonly string[];
  readonly index: number;
  readonly listed?: string;
}

/** Scrolls once to put a row in the middle, going by the rows drawn now while it isn't one of them, or a screen down while the list starts too far below for any to be, since stepping down to it waits for frames at every step and a busy browser can take a second over each; it tells the page of the scroll itself, as such a browser can run a held clock's animation frames long before it reports one. */
export async function scrollToTheMiddle(
  page: Page,
  { hrefs, index, listed = BOOK_ROWS }: RowPlace,
): Promise<void> {
  await page.getByRole("main").evaluate(
    (scroller, [rows, places, wanted]) => {
      const scrollOn = (top: number): void => {
        scroller.scrollBy({ top });
        scroller.dispatchEvent(new Event("scroll"));
      };
      const drawn = [...scroller.querySelectorAll(rows)]
        .map((row) => ({
          at: places.findIndex(
            (href) =>
              row.getAttribute("href") === href ||
              row.id.endsWith(href.split("/").at(-1) ?? href),
          ),
          box: row.getBoundingClientRect(),
        }))
        .filter(({ at, box }) => at !== -1 && box.height > 0);
      const first = drawn[0];
      const last = drawn.at(-1);
      if (first === undefined || last === undefined) {
        scrollOn(scroller.clientHeight);
        return;
      }
      const apart =
        (last.box.top - first.box.top) / Math.max(last.at - first.at, 1);
      const { top, height } = drawn.find(({ at }) => at === wanted)?.box ?? {
        top: first.box.top + (wanted - first.at) * apart,
        height: first.box.height,
      };
      const screen = scroller.getBoundingClientRect();
      scrollOn(top + height / 2 - (screen.top + screen.height / 2));
    },
    [listed, hrefs, index] as const,
  );
}

/** Scrolls straight to a row and waits until it is on the screen. */
export async function scrollUntilShown(
  page: Page,
  row: Locator,
  place: RowPlace,
): Promise<void> {
  await firstRowsDrawn(page);
  await expect
    .poll(
      async () => {
        if (await isOnScreen(row)) {
          return true;
        }
        await scrollToTheMiddle(page, place);
        await framesPassed(page);
        return isOnScreen(row);
      },
      { intervals: [0] },
    )
    .toBe(true);
}

/** Notes every frame drawn once the screen shown now has gone, each by an observer of its own, whose entries keep where everything was in that frame however late they are read. */
export async function recordFrames(
  page: Page,
  { href }: Pick<OpenedRow, "href">,
  listed: string = BOOK_ROWS,
): Promise<void> {
  await page.evaluate(
    ([opened, rows, loading]) => {
      /** The browser tells of a scroll at the start of the next frame it draws, whether or not the clock is held, and out of a shadow root the app never hears of it. */
      const tellAtTheStartOfEachFrame = (told: () => void): void => {
        const host = document.createElement("div");
        host.style.cssText =
          "position: fixed; inline-size: 9px; clip-path: inset(100%)";
        const scroller = document.createElement("div");
        scroller.style.cssText = "block-size: 1px; overflow-y: scroll";
        const content = document.createElement("div");
        content.style.blockSize = "9px";
        scroller.append(content);
        host.attachShadow({ mode: "open" }).append(scroller);
        document.body.append(host);
        const scrollAgain = (): void => {
          scroller.scrollTop = scroller.scrollTop === 0 ? 4 : 0;
        };
        scroller.addEventListener("scroll", () => {
          scrollAgain();
          told();
        });
        scrollAgain();
      };
      const frames: ListFrame[] = [];
      window.__omnileafListFrames = frames;
      const left =
        document.querySelector("main h1") ?? document.querySelector("main");
      const listedRows = new WeakSet<Element>();
      const openedId = opened.split("/").at(-1) ?? opened;
      const note = (boxes: ReadonlyMap<Element, DOMRectReadOnly>): void => {
        const shown = [...boxes].find(([one]) => one.matches("main"))?.[1];
        const links = [...boxes].filter(
          ([one, { height, top, bottom }]) =>
            listedRows.has(one) &&
            shown !== undefined &&
            height > 0 &&
            bottom > shown.top &&
            top < shown.bottom,
        );
        frames.push({
          rows: links.length,
          isLoading: [...boxes].some(
            ([one, { width }]) => one.matches(loading) && width > 0,
          ),
          top:
            links.find(
              ([link]) =>
                link.getAttribute("href") === opened ||
                link.id.endsWith(openedId),
            )?.[1].top ?? null,
        });
      };
      const readFrame: IntersectionObserverCallback = (seen, observer) => {
        observer.disconnect();
        if (frame === observer) {
          frame = undefined;
        }
        const drawnAt = Math.min(...seen.map(({ time }) => time));
        const boxes = new Map(
          seen
            .filter(({ time }) => time === drawnAt)
            .map((one) => [one.target, one.boundingClientRect]),
        );
        const wasLeftDrawn =
          left !== null && (boxes.get(left)?.height ?? 0) > 0;
        if (left?.isConnected === false && !wasLeftDrawn) {
          note(boxes);
        }
      };
      let frame: IntersectionObserver | undefined;
      const watchWhatIsThere = (): void => {
        const screen = document.querySelector("main");
        const listedNow = [...(screen?.querySelectorAll(rows) ?? [])];
        for (const row of listedNow) {
          listedRows.add(row);
        }
        for (const one of [
          document.documentElement,
          left,
          screen,
          ...(screen?.querySelectorAll(loading) ?? []),
          ...listedNow,
        ]) {
          if (one !== null) {
            frame?.observe(one);
          }
        }
      };
      new MutationObserver(watchWhatIsThere).observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
      tellAtTheStartOfEachFrame(() => {
        frame = new IntersectionObserver(readFrame);
        watchWhatIsThere();
      });
    },
    [href, listed, LOADING] as const,
  );
}

export function framesNow(page: Page): Promise<ListFrame[]> {
  return page.evaluate(() => window.__omnileafListFrames ?? []);
}

/** Counts frames once the screen's arrival is over and drawn, as a cold browser can take seconds over its first animated one; the frames until then are noted all the same. */
export async function severalFramesDrawn(page: Page): Promise<void> {
  await screenArrived(page);
  await screenDrawn(page);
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
