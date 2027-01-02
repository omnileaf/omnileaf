import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  pixelAt,
  screenshotPixels,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  pressControl,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";

declare global {
  interface Window {
    omnileafPictureless?: number;
    omnileafFramesSeen?: number;
  }
}

const CROPS_BORDERS = {
  "omnileaf.readerSettings.all": JSON.stringify({ cropsBorders: true }),
};
const TURNS_AT_ONCE = {
  "omnileaf.readerSettings.all": JSON.stringify(INSTANT_TURNS),
};
const READS_IN_A_STRIP = {
  [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "longStrip",
};
const FRAMES_HELD = 20;
const CROPPED = /\/cropped$/;
const SIDES_CROPPED = /\/sides-cropped$/;
const WHOLE = /\/\d+$/;

/** Holds back the answer to every picture asked for from `hold` on, until it is let go. */
class HeldPictures {
  #letGo: (() => void) | undefined;
  #held: Promise<void> | undefined;
  #asked = 0;

  get asked(): number {
    return this.#asked;
  }

  hold(): void {
    this.#held = new Promise((letGo) => {
      this.#letGo = letGo;
    });
  }

  letGo(): void {
    this.#letGo?.();
    this.#held = undefined;
  }

  async wait(): Promise<void> {
    if (this.#held !== undefined) {
      this.#asked += 1;
      await this.#held;
    }
  }
}

async function openBook(
  page: Page,
  pictures: HeldPictures,
  stored: Record<string, string> = {},
): Promise<void> {
  await page.addInitScript(
    (entries) => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      localStorage.setItem("omnileaf.readerGuide.strip", "seen");
      localStorage.setItem(`omnileaf.stripFound.${entries.series}`, "seen");
      for (const [key, value] of Object.entries(entries.stored)) {
        localStorage.setItem(key, value);
      }
    },
    { stored, series: BOOK_SERIES_ID },
  );
  await servePages(page, () => pictures.wait());
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect(shownPage(page, 1)).not.toHaveClass(/invisible/);
}

function shownPage(page: Page, number: number): Locator {
  return page.locator(`img[alt="Page ${String(number)}"]:not([aria-hidden])`);
}

function isLoaded(image: Locator): Promise<boolean> {
  return image.evaluate(
    (element) =>
      element instanceof HTMLImageElement &&
      element.complete &&
      element.naturalWidth > 0,
  );
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await framesPassed(page);
}

async function toggleCrop(page: Page): Promise<void> {
  await page
    .getByRole("switch", { name: "Crop white borders", exact: true })
    .click();
}

/** Counts, frame by frame, how often no decoded picture of a page stands in the middle of the reader. */
async function watchForPicturelessFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.omnileafPictureless = 0;
    window.omnileafFramesSeen = 0;
    const note = (): void => {
      const area = document
        .querySelector("[data-reader-preview]")
        ?.getBoundingClientRect();
      const middle = {
        x: (area?.left ?? 0) + (area?.width ?? 0) / 2,
        y: (area?.top ?? 0) + (area?.height ?? 0) / 2,
      };
      const hasPicture = [
        ...document.querySelectorAll<HTMLImageElement>(
          "[data-reader-preview] img[alt^='Page ']",
        ),
      ].some((image) => {
        const box = image.getBoundingClientRect();
        return (
          image.complete &&
          image.naturalWidth > 0 &&
          image.checkVisibility({ visibilityProperty: true }) &&
          box.left < middle.x &&
          box.right > middle.x &&
          box.top < middle.y &&
          box.bottom > middle.y
        );
      });
      window.omnileafFramesSeen = (window.omnileafFramesSeen ?? 0) + 1;
      if (!hasPicture) {
        window.omnileafPictureless = (window.omnileafPictureless ?? 0) + 1;
      }
      requestAnimationFrame(note);
    };
    requestAnimationFrame(note);
  });
}

function picturelessFrames(page: Page): Promise<number | undefined> {
  return page.evaluate(() => window.omnileafPictureless);
}

async function heldForAWhile(
  page: Page,
  pictures: HeldPictures,
): Promise<void> {
  await expect.poll(() => pictures.asked).toBeGreaterThan(0);
  const seen = await page.evaluate(() => window.omnileafFramesSeen ?? 0);
  await expect
    .poll(() => page.evaluate(() => window.omnileafFramesSeen ?? 0))
    .toBeGreaterThan(seen + FRAMES_HELD);
}

