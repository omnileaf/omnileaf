import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { EXPANDED_MIN_WIDTH, expect, test, viewportOf } from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { sampleSeries } from "./series-catalog.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const TITLE = "Sample Series 07";
const SERIES = `/series/${sampleSeriesId(7)}`;
const FLIGHT = "img[data-travelling-cover]";
const BACK = "main [data-back-link]";
const SAMPLE = sampleLibraryOn("linux");

interface CoverFrame {
  readonly moving: boolean;
  readonly masked: boolean;
  readonly realArt: boolean;
  readonly realGroup: boolean;
}

declare global {
  interface Window {
    __libraryCoverFrames?: CoverFrame[];
  }
}

async function startCoverFrames(page: Page): Promise<void> {
  await page.evaluate((flight) => {
    const frames: CoverFrame[] = [];
    window.__libraryCoverFrames = frames;
    function frame(): void {
      if (window.__libraryCoverFrames !== frames) {
        return;
      }
      const mode = localStorage.getItem("omnileaf.screenshotMode");
      frames.push({
        masked: mode !== null && !mode.includes('"kind":"off"'),
        moving: document.querySelector(flight) !== null,
        realArt: document.querySelector('img[src*="/covers/"]') !== null,
        realGroup:
          document.querySelector("[data-library-cover-group]") !== null,
      });
      requestAnimationFrame(frame);
    }
    frame();
  }, FLIGHT);
}

async function stopCoverFrames(page: Page): Promise<CoverFrame[]> {
  return page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const frames = window.__libraryCoverFrames ?? [];
    delete window.__libraryCoverFrames;
    return frames;
  });
}

test.use({ backend: SAMPLE });

function tile(page: Page): Locator {
  return page.locator(`main a[href='${SERIES}'][data-pickable-link]`).first();
}

async function showTile(page: Page): Promise<string> {
  await page.goto("/");
  const image = tile(page).locator("img").first();
  await image.evaluate((cover) => {
    cover.scrollIntoView({ block: "center" });
  });
  await expect
    .poll(() =>
      image.evaluate(
        (img) =>
          img instanceof HTMLImageElement &&
          img.complete &&
          img.naturalWidth > 0 &&
          Number(getComputedStyle(img).opacity) > 0,
      ),
    )
    .toBe(true);
  return image.getAttribute("src").then((source) => source ?? "");
}

test.beforeEach(async ({ page }) => {
  await serveSampleArt(page);
});

async function expectEndpoints(
  flight: Locator,
  from: Awaited<ReturnType<Locator["boundingBox"]>>,
  target: Locator,
): Promise<void> {
  await expect(target).toHaveCSS("visibility", "hidden");
  expect(await flight.boundingBox()).toEqual(from);
  await flight.evaluate((image) => {
    for (const animation of image.getAnimations()) {
      animation.currentTime = Number(
        animation.effect?.getComputedTiming().duration,
      );
    }
  });
  expect(await flight.boundingBox()).toEqual(await target.boundingBox());
  await flight.evaluate((image) => {
    for (const animation of image.getAnimations()) {
      animation.finish();
    }
  });
  await expect(flight).toHaveCount(0);
  await expect(target).toHaveCSS("visibility", "visible");
}

test("carries the selected cover both ways and restores the scrolled tile", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  await page.setViewportSize({ width: 1100, height: 620 });
  const source = await showTile(page);
  const scroller = page.getByRole("main");
  const before = await scroller.evaluate((main) => main.scrollTop);
  const sidebar = page.getByRole("navigation", { name: "Main" });
  const shell = await sidebar.boundingBox();
  expect(before).toBeGreaterThan(0);
  const flight = page.locator(FLIGHT);
  const cover = tile(page).locator('img[data-cover-endpoint="tile"]');
  const header = page.locator('img[data-cover-endpoint="heading"]');
  const originalBox = await cover.boundingBox();

  await tile(page).press("Enter");

  await expect(page.locator(FLIGHT)).toHaveAttribute("src", source);
  await expect(page.locator(FLIGHT)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: TITLE, exact: true }),
  ).toBeFocused();
  expect(await sidebar.boundingBox()).toEqual(shell);
  await expectEndpoints(flight, originalBox, header);
  const headerBox = await header.boundingBox();

  await page.locator(BACK).first().click();

  await expect(page.locator(FLIGHT)).toHaveAttribute("src", source);
  await expect(tile(page)).toBeFocused();
  await expect
    .poll(() => scroller.evaluate((main) => main.scrollTop))
    .toBeCloseTo(before, 0);
  await expectEndpoints(flight, headerBox, cover);
});

