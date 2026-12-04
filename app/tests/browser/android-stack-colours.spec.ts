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
const REPLACEMENT = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1/2";
const BROKEN = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1/3";
const SCREENSHOT_SHORTCUT = "Control+Shift+H";
const STACKED_VIEW: LibraryView = {
  ...DEFAULT_LIBRARY_VIEW,
  stacksSeriesCovers: true,
  coversPerRow: { ...DEFAULT_LIBRARY_VIEW.coversPerRow, phone: 3 },
};
let catalog: WireSeries[];
let view: LibraryView;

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
        path === REPLACEMENT
          ? COVERS[2]
          : COVERS[CATALOG.findIndex((series) => series.cover === path)];
      if (art === undefined) {
        response.writeHead(404).end();
        return;
      }
      response
        .writeHead(200, {
          "content-type": "image/svg+xml",
          "cache-control": "public, max-age=31536000, immutable",
        })
        .end(coverArt(art));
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
    await use(requests);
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
  },
});

function tiles(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

function sheets(tile: Locator): Locator {
  return tile.locator('[data-slot="cover-sheet"]');
}

async function expectArtwork(tile: Locator): Promise<void> {
  const image = tile.locator("img");
  await expect(image).toHaveAttribute("loading", "lazy");
  await expect
    .poll(() =>
      image.evaluate((element) =>
        element instanceof HTMLImageElement ? element.naturalWidth : undefined,
      ),
    )
    .toBe(THUMBNAIL_WIDTH);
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
        await expect(sheets(oneShot)).toHaveCount(0);
        expect((await boxOf(oneShot.locator("img"))).y).toBeCloseTo(
          (await boxOf(tiles(page).first().locator("img"))).y,
          0,
        );
        expect([...artRequests.entries()].sort()).toEqual(
          CATALOG.map(({ cover }) => [cover, 1]).sort(),
        );
      });
    });
  }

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
    await expectNeutral(page, tile);
    expect([...artRequests.entries()]).toEqual(requests);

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
    await expectNeutral(page, tile);
    expect(artRequests.get(CATALOG[0]?.cover ?? "")).toBe(1);

    await tile.getByRole("button", { name: /^Show the cover of/ }).click();

    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    expect(artRequests.get(CATALOG[0]?.cover ?? "")).toBe(1);
  });

  test("clears the old shades while a replacement loads and keeps the fallback after a failed cover", async ({
    page,
    artRequests,
  }) => {
    await page.goto("/");
    const tile = tiles(page).first();
    const image = tile.locator("img");
    await expectTint(page, sheets(tile).first(), {
      art: COVERS[0],
      percent: FAR_MIX,
    });
    const delivery = Promise.withResolvers<void>();
    await page.route(`**/${REPLACEMENT}`, async (route) => {
      await delivery.promise;
      await route.fallback();
    });

    try {
      catalog = catalog.map((one, index) =>
        index === 0 ? { ...one, cover: REPLACEMENT } : one,
      );
      await emitFakeEvent(page, "library-changed");
      await expect(image).toHaveAttribute("src", new RegExp(`${REPLACEMENT}$`));
      await expectNeutral(page, tile);
    } finally {
      delivery.resolve();
    }

    await expectTint(page, sheets(tile).first(), {
      art: COVERS[2],
      percent: FAR_MIX,
    });
    catalog = catalog.map((one, index) =>
      index === 0 ? { ...one, cover: BROKEN } : one,
    );
    await emitFakeEvent(page, "library-changed");
    await expect(image).toHaveAttribute("src", new RegExp(`${BROKEN}$`));
    await expect.poll(() => artRequests.get(BROKEN)).toBe(1);
    await expectNeutral(page, tile);

    catalog = catalog.map((one, index) =>
      index === 0 ? { ...one, cover: null } : one,
    );
    await emitFakeEvent(page, "library-changed");

    await expect(image).toHaveCount(0);
    await expectNeutral(page, tile);
  });

  test("keeps the system border in forced colours and returns to neutral sheets at tablet width", async ({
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
    await page.setViewportSize({ width: 820, height: 1180 });

    await expectNeutral(page, tile);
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
