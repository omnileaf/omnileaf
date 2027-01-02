import type { CDPSession, Locator, Page } from "@playwright/test";

import {
  expect,
  MEDIUM_MIN_WIDTH,
  framesOrAMomentPassed,
  framesPassed,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { openLibraryMore, pressViewOptions } from "./library-controls.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { openViewOptions, viewOptions } from "./view-options.ts";

interface Point {
  readonly x: number;
  readonly y: number;
}

const SLOWED = 0.1;
const NUDGE = 6;
const SLIDE = 60;
const ABOVE = 12;
const MADE_FIELD = "Made for this test";
const AIMED_AT = "Creator";
const WORDS_OVER_IT = "Group by";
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

async function topOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => element.getBoundingClientRect().top);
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

/** No sheet that rises on both phones holds a field, so the test puts one in. */
async function putFieldBefore(row: Locator): Promise<void> {
  await row.evaluate((element, name) => {
    const field = document.createElement("input");
    field.setAttribute("aria-label", name);
    field.style.cssText = "display: block; width: 100%; height: 48px";
    element.closest("[role=radiogroup]")?.before(field);
  }, MADE_FIELD);
}

async function shift(sheet: Locator, by: number): Promise<void> {
  await sheet.evaluate((element, by) => {
    element.style.transition = "none";
    element.style.transform = `translateY(${String(-by)}px)`;
  }, by);
}

/** Has the sheet jump as a finger comes down, by so much that a choice arrives under it, since not every engine lets a test rest a finger. */
async function jumpUnderNextTouch(
  page: Page,
  name: string,
  by: number,
): Promise<void> {
  await choice(page, name).evaluate((element, by) => {
    const sheet = element.closest<HTMLElement>("[role=dialog]");
    document.addEventListener(
      "pointerdown",
      () => {
        if (sheet !== null) {
          sheet.style.transition = "none";
          sheet.style.transform = `translateY(${String(-by)}px)`;
        }
      },
      { once: true },
    );
  }, by);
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

  /** Touches and lets go beside where it began, which no browser takes for a tap. */
  async slide(from: Point, by: number): Promise<void> {
    await this.touch(from);
    await this.session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + by, y: from.y }],
    });
    await this.lift();
  }

  async tap(at: Point): Promise<void> {
    await this.touch(at);
    await this.lift();
  }
}

async function pressWith(
  page: Page,
  pointerType: "mouse" | "pen",
  at: Point,
  whileDown: () => Promise<void>,
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const press = { ...at, button: "left", clickCount: 1, pointerType } as const;
  await session.send("Input.dispatchMouseEvent", {
    ...press,
    type: "mousePressed",
  });
  await whileDown();
  await session.send("Input.dispatchMouseEvent", {
    ...press,
    type: "mouseReleased",
  });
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

for (const platform of ["android", "ios"] as const) {
  const sample = freshSampleLibraryOn(platform);

  test.describe(
    `a tap as a sheet jumps, ${platform}`,
    { tag: "@native" },
    () => {
      testOnlyInItsWebview(platform);
      test.use({ platform, backend: sample.backend });
      test.skip(
        ({ viewport }) => (viewport?.width ?? 0) >= MEDIUM_MIN_WIDTH,
        "only a phone's sheet rises",
      );

      test("chooses nothing in its own engine, and the next tap counts", async ({
        page,
      }) => {
        sample.startAfresh();
        await serveSampleArt(page);
        await page.goto("/");
        const sheet = await openViewOptions(page);
        const { x, y } = await centreOf(choice(page, AIMED_AT));
        const over = sheet.getByText(WORDS_OVER_IT, { exact: true });
        const words = { x, y: (await centreOf(over)).y };
        await slidUnder(page, words, undefined);
        await jumpUnderNextTouch(page, AIMED_AT, y - words.y);

        await page.touchscreen.tap(words.x, words.y);

        await framesOrAMomentPassed(page);
        await expect(choice(page, AIMED_AT)).not.toBeChecked();
        await settle(sheet);
        await page.touchscreen.tap(words.x, words.y);
        await expect(choice(page, AIMED_AT)).toBeChecked();
      });

      test("leaves its sheet open when it began on the veil, also for a later press by code", async ({
        page,
      }) => {
        sample.startAfresh();
        await serveSampleArt(page);
        await page.goto("/");
        const sheet = await openViewOptions(page);
        const { x, y } = await centreOf(choice(page, AIMED_AT));
        const veil = { x, y: (await topOf(sheet)) - ABOVE };
        await jumpUnderNextTouch(page, AIMED_AT, y - veil.y);

        await page.touchscreen.tap(veil.x, veil.y);

        await framesOrAMomentPassed(page);
        await expect(choice(page, AIMED_AT)).not.toBeChecked();
        await choice(page, AIMED_AT).evaluate((element: HTMLElement) => {
          element.click();
        });
        await framesOrAMomentPassed(page);
        await expect(choice(page, AIMED_AT)).toBeChecked();
        await expect(sheet).toHaveAttribute("data-state", "open");
      });

      test("gives no focus to a field that slid under it, and the next tap does", async ({
        page,
      }) => {
        sample.startAfresh();
        await serveSampleArt(page);
        await page.goto("/");
        const sheet = await openViewOptions(page);
        await putFieldBefore(choice(page, AIMED_AT));
        const field = sheet.getByRole("textbox", { name: MADE_FIELD });
        const { x, y } = await centreOf(field);
        const veil = { x, y: (await topOf(sheet)) - ABOVE };
        await jumpUnderNextTouch(page, AIMED_AT, y - veil.y);

        await page.touchscreen.tap(veil.x, veil.y);

        await framesOrAMomentPassed(page);
        await expect(field).not.toBeFocused();
        await page.touchscreen.tap(veil.x, veil.y);
        await expect(field).toBeFocused();
      });
    },
  );

  test.describe(`a pointer on a moving sheet, ${platform}`, () => {
    test.use({ platform, backend: sample.backend });
    test.skip(
      ({ browserName, hasTouch }) => browserName !== "chromium" || !hasTouch,
      "only Chromium sends a pen, or a finger that makes no tap",
    );

    for (const pointerType of ["mouse", "pen"] as const) {
      test(`is never dropped for a ${pointerType}, right after a finger that made no tap`, async ({
        page,
      }) => {
        sample.startAfresh();
        await serveSampleArt(page);
        await page.goto("/");
        const sheet = await openViewOptions(page);
        const finger = await fingerOn(page);
        await finger.slide(
          await centreOf(sheet.getByRole("heading").first()),
          SLIDE,
        );
        await shift(sheet, NUDGE);

        await pressWith(
          page,
          pointerType,
          await centreOf(choice(page, AIMED_AT)),
          () => shift(sheet, 2 * NUDGE),
        );

        await expect(choice(page, AIMED_AT)).toBeChecked();
      });
    }
  });
}