test("only transforms the travelling cover and its corners on the way", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  await showTile(page);

  await tile(page).press("Enter");

  const flight = page.locator(FLIGHT);
  await expect(flight).toBeVisible();
  const moved = await flight.evaluate((cover) =>
    cover
      .getAnimations()
      .flatMap(({ effect }) =>
        effect instanceof KeyframeEffect ? effect.getKeyframes() : [],
      )
      .flatMap((frame) => Object.keys(frame)),
  );
  expect(moved).toContain("transform");
  for (const laidOut of ["left", "top", "width", "height"]) {
    expect(moved).not.toContain(laidOut);
  }
});

test("restores focus when the cover fits but its caption is clipped", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  await page.setViewportSize({ width: 1100, height: 620 });
  await showTile(page);
  const main = page.getByRole("main");
  const cover = tile(page).locator('img[data-cover-endpoint="tile"]');
  await cover.evaluate((image) => {
    const scroller = image.closest("main");
    if (scroller !== null) {
      scroller.scrollTop +=
        image.getBoundingClientRect().bottom -
        scroller.getBoundingClientRect().bottom +
        1;
    }
  });
  await tile(page).evaluate((link) => {
    link.focus({ preventScroll: true });
  });
  const top = await main.evaluate((screen) => screen.scrollTop);
  const clippedCaption = () =>
    tile(page).evaluate((link) => {
      const bottom = link.closest("main")?.getBoundingClientRect().bottom ?? 0;
      const art = link.querySelector("img")?.getBoundingClientRect();
      return (
        art !== undefined &&
        art.bottom <= bottom &&
        link.getBoundingClientRect().bottom > bottom
      );
    });
  expect(await clippedCaption()).toBe(true);

  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: TITLE, exact: true }),
  ).toBeFocused();
  await page.locator(BACK).first().click();

  await expect.poll(clippedCaption).toBe(true);
  await expect(tile(page)).toBeFocused();
  expect(await main.evaluate((screen) => screen.scrollTop)).toBeCloseTo(top, 0);
});

for (const reason of ["reduced motion", "Navigation off"] as const) {
  test(`navigates normally with ${reason}`, async ({ page }) => {
    if (reason === "reduced motion") {
      await page.emulateMedia({ reducedMotion: "reduce" });
    } else {
      await page.addInitScript((key) => {
        localStorage.setItem(key, "navigation");
      }, ANIMATIONS_PREFERENCE_KEY);
    }
    await showTile(page);
    await startCoverFrames(page);

    await tile(page).press("Enter");

    await expect(
      page.getByRole("heading", { name: TITLE, exact: true }),
    ).toBeVisible();
    expect((await stopCoverFrames(page)).some((frame) => frame.moving)).toBe(
      false,
    );
  });
}

for (const header of ["missing artwork", "different artwork"] as const) {
  test.describe(header, () => {
    test.use({
      backend: {
        ...SAMPLE,
        seriesOverview: async (id) => {
          const overview = await SAMPLE.seriesOverview(id);
          const other =
            header === "different artwork"
              ? await SAMPLE.seriesOverview(sampleSeriesId(4))
              : undefined;
          return { ...overview, cover: other?.cover ?? null };
        },
      },
    });

    test("opens the series without a travelling cover", async ({ page }) => {
      await showTile(page);
      await startCoverFrames(page);

      await tile(page).press("Enter");

      await expect(
        page.getByRole("heading", { name: TITLE, exact: true }),
      ).toBeVisible();
      expect((await stopCoverFrames(page)).some((frame) => frame.moving)).toBe(
        false,
      );
    });

    test.describe("on Android", () => {
      test.use({ platform: "android" });

      test("falls back to the screen transition after checking the header", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 412, height: 915 });
        await holdScriptedAnimations(page);
        await showTile(page);

        await tile(page).click();

        await expect(page.locator("[data-outgoing-screen]")).toBeVisible();
        await expect(page.locator(FLIGHT)).toHaveCount(0);
      });
    });
  });
}

