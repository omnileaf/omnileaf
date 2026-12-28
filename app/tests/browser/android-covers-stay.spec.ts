import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { fakeProtocolRoute } from "./fake-backend.ts";
import { sampleLibraryOn } from "./screens.ts";
import { choose, openViewOptions } from "./view-options.ts";

const PHONE = { width: 426, height: 952 };
const LEAST_FRAMES = 12;
const COVERS = "main [data-pager-page='chosen'] [data-series-id] img";
const COVER = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#7fcb9d"/></svg>`;

interface CoverSeen {
  readonly src: string;
  readonly opacity: number;
  readonly isDrawn: boolean;
}

declare global {
  interface Window {
    __coverFrames?: CoverSeen[][];
  }
}

test.use({ backend: sampleLibraryOn("android") });

/** Leaves the browser's cache on, which a Playwright route turns off: Chromium 161 then no longer holds a picture it has just shown. */
async function serveCovers(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  session.on("Fetch.requestPaused", ({ requestId }) => {
    void session.send("Fetch.fulfillRequest", {
      requestId,
      responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "image/svg+xml" }],
      body: Buffer.from(COVER).toString("base64"),
    });
  });
  await session.send("Fetch.enable", {
    patterns: [{ urlPattern: fakeProtocolRoute("omni") }],
  });
}

/** Notes every Library cover on screen in each frame, as it is once the frame's own changes are made. */
async function recordCovers(page: Page): Promise<void> {
  await page.evaluate((selector) => {
    const frames: CoverSeen[][] = [];
    window.__coverFrames = frames;
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      frames.push(
        [...document.querySelectorAll<HTMLImageElement>(selector)]
          .filter((image) => {
            const { top, bottom } = image.getBoundingClientRect();
            return bottom > 0 && top < innerHeight;
          })
          .map((image) => ({
            src: image.src,
            opacity: Number(getComputedStyle(image).opacity),
            isDrawn: image.complete && image.naturalWidth > 0,
          })),
      );
    };
    const eachFrame = (): void => {
      if (window.__coverFrames === frames) {
        channel.port2.postMessage(null);
        requestAnimationFrame(eachFrame);
      }
    };
    requestAnimationFrame(eachFrame);
  }, COVERS);
}

function framesWithCovers(page: Page): Promise<CoverSeen[][]> {
  return page.evaluate(() =>
    (window.__coverFrames ?? []).filter((frame) => frame.length > 0),
  );
}

function covers(page: Page): Locator {
  return page.locator(COVERS);
}

async function shownCovers(page: Page): Promise<ReadonlySet<string>> {
  await expect
    .poll(() =>
      covers(page).evaluateAll((images) =>
        images.every(
          (image) =>
            image instanceof HTMLImageElement &&
            (image.getBoundingClientRect().top >= innerHeight ||
              (image.complete &&
                image.naturalWidth > 0 &&
                getComputedStyle(image).opacity === "1")),
        ),
      ),
    )
    .toBe(true);
  return new Set(
    await covers(page).evaluateAll((images) =>
      images.flatMap((image) =>
        image instanceof HTMLImageElement &&
        image.getBoundingClientRect().top < innerHeight
          ? [image.src]
          : [],
      ),
    ),
  );
}

async function expectNoneBlank(
  page: Page,
  shown: ReadonlySet<string>,
): Promise<void> {
  await expect
    .poll(async () => (await framesWithCovers(page)).length)
    .toBeGreaterThan(LEAST_FRAMES);
  const frames = await framesWithCovers(page);
  const blank = frames.flatMap((frame, at) => {
    const faint = frame.filter(
      ({ src, opacity, isDrawn }) =>
        shown.has(src) && (opacity < 1 || !isDrawn),
    );
    const [first] = faint;
    return first === undefined
      ? []
      : [
          `frame ${String(at)}: ${String(faint.length)} at ${String(first.opacity)}, ${first.isDrawn ? "loaded" : "not loaded"}`,
        ];
  });
  expect(blank).toEqual([]);
}

test.describe("covers already shown", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "covers fade in on Android phones");
    await page.setViewportSize(PHONE);
    await serveCovers(page);
    await page.goto("/");
    await expect(covers(page).first()).toBeVisible();
  });

  test("stay whole on every frame of coming back from a series", async ({
    page,
  }) => {
    const shown = await shownCovers(page);
    await page.locator("main a[data-pickable-link]").first().click();
    await expect(page).toHaveURL(/\/series\//);
    await expect(covers(page)).toHaveCount(0);
    const session = await page.context().newCDPSession(page);
    await session.send("HeapProfiler.collectGarbage");

    await recordCovers(page);
    await page.goBack();

    await expect(page).toHaveURL("/");
    await expectNoneBlank(page, shown);
  });

  for (const [from, to] of [
    ["Grid", "Compact"],
    ["Compact", "List"],
    ["List", "Grid"],
  ] as const) {
    test(`stay whole on every frame of changing from ${from} to ${to}`, async ({
      page,
    }) => {
      const options = await openViewOptions(page);
      await choose(options, from);
      const shown = await shownCovers(page);

      await recordCovers(page);
      await choose(options, to);

      await expectNoneBlank(page, shown);
    });
  }
});
