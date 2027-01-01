import { once } from "node:events";
import { createServer } from "node:http";

import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "../../src/lib/library/adult-content.ts";
import {
  emitFakeEvent,
  fakeProtocolPath,
  fakeProtocolRoute,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  pixelAt,
  pixelOf,
  screenshotPixels,
  TABLET_ON_ITS_SIDE,
  test as base,
  tokenColour,
} from "./fixtures.ts";
import { sampleSeries, type WireSeries } from "./series-catalog.ts";
import { openViewOptions } from "./view-options.ts";

const COVERS = ["#d32148", "#286ac9", "#109563"] as const;
const CATALOG = sampleSeries(COVERS.length).map((series, index) => ({
  ...series,
  bookCount: index < 2 ? 3 : 1,
  cover: `thumb/v1/${series.id}/1/1`,
}));
const FAR_MIX = 45;
const NEAR_MIX = 70;
const THUMBNAIL_WIDTH = 320;
const FIRST_BOOK = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1";
const ORIGINAL = `${FIRST_BOOK}/1`;
const REPLACEMENT = `${FIRST_BOOK}/2`;
const BROKEN = `${FIRST_BOOK}/3`;
const LANDSCAPE = `${FIRST_BOOK}/4`;
const LANDSCAPE_WIDTH = 480;
const LATEST = `${FIRST_BOOK}/5`;
const FRAMED_ART = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="${COVERS[1]}"/><rect x="130" width="220" height="320" fill="${COVERS[0]}"/></svg>`;
const REPORT_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
const SCREENSHOT_SHORTCUT = "Control+Shift+H";
const STACKED_VIEW: LibraryView = {
  ...DEFAULT_LIBRARY_VIEW,
  stacksSeriesCovers: true,
  coversPerRow: { ...DEFAULT_LIBRARY_VIEW.coversPerRow, phone: 3 },
};
let catalog: WireSeries[];
let view: LibraryView;
let captureReport: (() => Promise<string>) | undefined;
let reportPage: Page | undefined;

function coverArt(colour: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="${colour}"/></svg>`;
}

const test = base.extend<{ artRequests: ReadonlyMap<string, number> }>({
  artRequests: async ({ page }, use) => {
    const requests = new Map<string, number>();
    await using server = createServer((request, response) => {
      const path = request.url?.slice(1) ?? "";
      requests.set(path, (requests.get(path) ?? 0) + 1);
      const art =
        path === REPLACEMENT || path === LATEST
          ? COVERS[2]
          : COVERS[CATALOG.findIndex((series) => series.cover === path)];
      const body =
        path === LANDSCAPE
          ? FRAMED_ART
          : art === undefined
            ? undefined
            : coverArt(art);
      if (body === undefined) {
        response.writeHead(404).end();
        return;
      }
      response
        .writeHead(200, {
          "content-type": "image/svg+xml",
          "cache-control": "public, max-age=31536000, immutable",
        })
        .end(body);
    });
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("the cover server did not open a port");
    }
    await page.route(fakeProtocolRoute("omni"), (route) =>
      route.fulfill({
        status: 302,
        headers: {
          location: `http://127.0.0.1:${String(address.port)}/${fakeProtocolPath(route.request().url(), "omni")}`,
        },
      }),
    );
    try {
      await use(requests);
    } finally {
      server.closeAllConnections();
    }
  },
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    libraryView: () => view,
    librarySeries: () => ({ series: catalog, next: null }),
    librarySeriesCount: () => catalog.length,
    libraryAdultContent: () => ({ ...NEW_ADULT_CONTENT, treatment: "blur" }),
    captureProblemReportScreenshot: () => captureReport?.() ?? REPORT_PNG,
    setScreenshotMode: () => {
      const page = reportPage;
      if (page !== undefined) {
        setTimeout(() => {
          void emitFakeEvent(page, "library-changed").catch(() => undefined);
        }, 0);
      }
    },
  },
});