test("removes the travelling cover when Screenshot mode turns on", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  await showTile(page);
  await tile(page).press("Enter");
  const flight = page.locator(FLIGHT);
  await expect(flight).toBeVisible();

  await startCoverFrames(page);
  await page.keyboard.press("Control+Shift+H");

  await expect(
    page.getByText("Screenshot mode is on", { exact: false }).first(),
  ).toBeAttached();
  await expect(flight).toHaveCount(0);
  await page.locator(BACK).first().click();
  await expect(page).toHaveURL("/");
  await expect(tile(page)).toBeVisible();
  const masked = (await stopCoverFrames(page)).filter((frame) => frame.masked);
  expect(masked.length).toBeGreaterThan(0);
  expect(masked.filter((frame) => frame.moving || frame.realArt)).toEqual([]);
});

test("replaces an in-flight cover on immediate Back and clears it on another navigation", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  const source = await showTile(page);
  await tile(page).press("Enter");
  const flight = page.locator(FLIGHT);
  await expect(flight).toHaveAttribute("src", source);

  await page.locator(BACK).first().click();

  await expect(tile(page)).toBeFocused();
  await expect(flight).toHaveCount(1);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(page).toHaveURL(
    viewportOf(page).width >= EXPANDED_MIN_WIDTH
      ? "/settings/general"
      : "/settings",
  );
  await expect(flight).toHaveCount(0);
});

test(
  "keeps the shell still while a tapped cover travels",
  { tag: "@native" },
  async ({ page, isMobile }) => {
    await holdScriptedAnimations(page);
    const source = await showTile(page);
    const main = page.getByRole("main");
    const shell = page.getByRole("navigation", { name: "Main" });
    const box = await shell.boundingBox();

    if (isMobile) {
      await tile(page).tap();
    } else {
      await tile(page).click();
    }

    await expect(page.locator(FLIGHT)).toHaveAttribute("src", source);
    await expect(page.locator(FLIGHT)).toBeVisible();
    await expect(page.locator("[data-outgoing-screen]")).toHaveCount(0);
    expect(
      await main.evaluate((screen) => getComputedStyle(screen).transform),
    ).toBe("none");
    expect(await shell.boundingBox()).toEqual(box);
  },
);

test.describe("when two Library groups show the same series", () => {
  const AUTHORS = ["Author A", "Author B"] as const;
  test.use({
    backend: {
      ...SAMPLE,
      libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" }),
      libraryWriters: () => ({
        writers: AUTHORS.map((name) => ({ name, seriesCount: 1 })),
        next: null,
      }),
      writerSeries: async () => {
        const listed = await SAMPLE.librarySeries(
          null,
          await SAMPLE.libraryListing(),
        );
        return {
          series: listed.series.filter(
            (series) => series.id === sampleSeriesId(7),
          ),
          next: null,
        };
      },
      writerSeriesCount: () => 1,
    },
  });

  test.describe("during an Android screen transition", () => {
    test.use({ platform: "android" });

    test("removes held outgoing artwork and writer names when masking starts", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 412, height: 915 });
      await holdScriptedAnimations(page);
      await showTile(page);
      await page.evaluate((href) => {
        const link = document.createElement("a");
        link.href = href;
        document.body.append(link);
        link.click();
        link.remove();
      }, SERIES);
      const outgoing = page.locator("[data-outgoing-screen]");
      const realCovers = "img[src*='/covers/']";
      await expect(outgoing.locator(realCovers).first()).toBeAttached();
      await expect(
        outgoing.locator("[data-library-cover-group]").first(),
      ).toBeAttached();

      await startCoverFrames(page);
      await page.keyboard.press("Control+Shift+H");

      await expect(
        page.getByText("Screenshot mode is on").first(),
      ).toBeAttached();
      await expect(page.locator(realCovers)).toHaveCount(0);
      await expect(page.locator("[data-library-cover-group]")).toHaveCount(0);
      await expect(outgoing).toHaveCount(0);
      const masked = (await stopCoverFrames(page)).filter(
        (frame) => frame.masked,
      );
      expect(masked.length).toBeGreaterThan(0);
      expect(
        masked.filter((frame) => frame.realArt || frame.realGroup),
      ).toEqual([]);
      const markup = await page
        .locator("html")
        .evaluate((root) => root.outerHTML);
      for (const author of AUTHORS) {
        expect(markup).not.toContain(author);
      }
    });
  });

  test("keeps real writer names out of the masked markup", async ({ page }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main.getByRole("region", { name: AUTHORS[1] })).toBeVisible();

    await page.keyboard.press("Control+Shift+H");

    await expect(
      page.getByText("Screenshot mode is on").first(),
    ).toBeAttached();
    await expect(main.getByRole("region", { name: AUTHORS[1] })).toHaveCount(0);
    const markup = await main.evaluate((screen) => screen.outerHTML);
    for (const author of AUTHORS) {
      expect(markup).not.toContain(author);
    }
    await expect(
      main.locator("[data-library-cover-group], [data-cover-tab]"),
    ).toHaveCount(0);
  });

  test("returns to the activated copy, even if another group has the same cover", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await page.goto("/");
    const copies = page.locator(`main a[href='${SERIES}'][data-pickable-link]`);
    await expect(copies).toHaveCount(2);
    const chosen = page
      .getByRole("region", { name: AUTHORS[1] })
      .locator(`a[href='${SERIES}']`);
    const photo = chosen.locator("img").first();
    await photo.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        photo.evaluate(
          (image) =>
            image instanceof HTMLImageElement &&
            image.complete &&
            image.naturalWidth > 0,
        ),
      )
      .toBe(true);

    await chosen.press("Enter");
    await expect(page.locator(FLIGHT)).toBeVisible();
    await page.locator(BACK).first().click();

    await expect(chosen).toBeFocused();
    await expect(page.locator(FLIGHT)).toBeVisible();
    await expect(photo).toHaveCSS("visibility", "hidden");
    await expect(
      page
        .getByRole("region", { name: AUTHORS[0] })
        .locator(`a[href='${SERIES}'] img`)
        .first(),
    ).toHaveCSS("visibility", "visible");
  });
});

