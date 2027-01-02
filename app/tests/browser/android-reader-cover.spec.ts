import type { BrowserContext, Locator, Page } from "@playwright/test";

import { sampleBookId } from "../../src/lib/sample-library/sample-library.ts";
import {
  COVER_SERIES,
  openCoverPhone,
  placedPicture,
  placing,
  zoomSlider,
} from "./change-cover.ts";
import { type FakeBackend, fakeProtocolRoute } from "./fake-backend.ts";
import { expect, settle, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { pressControl, READER_MORE, waitForTheBook } from "./reader-book.ts";
import { turnedJpeg } from "./turned-jpeg.ts";

type WireCover = Parameters<FakeBackend["changeSeriesCover"]>[1];
type Direction = "leftToRight" | "rightToLeft";

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Opening {
  readonly size: Size;
  readonly direction?: Direction;
  readonly startPage?: number;
  readonly layout?: "one" | "two";
  /** What the pages are drawn from, where it isn't a picture of their own size. */
  readonly picture?: { readonly contentType: string; readonly body: Buffer };
}

interface Reader {
  readonly page: Page;
  /** The cover the library was last asked for. */
  readonly cover: () => WireCover | undefined;
}

const READ_BOOK = sampleBookId(4, 3);
const PHONE = { width: 412, height: 892 };
const TABLET = { width: 1280, height: 800 };
const WIDE = { width: 2400, height: 1500 };
const WIDE_DRAWN_SMALLER = { width: 300, height: 188 };
const UPRIGHT = { width: 1200, height: 1800 };
const PAGES = 4;
const COVER_HEIGHT_PER_WIDTH = 1.5;
const MILLION = 1_000_000;
/** How much of a wide page a cover shows, and where it starts on each side and in the middle of each half. */
const SHARE = WIDE.height / COVER_HEIGHT_PER_WIDTH / WIDE.width;
const LEFT_SIDE = 0;
const RIGHT_SIDE = 1 - SHARE;
const LEFT_HALF = 0.25 - SHARE / 2;
const RIGHT_HALF = 0.75 - SHARE / 2;

function drawn({ width, height }: Size) {
  return {
    contentType: "image/svg+xml",
    body: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" fill="#d9d4c8"/></svg>`,
    ),
  };
}

async function openReader(
  context: BrowserContext,
  {
    size,
    direction = "leftToRight",
    startPage = 0,
    layout = "one",
    picture = drawn(size),
  }: Opening,
): Promise<Reader> {
  const covers: WireCover[] = [];
  const { page } = await openCoverPhone(context, (backend) => ({
    openBook: async (...asked) => {
      const book = await backend.openBook(...asked);
      return {
        ...book,
        startPage,
        readingDirection: direction,
        pages: book.pages.slice(0, PAGES).map((entry) => ({ ...entry, size })),
      };
    },
    changeSeriesCover: (_, cover) => {
      covers.push(cover);
      return 1;
    },
  }));
  await page.addInitScript((series) => {
    localStorage.setItem(`omnileaf.directionFound.${series}`, "seen");
  }, COVER_SERIES);
  await page.addInitScript((look) => {
    localStorage.setItem("omnileaf.readerSettings.all", look);
  }, JSON.stringify({ layout }));
  await page.route(fakeProtocolRoute("omni"), (route) =>
    route.fulfill(picture),
  );
  await page.goto(`/read/${READ_BOOK}`);
  await waitForTheBook(page);
  await expect(
    page.getByRole("img", {
      name: `Page ${String(startPage + 1)}`,
      exact: true,
    }),
  ).toBeInViewport();
  return { page, cover: () => covers.at(-1) };
}

async function showControls(page: Page): Promise<void> {
  const reveal = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await reveal.isVisible()) {
    await page.keyboard.press("m");
  }
}

async function openMore(page: Page): Promise<Locator> {
  await showControls(page);
  await pressControl(page.getByRole("button", { name: READER_MORE }), "tap");
  const more = page.getByRole("menu");
  await settle(more);
  return more;
}

async function splitThePage(page: Page, half: 1 | 2): Promise<void> {
  const more = await openMore(page);
  await more.getByText("Split spread", { exact: true }).tap();
  await expect(page.getByText("Half 1 of 2")).toBeAttached();
  if (half === 2) {
    await page
      .getByRole("button", { name: "Next half" })
      .first()
      .press("Enter");
    await expect(page.getByText("Half 2 of 2")).toBeAttached();
  }
}

async function turnHalfway(page: Page): Promise<void> {
  await showControls(page);
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await panelAtRest(page);
  const rotate = page.getByRole("button", { name: "Rotate", exact: true });
  const turned = page.locator('[data-reader-preview] img[alt="Page 1"]');
  for (const angle of ["90deg", "180deg"]) {
    await rotate.press("Enter");
    await expect(turned).toHaveCSS("rotate", angle);
  }
  await page.keyboard.press("Escape");
  await expect(rotate).toHaveCount(0);
}

async function placeFromTheReader(page: Page): Promise<Locator> {
  const more = await openMore(page);
  await more.getByText("Use as cover", { exact: true }).tap();
  return placing(page);
}

async function setFromTheReader(page: Page): Promise<void> {
  const placer = await placeFromTheReader(page);
  await placer.getByRole("button", { name: "Set cover" }).tap();
  await expect(page.getByText("Cover changed", { exact: true })).toBeVisible();
}