async function colourOfThePage(page: Page): Promise<readonly number[]> {
  const box = await shownPage(page, 1).boundingBox();
  const pixels = await screenshotPixels(page, {
    x: Math.round((box?.x ?? 0) + (box?.width ?? 0) / 2),
    y: Math.round((box?.y ?? 0) + (box?.height ?? 0) / 4),
    width: 1,
    height: 1,
  });
  return pixelAt(pixels, 0, 0);
}

/** Reads the page's colour once the sheet has stopped dimming it. */
async function settledColourOfThePage(page: Page): Promise<readonly number[]> {
  let colour = await colourOfThePage(page);
  await expect
    .poll(async () => {
      const last = colour;
      colour = await colourOfThePage(page);
      return colour.every((channel, index) => channel === last[index]);
    })
    .toBe(true);
  return colour;
}

test.describe(
  "turning Crop white borders on or off",
  { tag: "@native" },
  () => {
    test.use({ backend: readerBackend(DEFAULT_BACKEND) });

    for (const { turned, stored, before, after } of [
      { turned: "on", stored: {}, before: WHOLE, after: CROPPED },
      { turned: "off", stored: CROPS_BORDERS, before: CROPPED, after: WHOLE },
    ]) {
      test(`keeps the old picture until the new one can be drawn when turned ${turned}`, async ({
        page,
      }) => {
        const pictures = new HeldPictures();
        await openBook(page, pictures, stored);
        await expect(shownPage(page, 1)).toHaveAttribute("src", before);
        await watchForPicturelessFrames(page);
        pictures.hold();

        await openSettings(page);
        const colour = await settledColourOfThePage(page);
        await toggleCrop(page);
        await heldForAWhile(page, pictures);

        expect(await picturelessFrames(page)).toBe(0);
        await expect(shownPage(page, 1)).toHaveAttribute("src", before);
        expect(await colourOfThePage(page)).toEqual(colour);

        pictures.letGo();
        await expect(shownPage(page, 1)).toHaveAttribute("src", after);
        await framesPassed(page);
        expect(await picturelessFrames(page)).toBe(0);
        await expect(page.locator('img[alt="Page 1"]')).toHaveCount(1);
      });
    }

    test("keeps the strip's pictures until the cropped ones can be drawn", async ({
      page,
    }) => {
      const pictures = new HeldPictures();
      await openBook(page, pictures, READS_IN_A_STRIP);
      await expect(page.locator("[data-strip]")).toHaveCount(1);
      await expect.poll(() => isLoaded(shownPage(page, 1))).toBe(true);
      await watchForPicturelessFrames(page);
      pictures.hold();

      await openSettings(page);
      await toggleCrop(page);
      await heldForAWhile(page, pictures);

      expect(await picturelessFrames(page)).toBe(0);
      await expect(shownPage(page, 1)).toHaveAttribute("src", WHOLE);

      pictures.letGo();
      await expect(shownPage(page, 1)).toHaveAttribute("src", SIDES_CROPPED);
      await framesPassed(page);
      expect(await picturelessFrames(page)).toBe(0);
      await expect(page.locator("[data-strip]")).toHaveCount(1);
    });

    test("shows the page turned to while the cropped picture was on its way", async ({
      page,
    }) => {
      const pictures = new HeldPictures();
      await openBook(page, pictures, TURNS_AT_ONCE);
      await expect
        .poll(() => isLoaded(page.locator('img[alt="Page 2"]')))
        .toBe(true);
      pictures.hold();
      await openSettings(page);
      await toggleCrop(page);
      await expect.poll(() => pictures.asked).toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("switch")).toHaveCount(0);
      await watchForPicturelessFrames(page);

      await page.keyboard.press("ArrowRight");
      await expect(shownPage(page, 2)).toHaveAttribute("src", WHOLE);
      await heldForAWhile(page, pictures);
      expect(await picturelessFrames(page)).toBe(0);

      pictures.letGo();
      await expect(shownPage(page, 2)).toHaveAttribute("src", CROPPED);
      await framesPassed(page);
      expect(await picturelessFrames(page)).toBe(0);
      await expect(page.locator("[data-shown-page]")).toHaveCount(1);
    });

    test("stays with the whole page when turned off again before the cropped picture came", async ({
      page,
    }) => {
      const pictures = new HeldPictures();
      await openBook(page, pictures);
      await watchForPicturelessFrames(page);
      pictures.hold();
      await openSettings(page);
      await toggleCrop(page);
      await heldForAWhile(page, pictures);

      await toggleCrop(page);
      pictures.letGo();
      await framesPassed(page);

      await expect(page.locator('img[alt="Page 1"]')).toHaveCount(1);
      await expect(shownPage(page, 1)).toHaveAttribute("src", WHOLE);
      expect(await picturelessFrames(page)).toBe(0);
    });
  },
);