function tiles(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

function sheets(tile: Locator): Locator {
  return tile.locator('[data-slot="cover-sheet"]');
}

async function expectArtwork(
  tile: Locator,
  width = THUMBNAIL_WIDTH,
): Promise<void> {
  const image = tile.locator("img");
  await expect(image).toHaveAttribute("loading", "lazy");
  await expect
    .poll(() =>
      image.evaluate((element) =>
        element instanceof HTMLImageElement && element.complete
          ? element.naturalWidth
          : undefined,
      ),
    )
    .toBe(width);
  await expect(image).toHaveCSS("opacity", "1");
}

async function expectNeutral(page: Page, tile: Locator): Promise<void> {
  const stack = sheets(tile);
  await expect(stack).toHaveCount(2);
  await expect(stack.locator("canvas")).toHaveCount(0);
  await expect(stack.first()).toHaveCSS(
    "background-color",
    await tokenColour(page, "--color-cover-sheet-far"),
  );
  await expect(stack.last()).toHaveCSS(
    "background-color",
    await tokenColour(page, "--color-cover-sheet-near"),
  );
}

async function expectPlaceholderTint(page: Page, tile: Locator): Promise<void> {
  const stack = sheets(tile);
  const art = await tokenColour(page, "--color-chip");
  await expect(stack.locator("canvas")).toHaveCount(0);
  await expectTint(page, stack.first(), { art, percent: FAR_MIX });
  await expectTint(page, stack.last(), { art, percent: NEAR_MIX });
}

async function drawnStrip(page: Page, sheet: Locator): Promise<number[][]> {
  const { x, y, width } = await boxOf(sheet);
  const pixels = await screenshotPixels(page, {
    x: Math.ceil(x + width / 4),
    y: Math.round(y) + 1,
    width: Math.floor(width / 2),
    height: 2,
  });
  return Array.from({ length: pixels.rgba.length / 4 }, (_, index) =>
    pixelAt(pixels, index % pixels.width, Math.floor(index / pixels.width)),
  );
}

async function expectTint(
  page: Page,
  sheet: Locator,
  mix: { readonly art: string; readonly percent: number },
): Promise<void> {
  const expected = await pixelOf(
    page,
    `color-mix(in srgb, ${mix.art} ${String(mix.percent)}%, ${await sheet.evaluate((element) => getComputedStyle(element).getPropertyValue("--background"))})`,
  );
  await expect
    .poll(async () =>
      (await drawnStrip(page, sheet)).every((pixel) =>
        pixel.every(
          (channel, index) => Math.abs(channel - (expected[index] ?? 0)) <= 2,
        ),
      ),
    )
    .toBe(true);
  await expect(sheet).toHaveCSS("border-top-width", "0px");
}

test.describe("Android phone Library stacks", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android phone stack paint");
    catalog = [...CATALOG];
    view = STACKED_VIEW;
    captureReport = undefined;
    reportPage = undefined;
  });

  for (const { colorScheme, display, deviceScaleFactor } of [
    { colorScheme: "light", display: "grid", deviceScaleFactor: 1 },
    { colorScheme: "dark", display: "compact", deviceScaleFactor: 3 },
  ] as const) {
    test.describe(`${colorScheme} ${display}`, () => {
      test.use({ colorScheme, deviceScaleFactor });

      test("paints different flat shades from cross-origin covers without requesting them again", async ({
        page,
        artRequests,
      }) => {
        view = { ...STACKED_VIEW, display };
        await page.goto("/");
        await expect(tiles(page)).toHaveCount(CATALOG.length);
        for (const [index, art] of COVERS.slice(0, 2).entries()) {
          const tile = tiles(page).nth(index);
          await expectArtwork(tile);
          const stack = sheets(tile);
          await expectTint(page, stack.first(), { art, percent: FAR_MIX });
          await expectTint(page, stack.last(), { art, percent: NEAR_MIX });
        }

        const oneShot = tiles(page).last();
        await expectArtwork(oneShot);
        await expect(sheets(oneShot)).toHaveCount(0);
        expect((await boxOf(oneShot.locator("img"))).y).toBeCloseTo(
          (await boxOf(tiles(page).first().locator("img"))).y,
          0,
        );
        expect([...artRequests.entries()].sort()).toEqual(
          CATALOG.map(({ cover }) => [cover, 1]).sort(),
        );

        await page.keyboard.press(SCREENSHOT_SHORTCUT);

        await expectPlaceholderTint(page, tiles(page).first());
      });

      test("mixes a disconnected cover at its displayed opacity", async ({
        page,
        artRequests,
      }) => {
        view = { ...STACKED_VIEW, display };
        catalog = catalog.map((one, index) =>
          index === 0 ? { ...one, isConnected: false } : one,
        );
        await page.goto("/");
        const tile = tiles(page).first();
        await expectArtwork(tile);
        await expect(tile.getByText("Not connected")).toBeVisible();
        const chip = await tokenColour(page, "--color-chip");
        const art = `color-mix(in srgb, ${COVERS[0]} 38%, ${chip})`;

        await expectTint(page, sheets(tile).first(), { art, percent: FAR_MIX });
        await expectTint(page, sheets(tile).last(), { art, percent: NEAR_MIX });
        expect(artRequests.get(ORIGINAL)).toBe(1);
      });
    });
  }

  test("samples the visible part of a landscape cover as its aspect ratio changes", async ({
    page,
    artRequests,
  }) => {
    catalog = catalog.map((one, index) =>
      index === 0 ? { ...one, cover: LANDSCAPE } : one,
    );
    await page.goto("/");
    const tile = tiles(page).first();
    const image = tile.locator("img");
    const far = sheets(tile).first();
    await expectArtwork(tile, LANDSCAPE_WIDTH);
    await expectTint(page, far, { art: COVERS[0], percent: FAR_MIX });
    const portrait = (await drawnStrip(page, far))[0];

    await image.locator("..").evaluate((well) => {
      if (well instanceof HTMLElement) {
        well.style.aspectRatio = "3 / 2";
      }
    });

    await expect
      .poll(async () => (await drawnStrip(page, far))[0])
      .not.toEqual(portrait);
    expect(artRequests.get(LANDSCAPE)).toBe(1);
  });

  test("removes the shades while screenshot mode is on and restores them when it ends", async ({
    page,
    artRequests,
  }) => {
    await page.goto("/");
    const tile = tiles(page).first();
    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    const requests = [...artRequests.entries()];

    await page.keyboard.press(SCREENSHOT_SHORTCUT);

    await expect(tile.locator("img")).toHaveCount(0);
    await expectPlaceholderTint(page, tile);
    expect([...artRequests.entries()]).toEqual(requests);

    await page.keyboard.press(SCREENSHOT_SHORTCUT);

    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
  });

  test("keeps the sheets neutral when a held cover arrives in screenshot mode", async ({
    page,
    artRequests,
  }) => {
    const asked = Promise.withResolvers<undefined>();
    const delivery = Promise.withResolvers<undefined>();
    await page.route(`**/${ORIGINAL}`, async (route) => {
      asked.resolve(undefined);
      await delivery.promise;
      await route.fallback();
    });

    const tile = tiles(page).first();
    try {
      await page.goto("/");
      await asked.promise;
      await page.keyboard.press(SCREENSHOT_SHORTCUT);

      await expect(tile.locator("img")).toHaveCount(0);
      await expectPlaceholderTint(page, tile);
      expect(artRequests.has(ORIGINAL)).toBe(false);
    } finally {
      delivery.resolve(undefined);
    }

    await expect.poll(() => artRequests.get(ORIGINAL)).toBe(1);
    await expect(tile.locator("img")).toHaveCount(0);
    await expectPlaceholderTint(page, tile);

    await page.keyboard.press(SCREENSHOT_SHORTCUT);

    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
  });

  test("shows neutral sheets until an adult cover is revealed", async ({
    page,
    artRequests,
  }) => {
    catalog = catalog.map((one, index) =>
      index === 0 ? { ...one, isAdult: true } : one,
    );
    await page.goto("/");
    const tile = tiles(page).first();
    await expectArtwork(tile);
    await expectPlaceholderTint(page, tile);
    expect(artRequests.get(CATALOG[0]?.cover ?? "")).toBe(1);

    await tile.getByRole("button", { name: /^Show the 18\+ cover of/ }).click();

    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    expect(artRequests.get(CATALOG[0]?.cover ?? "")).toBe(1);
  });

  test("keeps the current cover and its stack's shades while a replacement loads or fails", async ({
    page,
    artRequests,
  }) => {
    await page.goto("/");
    const tile = tiles(page).first();
    const image = tile.locator("img");
    const original = tile.locator(`img[src$="/${ORIGINAL}"]`);
    const replacement = tile.locator(`img[src$="/${REPLACEMENT}"]`);
    const replacementRequested = Promise.withResolvers<undefined>();
    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    const delivery = Promise.withResolvers<undefined>();
    await page.route(`**/${REPLACEMENT}`, async (route) => {
      replacementRequested.resolve(undefined);
      await delivery.promise;
      await route.fallback();
    });

    try {
      catalog = catalog.map((one, index) =>
        index === 0 ? { ...one, cover: REPLACEMENT } : one,
      );
      await emitFakeEvent(page, "library-changed");
      await replacementRequested.promise;
      await expect(original).toHaveCSS("opacity", "1");
      await expect(replacement).toHaveCSS("opacity", "0");
      await expect(tile.locator("[data-cover-endpoint]")).toHaveCount(1);
      await expectTint(page, sheets(tile).first(), {
        art: COVERS[0],
        percent: FAR_MIX,
      });
    } finally {
      delivery.resolve(undefined);
    }

    await expectTint(page, sheets(tile).first(), {
      art: COVERS[2],
      percent: FAR_MIX,
    });
    await expect(image).toHaveCount(1);
    expect(artRequests.get(REPLACEMENT)).toBe(1);
    catalog = catalog.map((one, index) =>
      index === 0 ? { ...one, cover: BROKEN } : one,
    );
    await emitFakeEvent(page, "library-changed");
    await expect(tile.locator(`img[src$="/${BROKEN}"]`)).toHaveAttribute(
      "data-failed",
      "true",
    );
    await expect(replacement).toHaveCSS("opacity", "1");
    await expect.poll(() => artRequests.get(BROKEN)).toBe(1);
    await expectTint(page, sheets(tile).first(), {
      art: COVERS[2],
      percent: FAR_MIX,
    });

    catalog = catalog.map((one, index) =>
      index === 0 ? { ...one, cover: null } : one,
    );
    await emitFakeEvent(page, "library-changed");

    await expect(image).toHaveCount(0);
    await expectPlaceholderTint(page, tile);
  });

  for (const privacy of ["Screenshot mode", "report capture"]) {
    test(`discards a superseded load and removes both layers when ${privacy} starts mid-fade`, async ({
      page,
      artRequests,
    }) => {
      const report = page.getByRole("region", {
        name: "Screenshot for the report",
      });
      let isCapturing = false;
      const finishCapture = Promise.withResolvers<string>();
      if (privacy === "report capture") {
        reportPage = page;
        captureReport = () => {
          isCapturing = true;
          return finishCapture.promise;
        };
        await page.goto("/settings/about/report");
        await page.getByRole("button", { name: "Add a screenshot" }).click();
        await expect(report).toBeVisible();
      } else {
        await page.goto("/");
      }
      const tile = tiles(page).first();
      await expectArtwork(tile);

      const release = Promise.withResolvers<undefined>();
      const requested = Promise.withResolvers<undefined>();
      await page.route(`**/${REPLACEMENT}`, async (route) => {
        requested.resolve(undefined);
        await release.promise;
        await route.fallback();
      });
      const late = tile.locator(`img[src$="/${REPLACEMENT}"]`);
      const current = tile.locator(`img[src$="/${ORIGINAL}"]`);
      const latest = tile.locator(`img[src$="/${LATEST}"]`);
      try {
        catalog = catalog.map((one, index) =>
          index === 0 ? { ...one, cover: REPLACEMENT } : one,
        );
        await emitFakeEvent(page, "library-changed");
        await requested.promise;
        await expect(current).toHaveCSS("opacity", "1");
        await tile.evaluate((element) => {
          element.addEventListener(
            "transitionrun",
            (event) => {
              const image = event.target;
              if (!(image instanceof HTMLImageElement)) {
                return;
              }
              for (const transition of image.getAnimations()) {
                if (
                  transition instanceof CSSTransition &&
                  transition.transitionProperty === "opacity"
                ) {
                  transition.pause();
                }
              }
            },
            { once: true },
          );
        });
        catalog = catalog.map((one, index) =>
          index === 0 ? { ...one, cover: LATEST } : one,
        );
        await emitFakeEvent(page, "library-changed");

        await expect
          .poll(() =>
            latest.evaluate((image) =>
              image
                .getAnimations()
                .some(({ playState }) => playState === "paused"),
            ),
          )
          .toBe(true);
        await expect(current).toHaveCSS("opacity", "1");
        await expect(late).toHaveCount(0);
        await expect(tile.locator("[data-cover-endpoint]")).toHaveCount(1);
        await expect(tile.locator("[data-cover-endpoint]")).toHaveAttribute(
          "src",
          new RegExp(`${LATEST}$`, "u"),
        );

        if (privacy === "report capture") {
          await report.getByRole("button", { name: "Capture" }).click();
          await expect.poll(() => isCapturing).toBe(true);
          await expect(page.locator("body")).toHaveAttribute(
            "data-report-capture-active",
            /./u,
          );
        } else {
          await page.keyboard.press(SCREENSHOT_SHORTCUT);
        }
        await expect(tile.locator("img")).toHaveCount(0);
        await expectPlaceholderTint(page, tile);
        expect(artRequests.get(LATEST)).toBe(1);
      } finally {
        release.resolve(undefined);
        finishCapture.resolve(REPORT_PNG);
      }
    });
  }

  test("drops retained unblurred artwork as soon as the series is veiled", async ({
    page,
    artRequests,
  }) => {
    await page.goto("/");
    const tile = tiles(page).first();
    await expectArtwork(tile);
    const release = Promise.withResolvers<undefined>();
    const requested = Promise.withResolvers<undefined>();
    await page.route(`**/${REPLACEMENT}`, async (route) => {
      requested.resolve(undefined);
      await release.promise;
      await route.fallback();
    });
    const current = tile.locator(`img[src$="/${ORIGINAL}"]`);
    const replacement = tile.locator(`img[src$="/${REPLACEMENT}"]`);
    try {
      catalog = catalog.map((one, index) =>
        index === 0 ? { ...one, cover: REPLACEMENT } : one,
      );
      await emitFakeEvent(page, "library-changed");
      await requested.promise;
      await expect(current).toHaveCSS("opacity", "1");

      catalog = catalog.map((one, index) =>
        index === 0 ? { ...one, isAdult: true } : one,
      );
      await emitFakeEvent(page, "library-changed");
      await expect(current).toHaveCount(0);
      await expect(replacement).not.toHaveCSS("filter", "none");
      await expect(tile.locator("[data-cover-endpoint]")).toHaveCount(0);
    } finally {
      release.resolve(undefined);
    }
    await expect(replacement).toHaveCSS("opacity", "1");
    await expect(current).toHaveCount(0);
    expect(artRequests.get(REPLACEMENT)).toBe(1);
  });

  test("keeps the system border in forced colours and the cover's colours on a tablet on its side", async ({
    page,
    artRequests,
  }) => {
    await page.goto("/");
    const tile = tiles(page).first();
    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    const requests = [...artRequests.entries()];

    await page.emulateMedia({ forcedColors: "active" });

    await expect(sheets(tile).locator("canvas")).toHaveCount(0);
    for (const sheet of await sheets(tile).all()) {
      await expect(sheet).toHaveAttribute("aria-hidden", "true");
      await expect(sheet).toHaveCSS("border-top-width", "1px");
    }

    await page.emulateMedia({ forcedColors: "none" });
    await page.setViewportSize(TABLET_ON_ITS_SIDE);

    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    await expectTint(page, sheets(tile).last(), {
      art: COVERS[0],
      percent: NEAR_MIX,
    });
    expect([...artRequests.entries()]).toEqual(requests);
  });

  test("removes the sheets when Stack series covers is switched off", async ({
    page,
    artRequests,
  }) => {
    await page.goto("/");
    const tile = tiles(page).first();
    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    const requests = [...artRequests.entries()];
    const options = await openViewOptions(page);
    const stacked = options.getByRole("switch", {
      name: "Stack series covers",
    });

    await stacked.click();

    await expect(stacked).not.toBeChecked();
    await expect(page.locator('[data-slot="cover-sheet"]')).toHaveCount(0);
    expect([...artRequests.entries()]).toEqual(requests);
  });
});

test.describe("iPhone Library stacks", { tag: "@native" }, () => {
  test("keeps neutral sheets and their borders behind loaded cover art", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "iPhone stack paint");
    catalog = [...CATALOG];
    view = STACKED_VIEW;
    await page.route(fakeProtocolRoute("omni"), (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: coverArt(COVERS[0]),
      }),
    );

    await page.goto("/");
    const tile = tiles(page).first();
    await expectArtwork(tile);

    await expectNeutral(page, tile);
    await expect(sheets(tile).first()).toHaveCSS("border-top-width", "1px");
  });
});