function expectStartsAt(cover: WireCover | undefined, share: number): void {
  const left =
    cover?.kind === "page" ? cover.placement.left / MILLION : Number.NaN;
  expect(left).toBeCloseTo(share, 3);
}

test.describe(
  "using the page being read as its series' cover",
  { tag: "@native" },
  () => {
    test.use({ viewport: PHONE });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "only the Android phone offers it");
    });

    test("sets the page on the screen and not the first", async ({
      context,
    }) => {
      const { page, cover } = await openReader(context, {
        size: UPRIGHT,
        startPage: 2,
      });

      await setFromTheReader(page);

      expect(cover()).toMatchObject({
        kind: "page",
        page: expect.stringMatching(/-3$/u),
      });
    });

    for (const { direction, side, share } of [
      { direction: "leftToRight", side: "left", share: LEFT_SIDE },
      { direction: "rightToLeft", side: "right", share: RIGHT_SIDE },
    ] as const) {
      test(`starts a wide page read ${direction} on its ${side}`, async ({
        context,
      }) => {
        const { page, cover } = await openReader(context, {
          size: WIDE,
          direction,
        });

        await setFromTheReader(page);

        expectStartsAt(cover(), share);
      });
    }

    for (const { direction, half, share } of [
      { direction: "leftToRight", half: 1, share: LEFT_HALF },
      { direction: "leftToRight", half: 2, share: RIGHT_HALF },
      { direction: "rightToLeft", half: 1, share: RIGHT_HALF },
      { direction: "rightToLeft", half: 2, share: LEFT_HALF },
    ] as const) {
      test(`starts on half ${String(half)} of a split page read ${direction}`, async ({
        context,
      }) => {
        const { page, cover } = await openReader(context, {
          size: WIDE,
          direction,
        });
        await splitThePage(page, half);

        await setFromTheReader(page);

        expectStartsAt(cover(), share);
      });
    }

    test("starts on the half on the screen of a page turned upside down", async ({
      context,
    }) => {
      const { page, cover } = await openReader(context, { size: WIDE });
      await turnHalfway(page);
      await splitThePage(page, 1);

      await setFromTheReader(page);

      expectStartsAt(cover(), RIGHT_HALF);
    });

    test("starts on the half on the screen of a page the phone draws smaller", async ({
      context,
    }) => {
      const { page, cover } = await openReader(context, {
        size: WIDE,
        picture: drawn(WIDE_DRAWN_SMALLER),
      });
      await splitThePage(page, 2);

      await setFromTheReader(page);

      expectStartsAt(cover(), RIGHT_HALF);
    });

    test("keeps the shape of a page its file says is turned, and sets the part shown", async ({
      context,
      page: blank,
    }) => {
      const { page, cover } = await openReader(context, {
        size: { width: UPRIGHT.height, height: UPRIGHT.width },
        picture: {
          contentType: "image/jpeg",
          body: await turnedJpeg(blank, UPRIGHT),
        },
      });

      const placer = await placeFromTheReader(page);
      const { width, height } = await placedPicture(page);
      await placer.getByRole("button", { name: "Set cover" }).tap();

      await expect.poll(cover).toMatchObject({
        placement: { left: 0, top: 0, width: MILLION },
      });
      expect(width).toBeCloseTo(1, 2);
      expect(height).toBeCloseTo(COVER_HEIGHT_PER_WIDTH, 2);
    });
  },
);

test.describe(
  "using one of two pages side by side as the cover on a tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: TABLET });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android tablets");
    });

    for (const { direction, first, other } of [
      { direction: "leftToRight", first: "Left page", other: "Right page" },
      { direction: "rightToLeft", first: "Right page", other: "Left page" },
    ] as const) {
      test(`starts on the page read first ${direction}, and changes to the other`, async ({
        context,
      }) => {
        const { page, cover } = await openReader(context, {
          size: UPRIGHT,
          direction,
          startPage: 1,
          layout: "two",
        });

        const placer = await placeFromTheReader(page);
        await expect(placer.getByRole("radio", { name: first })).toBeChecked();
        await placer.getByRole("radio", { name: other }).tap();
        await expect(placer.getByRole("radio", { name: other })).toBeChecked();
        await placing(page);
        await placer.getByRole("button", { name: "Set cover" }).tap();

        await expect.poll(cover).toMatchObject({
          kind: "page",
          page: expect.stringMatching(/-3$/u),
        });
      });
    }

    test("keeps where each page was placed while the other is looked at", async ({
      context,
    }) => {
      const { page } = await openReader(context, {
        size: UPRIGHT,
        startPage: 1,
        layout: "two",
      });
      const placer = await placeFromTheReader(page);
      await placer.getByRole("button", { name: "Zoom in" }).tap();
      await expect(zoomSlider(page)).toHaveAttribute("aria-valuetext", "125%");

      await placer.getByRole("radio", { name: "Right page" }).tap();
      await expect(zoomSlider(page)).toHaveAttribute("aria-valuetext", "100%");
      await placer.getByRole("radio", { name: "Left page" }).tap();

      await expect(zoomSlider(page)).toHaveAttribute("aria-valuetext", "125%");
    });

    test("offers no sides for a page shown alone", async ({ context }) => {
      const { page } = await openReader(context, { size: UPRIGHT });

      const placer = await placeFromTheReader(page);

      await expect(placer.getByRole("radio")).toHaveCount(0);
    });
  },
);
