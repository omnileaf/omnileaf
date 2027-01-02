import type { CDPSession, Locator, Page } from "@playwright/test";

import {
  expect,
  MEDIUM_MIN_WIDTH,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { openLibraryMore, pressViewOptions } from "./library-controls.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { openViewOptions, viewOptions } from "./view-options.ts";

interface Point {
  readonly x: number;
  readonly y: number;
}

const SLOWED = 0.1;
const AIMED_AT = "Creator";
const SLIDES_BY = "Choose";
const CHOSEN = "None";

function choice(page: Page, name: string): Locator {
  return viewOptions(page).getByRole("radio", { name, exact: true });
}

async function centreOf(locator: Locator): Promise<Point> {
  return locator.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
}

/** Learns where a choice comes to rest, then closes the sheet again. */
async function restingPlace(page: Page, name: string): Promise<Point> {
  const sheet = await openViewOptions(page);
  const place = await centreOf(choice(page, name));
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  return place;
}

/** Waits until a moving sheet or menu has the named control at a point, or words alone for no name. */
async function slidUnder(
  page: Page,
  { x, y }: Point,
  name: string | undefined,
): Promise<void> {
  await page.evaluate(
    async ({ x, y, name }) => {
      const isThere = (): boolean => {
        const part = document.elementFromPoint(x, y);
        if (part?.closest("[role=dialog], [role=menu]") == null) {
          return false;
        }
        const control = part.closest("button, a, label, [role=menuitem]");
        return name === undefined
          ? control === null
          : control?.textContent.includes(name) === true;
      };
      while (!isThere()) {
        await new Promise(requestAnimationFrame);
      }
    },
    { x, y, name },
  );
}

/** Keeps its session open, since closing one sets the page's animations back to full speed. */
class Finger {
  constructor(private readonly session: CDPSession) {}

  async slow(rate: number): Promise<void> {
    await this.session.send("Animation.setPlaybackRate", {
      playbackRate: rate,
    });
  }

  async touch(at: Point): Promise<void> {
    await this.session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [at],
    });
  }

  async lift(): Promise<void> {
    await this.session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }

  async tap(at: Point): Promise<void> {
    await this.touch(at);
    await this.lift();
  }
}

async function fingerOn(page: Page): Promise<Finger> {
  const session = await page.context().newCDPSession(page);
  await session.send("Animation.enable");
  return new Finger(session);
}

for (const platform of ["android", "ios"] as const) {
  const sample = freshSampleLibraryOn(platform);

  test.describe(`a touch on a moving sheet, ${platform}`, () => {
    test.use({ platform, backend: sample.backend });
    test.skip(
      ({ browserName, hasTouch }) => browserName !== "chromium" || !hasTouch,
      "only Chromium sends a finger that rests while a sheet moves",
    );
    test.skip(
      ({ viewport }) => (viewport?.width ?? 0) >= MEDIUM_MIN_WIDTH,
      "only a phone's sheet rises",
    );

    test.beforeEach(async ({ page }) => {
      sample.startAfresh();
      await serveSampleArt(page);
      await page.goto("/");
      await expect(page.locator("main [data-series-id]").first()).toBeVisible();
    });

    for (const [began, name] of [
      ["words", undefined],
      ["another choice", SLIDES_BY],
    ] as const) {
      test(`chooses nothing when it began on ${began}, and the next tap counts`, async ({
        page,
      }) => {
        const place = await restingPlace(page, AIMED_AT);
        const finger = await fingerOn(page);
        await finger.slow(SLOWED);
        await pressViewOptions(page);
        await slidUnder(page, place, name);

        await finger.touch(place);
        await finger.slow(1);
        await settle(viewOptions(page));
        await finger.lift();

        await framesPassed(page);
        await expect(choice(page, AIMED_AT)).not.toBeChecked();
        await expect(choice(page, CHOSEN)).toBeChecked();

        await finger.tap(place);

        await expect(choice(page, AIMED_AT)).toBeChecked();
      });
    }

    test("still chooses the control it began on while the sheet comes to rest", async ({
      page,
    }) => {
      const place = await restingPlace(page, AIMED_AT);
      const finger = await fingerOn(page);
      await finger.slow(SLOWED);
      await pressViewOptions(page);
      await slidUnder(page, place, AIMED_AT);
      const before = await centreOf(choice(page, AIMED_AT));

      await finger.touch(place);
      await finger.slow(1);
      await settle(viewOptions(page));
      await finger.lift();

      expect(before.y).toBeGreaterThan(place.y);
      await expect(choice(page, AIMED_AT)).toBeChecked();
    });

    test("still opens what it touched in a menu that is growing", async ({
      page,
    }) => {
      await openLibraryMore(page);
      const row = page.getByRole("menuitem", { name: "Library settings" });
      await settle(page.getByRole("menu"));
      const place = await centreOf(row);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      const finger = await fingerOn(page);
      await finger.slow(SLOWED);
      await openLibraryMore(page);
      await slidUnder(page, place, "Library settings");

      await finger.tap(place);

      await expect(page).toHaveURL(/settings/u);
    });
  });
}
