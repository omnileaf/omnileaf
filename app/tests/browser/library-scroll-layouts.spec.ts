import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, screenSizeOf, test } from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { serveCovers } from "./served-covers.ts";

const LIBRARY = sampleSeries(1000).map((series, index) => ({
  ...series,
  cover: `thumb/v1/0190a3e4-0000-8000-8000-000000000001/${String(index + 1)}/1`,
}));
const FAR_DOWN_PX = 4000;
const FRAMES = 40;
/** Slow enough to stay among the rows already drawn, so that any layout is the scroll's own. */
const STEP_PX = 2;
/** Leaves room for a row drawn and measured on the way, far under a layout each frame. */
const MOST_LAYOUTS = 8;

type InEachFrame = "nothing" | "covers arriving" | "a cover showing and hiding";

async function restFarDown(page: Page): Promise<void> {
  await serveCovers(page);
  await page.goto("/");
  const covers = page.getByRole("list", { name: "Series" }).locator("img");
  await expect(covers.first()).toBeVisible();
  await page.getByRole("main").evaluate((main, top) => {
    main.scrollTop = top;
  }, FAR_DOWN_PX);
  await expect
    .poll(() =>
      covers.evaluateAll((images) =>
        images.every(
          (image) =>
            image instanceof HTMLImageElement &&
            image.complete &&
            getComputedStyle(image).opacity === "1",
        ),
      ),
    )
    .toBe(true);
}

/** Counted by the browser rather than timed, so the machine's speed has no say in it. */
async function layoutsWhile(
  page: Page,
  run: () => Promise<void>,
): Promise<number> {
  const devTools = await page.context().newCDPSession(page);
  await devTools.send("Performance.enable");
  const layouts = async (): Promise<number> => {
    const { metrics } = await devTools.send("Performance.getMetrics");
    return (
      metrics.find(({ name }) => name === "LayoutCount")?.value ?? Number.NaN
    );
  };
  const before = await layouts();
  await run();
  const after = await layouts();
  await devTools.detach();
  return after - before;
}

async function scrollFrameByFrame(
  page: Page,
  inEachFrame: InEachFrame,
): Promise<void> {
  await page.getByRole("main").evaluate(
    async (main, { frames, step, inEachFrame }) => {
      const nextFrame = (): Promise<unknown> =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      const image = document
        .elementFromPoint(innerWidth / 4, innerHeight / 2)
        ?.closest("li")
        ?.querySelector("img");
      if (!image) {
        throw new Error("no cover in the middle of the screen");
      }
      image.style.transition = "none";
      let arrivals = 0;
      const arrive = (): void => {
        arrivals += 1;
        image.style.inlineSize = arrivals % 2 === 0 ? "" : "99%";
      };
      main.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      for (let frame = 0; frame < frames; frame += 1) {
        await nextFrame();
        main.scrollBy({ top: step, behavior: "instant" });
        if (inEachFrame === "covers arriving") {
          setTimeout(() => {
            arrive();
            setTimeout(arrive);
          });
        }
        if (inEachFrame === "a cover showing and hiding") {
          image.style.opacity = frame % 2 === 0 ? "0" : "";
        }
      }
      await nextFrame();
      await nextFrame();
    },
    { frames: FRAMES, step: STEP_PX, inEachFrame },
  );
}

test.describe(
  "scrolling the Library on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: pagedSeries(() => LIBRARY),
        librarySeriesCount: () => LIBRARY.length,
      },
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(
        platform !== "android" || screenSizeOf(page) !== "phone",
        "an Android phone's fast scroller, in the engine that counts layouts",
      );
      await restFarDown(page);
    });

    test("moves the handle with the list without laying the page out again", async ({
      page,
    }) => {
      const thumb = page.locator("[data-fast-scroll-handle]");

      const layouts = await layoutsWhile(page, () =>
        scrollFrameByFrame(page, "nothing"),
      );

      expect(layouts).toBeLessThanOrEqual(MOST_LAYOUTS);
      await expect(thumb).toBeVisible();
    });

    test("notes the place without laying the page out for each cover that arrives between two frames", async ({
      page,
    }) => {
      const layouts = await layoutsWhile(page, () =>
        scrollFrameByFrame(page, "covers arriving"),
      );

      expect(layouts).toBeLessThanOrEqual(MOST_LAYOUTS);
    });

    test("shows and hides a cover without laying the page out", async ({
      page,
    }) => {
      const layouts = await layoutsWhile(page, () =>
        scrollFrameByFrame(page, "a cover showing and hiding"),
      );

      expect(layouts).toBeLessThanOrEqual(MOST_LAYOUTS);
    });
  },
);