test("cancelling the cover animation restores the live image", async ({
  page,
}) => {
  await holdScriptedAnimations(page);
  await showTile(page);
  await tile(page).press("Enter");
  const flight = page.locator(FLIGHT);
  const heading = page.locator('img[data-cover-endpoint="heading"]');
  await expect(heading).toHaveCSS("visibility", "hidden");

  await flight.evaluate((image) => {
    for (const animation of image.getAnimations()) {
      animation.cancel();
    }
  });

  await expect(flight).toHaveCount(0);
  await expect(heading).toHaveCSS("visibility", "visible");
});

test.describe("on macOS", () => {
  test.use({ backend: sampleLibraryOn("macos") });

  for (const action of ["Return", "double-click"] as const) {
    test(`carries the selected tile when ${action} opens it`, async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      const source = await showTile(page);
      await tile(page).click();
      const picked = page.locator(
        `[data-series-id="${sampleSeriesId(7)}"] button[role="checkbox"]`,
      );

      if (action === "Return") {
        await picked.press("Enter");
      } else {
        await picked.dblclick();
      }

      await expect(page.locator(FLIGHT)).toHaveAttribute("src", source);
    });
  }
});

test.describe("returning into a virtual grid", () => {
  test.use({
    backend: {
      ...SAMPLE,
      librarySeries: async () => {
        const listed = await SAMPLE.librarySeries(
          null,
          await SAMPLE.libraryListing(),
        );
        return {
          series: [
            ...sampleSeries(200, 100),
            ...listed.series.filter(({ id }) => id === sampleSeriesId(7)),
          ],
          next: null,
        };
      },
      librarySeriesCount: () => 201,
    },
  });

  test("focuses the tile after the virtual window restores its scroll position", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(
      main.getByRole("link", { name: /Sample Series/ }).first(),
    ).toBeAttached();
    await expect(tile(page)).toHaveCount(0);
    await main.evaluate((screen) => {
      screen.scrollTop = screen.scrollHeight;
    });
    await expect(tile(page)).toBeInViewport();
    const top = await main.evaluate((screen) => screen.scrollTop);

    await tile(page).press("Enter");
    await expect(
      page.getByRole("heading", { name: TITLE, exact: true }),
    ).toBeFocused();
    await page.locator(BACK).first().click();

    await expect(tile(page)).toBeFocused();
    expect(await main.evaluate((screen) => screen.scrollTop)).toBeCloseTo(
      top,
      0,
    );
    await expect(page.locator(FLIGHT)).toHaveCount(0);
  });
});
