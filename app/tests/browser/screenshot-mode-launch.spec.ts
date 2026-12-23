import type { Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { expect, test } from "./fixtures.ts";
import { backendOn, turnOnScreenshotMode } from "./screenshot-mode-names.ts";
import { serveSampleArt } from "./screens.ts";

const SERIES_WITH_EVERYTHING = 4;
const QUIET_MS = 1_000;

/** Watches every piece of text at every change to the page, drawn or not, as a slow browser may draw no frames for seconds, and notes each stand-in whose number changed, or that lost its number. */
async function watchStandIns(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const standIn =
      /\b(Series|Writer|Folder|File|Tag|Category|Server)(?: (\d+))?\b/gu;
    const shown = new WeakMap<Text, string[]>();
    const changes: string[] = [];
    const numbered: string[] = [];
    Object.assign(window, {
      standInChanges: changes,
      standInsNumbered: numbered,
    });
    const look = () => {
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
      );
      for (
        let node = walker.nextNode();
        node !== null;
        node = walker.nextNode()
      ) {
        const text = node as Text;
        const now = [...text.data.matchAll(standIn)].map(
          ([, word, number]) =>
            `${word ?? ""}${number === undefined ? "" : ` ${number}`}`,
        );
        const before = shown.get(text);
        if (before !== undefined && before.length === now.length) {
          before.forEach((was, at) => {
            const is = now[at] ?? "";
            if (/\d/u.test(was) && was !== is) {
              changes.push(`${was} became ${is}`);
            }
          });
        }
        numbered.push(...now.filter((token) => /\d/u.test(token)));
        shown.set(text, now);
      }
    };
    document.addEventListener("DOMContentLoaded", () => {
      look();
      new MutationObserver(look).observe(document.body, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
  });
}

async function quietText(page: Page): Promise<void> {
  let last = "";
  await expect
    .poll(
      async () => {
        const now = await page.locator("body").innerText();
        const isQuiet = now === last;
        last = now;
        return isQuiet;
      },
      { intervals: [QUIET_MS], timeout: 15_000 },
    )
    .toBe(true);
}

async function changesSeen(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as { standInChanges: string[] }).standInChanges,
  );
}

async function numberedSeen(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      (window as unknown as { standInsNumbered: string[] }).standInsNumbered,
  );
}

test.describe("an app opened with Screenshot mode already on", () => {
  test.use({ backend: backendOn("linux") });

  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
    await turnOnScreenshotMode(page);
    await watchStandIns(page);
  });

  for (const [screen, path, numbered] of [
    ["the library", "/", /^Series \d{2,}$/u],
    [
      "a series' page",
      `/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}`,
      /^Writer \d{2,}$/u,
    ],
    ["the folder settings", "/settings/library", /^Folder \d{2,}$/u],
  ] as const) {
    test(`never shows a name on ${screen} with two numbers, nor one of its own making`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(page.getByText(numbered).first()).toBeVisible();
      await quietText(page);

      expect(await changesSeen(page)).toEqual([]);
      expect(await numberedSeen(page)).not.toEqual([]);
    });
  }
});
