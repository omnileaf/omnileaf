import type { Locator, Page } from "@playwright/test";

import { bar, startAutoScroll } from "./auto-scroll.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { SLOW_MOVE_MS } from "./held-animations.ts";
import {
  BOOK_ID,
  openLongStrip,
  pressControl,
  readerBackend,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import {
  showReadingSettingsTab,
  sliderValue,
} from "./reading-settings-tabs.ts";
import {
  devToolsFinger,
  type Finger,
  handOn,
  type Point,
} from "./touch-finger.ts";

const SHARED_KEY = "omnileaf.readerSettings.all";
const LIGHT_OFF = { isOn: false, brightness: 80, warmth: 20 };
/** The light is at the end of its list, so only a finger moving down has room to scroll. */
const SCROLL_PX = 50;
const SLIDE_PX = 60;
const MOVES = { steps: 8 };
const SCREENS = [
  { name: "a phone", viewport: { width: 412, height: 915 } },
  { name: "an upright tablet", viewport: { width: 820, height: 620 } },
  { name: "a sideways tablet", viewport: { width: 1280, height: 620 } },
] as const;
const LIGHTS = [
  { name: "Brightness", value: "80", at: 0.3 },
  { name: "Warmth", value: "20", at: 0.8 },
] as const;

/** A flick that coasts on for half a second. */
const FLICK = { moves: 6, px: 15, everyMs: 16 };
/** What the flick and its coasting scroll, and a little more. */
const COAST_PX = 260;
/** How far above the bottom of the window a slider is caught as it coasts up into view. */
const CAUGHT_PX = 40;
const SCROLLING_FINGER = 1;
const TAPPING_FINGER = 2;
const SCROLL_STEP_PX = 10;

/** Each sheet follows a finger down from anywhere in it, sliders included. */
const PULLED_SHEETS = [
  {
    name: "Auto scroll speed on an Android phone",
    platform: "android",
    viewport: { width: 412, height: 915 },
    backend: tallStripBackend(DEFAULT_BACKEND),
    slider: "Screens a minute",
    open: openSpeedSheet,
  },
  {
    name: "Light on an iPhone",
    platform: "ios",
    viewport: { width: 390, height: 844 },
    backend: readerBackend(DEFAULT_BACKEND),
    slider: "Brightness",
    open: openLightSheet,
  },
] as const;
const PHONES = [
  {
    name: "an Android phone",
    platform: "android",
    viewport: { width: 412, height: 915 },
  },
  {
    name: "an iPhone",
    platform: "ios",
    viewport: { width: 390, height: 844 },
  },
] as const;
const PULL_PX = 50;
const PULLED_AT = 0.5;
/** Far enough for the sheet to take the finger, too short for the browser to start a scroll of its own. */
const TAKEN_PX = 11;
const ASIDE_PX = 3;
/** Just past the touch slop, and further across than down. */
const DIAGONAL = { x: 9, y: 6 } as const;
const NEXT_TOUCHES = [
  {
    does: "a tap",
    act: async (page: Page, slider: Locator) => {
      const { x, y } = await spotOn(slider, 0.8);
      await page.touchscreen.tap(x, y);
    },
  },
  {
    does: "a sideways drag",
    act: async (page: Page, slider: Locator) => {
      const finger = await devToolsFinger(
        page,
        await spotOn(slider, PULLED_AT),
        MOVES,
      );
      await finger.to(2 * SLIDE_PX);
      await finger.release();
    },
  },
  {
    does: "an arrow key",
    act: async (_page: Page, slider: Locator) => {
      await slider.press("ArrowRight");
    },
  },
] as const;

/** Keeps a sheet halfway back from a pull and still moving, however busy the machine is. */
async function releaseHalfwayBack(pull: Finger, sheet: Locator): Promise<void> {
  await sheet.page().addStyleTag({
    content: `:root, :root * { --native-duration-sheet-in: ${String(SLOW_MOVE_MS)}ms !important; }`,
  });
  await pull.release();
  await expect
    .poll(() =>
      sheet.evaluate((element) => {
        const moves = element.getAnimations();
        for (const move of moves) {
          move.currentTime =
            Number(move.effect?.getComputedTiming().duration) / 2;
        }
        return moves.map(({ playState }) => playState);
      }),
    )
    .toEqual(["running"]);
}

async function openSpeedSheet(page: Page): Promise<Locator> {
  await page.clock.install();
  await openLongStrip(page, {
    [SHARED_KEY]: JSON.stringify({ autoScrollSpeed: "set" }),
  });
  await startAutoScroll(page);
  await bar(page)
    .getByRole("button", { name: /^Auto scroll speed, 3 / })
    .click();
  await page.clock.resume();
  return page.getByRole("dialog", { name: "Auto scroll speed" });
}

async function openLightSheet(page: Page): Promise<Locator> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("main > header")).toBeAttached();
  await pressControl(
    page
      .getByRole("group", { name: "Quick settings" })
      .getByRole("button", { name: "Light" }),
  );
  return page.getByRole("dialog", { name: "Light, for this reader only" });
}

/** Flicks the settings up to a slider at their end, telling Chromium when each touch took place, since it throws the page only by the speed those times give. */
async function flickTo(slider: Locator): Promise<void> {
  const page = slider.page();
  await slider.evaluate((element, coasted) => {
    let rows = element.parentElement;
    while (rows !== null && getComputedStyle(rows).overflowY !== "auto") {
      rows = rows.parentElement;
    }
    rows?.scrollTo(0, rows.scrollHeight - rows.clientHeight - coasted);
  }, COAST_PX);
  await framesPassed(page);
  const { x, y, height } = await boxOf(settings(page));
  const from = { x: x + CAUGHT_PX, y: y + height - CAUGHT_PX };
  const session = await page.context().newCDPSession(page);
  const landedAt = Date.now();
  const send = (type: "touchStart" | "touchMove" | "touchEnd", move: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      timestamp: (landedAt + move * FLICK.everyMs) / 1000,
      touchPoints:
        type === "touchEnd"
          ? []
          : [{ id: SCROLLING_FINGER, x: from.x, y: from.y - move * FLICK.px }],
    });
  await send("touchStart", 0);
  for (let move = 1; move <= FLICK.moves; move += 1) {
    await send("touchMove", move);
  }
  await send("touchEnd", FLICK.moves);
  await session.detach();
}

/** Waits until the settings bring a slider into view and are still moving. */
async function coastsIntoView(slider: Locator): Promise<void> {
  await slider.evaluate(
    (element, { caught, restingFrames }) =>
      new Promise<void>((resolve, reject) => {
        const middle = () => {
          const { top, height } = element.getBoundingClientRect();
          return top + height / 2;
        };
        let last = middle();
        let framesAtRest = 0;
        const look = () => {
          const now = middle();
          framesAtRest = now === last ? framesAtRest + 1 : 0;
          if (now < last && now < window.innerHeight - caught) {
            resolve();
          } else if (framesAtRest > restingFrames) {
            reject(new Error("the settings came to rest"));
          } else {
            last = now;
            requestAnimationFrame(look);
          }
        };
        requestAnimationFrame(look);
      }),
    { caught: CAUGHT_PX, restingFrames: 30 },
  );
}

async function spotOn(slider: Locator, along: number): Promise<Point> {
  const { x, y, width, height } = await boxOf(
    slider.locator("xpath=ancestor-or-self::*[@data-slider-root][1]"),
  );
  return { x: x + width * along, y: y + height / 2 };
}

function settings(page: Page): Locator {
  return page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
}

function lightSwitch(page: Page): Locator {
  return settings(page).getByRole("switch", { name: "Light", exact: true });
}

async function openLight(page: Page): Promise<void> {
  await openLongStrip(page, {
    [SHARED_KEY]: JSON.stringify({ light: LIGHT_OFF }),
  });
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await showReadingSettingsTab(page, "Page");
}

async function placeOn(slider: Locator, along: number): Promise<Point> {
  await slider.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await settle(settings(slider.page()));
  return spotOn(slider, along);
}

test.describe(
  "a finger on a slider in the reading settings",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform, isMobile }) => {
      test.skip(platform !== "android" || !isMobile, "touches from DevTools");
    });

    for (const { name: screen, viewport } of SCREENS) {
      test.describe(`on ${screen}`, () => {
        test.use({ viewport, backend: tallStripBackend(DEFAULT_BACKEND) });

        for (const { name, value, at } of LIGHTS) {
          const slider = (page: Page): Locator =>
            settings(page).getByRole("slider", { name });

          test(`scrolls past ${name} and leaves the light as it was`, async ({
            page,
          }) => {
            await openLight(page);
            const start = await placeOn(slider(page), at);
            const before = await boxOf(slider(page));

            const finger = await devToolsFinger(page, start, MOVES);
            await finger.to(0, SCROLL_PX);
            await finger.release();

            await expect
              .poll(async () => (await boxOf(slider(page))).y)
              .not.toBe(before.y);
            await expect(lightSwitch(page)).not.toBeChecked();
            expect(await sliderValue(slider(page))).toBe(value);
          });

          test(`leaves ${name} alone when the next finger moves elsewhere`, async ({
            page,
          }) => {
            await openLight(page);
            const start = await placeOn(slider(page), at);
            const scroll = await devToolsFinger(page, start, MOVES);
            await scroll.to(0, SCROLL_PX);
            await scroll.release();
            const heading = await boxOf(
              settings(page).getByRole("heading", { name: "Reading settings" }),
            );

            const next = await devToolsFinger(page, heading, MOVES);
            await next.to(SLIDE_PX);
            await next.release();

            await expect(lightSwitch(page)).not.toBeChecked();
            expect(await sliderValue(slider(page))).toBe(value);
          });

          test(`leaves ${name} alone when a finger on it stops the settings`, async ({
            page,
          }) => {
            await openLight(page);
            await flickTo(slider(page));
            await coastsIntoView(slider(page));
            const stop = await devToolsFinger(
              page,
              await spotOn(slider(page), at),
              MOVES,
            );
            await framesPassed(page);
            await stop.release();
            await framesPassed(page);

            await expect(lightSwitch(page)).not.toBeChecked();
            expect(await sliderValue(slider(page))).toBe(value);
          });

          test(`leaves ${name} alone when another finger is scrolling the settings`, async ({
            page,
            browserName,
          }) => {
            await openLight(page);
            await placeOn(slider(page), at);
            const sheet = await boxOf(settings(page));
            const row = {
              x: sheet.x + CAUGHT_PX,
              y: (await boxOf(slider(page))).y - SCROLL_PX,
            };
            const hand = await handOn(page, browserName);

            await hand.down(SCROLLING_FINGER, row);
            for (const step of [1, 2, 3, 4]) {
              await framesPassed(page);
              await hand.move(SCROLLING_FINGER, {
                ...row,
                y: row.y + step * SCROLL_STEP_PX,
              });
            }
            await hand.down(TAPPING_FINGER, await spotOn(slider(page), at));
            await hand.up(TAPPING_FINGER);
            await hand.up(SCROLLING_FINGER);
            await framesPassed(page);

            await expect(lightSwitch(page)).not.toBeChecked();
            expect(await sliderValue(slider(page))).toBe(value);
          });

          test(`sets ${name} with a tap`, async ({ page }) => {
            await openLight(page);
            const { x, y } = await placeOn(slider(page), at);

            await page.touchscreen.tap(x, y);

            await expect(lightSwitch(page)).toBeChecked();
            await expect
              .poll(async () => Number(await sliderValue(slider(page))) / 100)
              .toBeCloseTo(at, 1);
          });

          test(`sets ${name} with a sideways drag`, async ({ page }) => {
            await openLight(page);
            const start = await placeOn(slider(page), at);

            const finger = await devToolsFinger(page, start, MOVES);
            await finger.to(at < 0.5 ? SLIDE_PX : -SLIDE_PX);
            const reached = await sliderValue(slider(page));
            await finger.release();

            await expect(lightSwitch(page)).toBeChecked();
            expect(Number(reached)).not.toBe(Number(value));
            expect(await sliderValue(slider(page))).toBe(reached);
          });
        }
      });
    }
  },
);

for (const { name: phone, platform, viewport } of PHONES) {
  test.describe(
    `the reading settings springing back after a pull on ${phone}`,
    { tag: "@native" },
    () => {
      test.skip(
        ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
        "touches from DevTools",
      );
      test.use({
        platform,
        viewport,
        backend: tallStripBackend(DEFAULT_BACKEND),
      });

      for (const { name, value, at } of LIGHTS) {
        test(`leave ${name} alone when a finger lands on it`, async ({
          page,
        }) => {
          await openLight(page);
          const slider = settings(page).getByRole("slider", { name });
          await placeOn(slider, at);
          const rest = await boxOf(settings(page));
          const { x, y, width, height } = await boxOf(
            settings(page).getByRole("heading", { name: "Reading settings" }),
          );
          const pull = await devToolsFinger(
            page,
            { x: x + width / 2, y: y + height / 2 },
            MOVES,
          );
          await pull.to(0, PULL_PX);
          await releaseHalfwayBack(pull, settings(page));
          const halfway = await boxOf(settings(page));
          expect(halfway.y).toBeGreaterThan(rest.y);
          expect(halfway.y).toBeLessThan(rest.y + PULL_PX);

          const landing = await devToolsFinger(
            page,
            await spotOn(slider, at),
            MOVES,
          );
          await landing.release();
          await framesPassed(page);

          await expect(lightSwitch(page)).not.toBeChecked();
          expect(await sliderValue(slider)).toBe(value);

          await settle(settings(page));
          const atRest = await spotOn(slider, at);
          await page.touchscreen.tap(atRest.x, atRest.y);
          await expect(lightSwitch(page)).toBeChecked();
        });
      }
    },
  );
}

for (const { name, platform, viewport, backend, ...sheet } of PULLED_SHEETS) {
  test.describe(
    `a finger that pulls ${name} down from its slider`,
    { tag: "@native" },
    () => {
      test.skip(
        ({ browserName, isMobile }) => browserName !== "chromium" || !isMobile,
        "touches from DevTools",
      );
      test.use({ platform, viewport, backend });

      test("leaves the value alone when the pull turns sideways", async ({
        page,
      }) => {
        const opened = await sheet.open(page);
        await settle(opened);
        const slider = opened.getByRole("slider", { name: sheet.slider });
        const value = await sliderValue(slider);

        const finger = await devToolsFinger(
          page,
          await spotOn(slider, PULLED_AT),
          { steps: 1 },
        );
        await finger.to(ASIDE_PX);
        await finger.to(ASIDE_PX, TAKEN_PX);
        await finger.to(SLIDE_PX, TAKEN_PX);
        const turned = await sliderValue(slider);
        await finger.release();

        expect(turned).toBe(value);
        expect(await sliderValue(slider)).toBe(value);
      });

      test("leaves the value alone when the pull starts diagonally", async ({
        page,
      }) => {
        const opened = await sheet.open(page);
        await settle(opened);
        const slider = opened.getByRole("slider", { name: sheet.slider });
        const value = await sliderValue(slider);
        const { y: top } = await boxOf(opened);

        const finger = await devToolsFinger(
          page,
          await spotOn(slider, PULLED_AT),
          { steps: 1 },
        );
        await finger.to(DIAGONAL.x, DIAGONAL.y);
        await finger.to(DIAGONAL.x, TAKEN_PX);
        await finger.to(SLIDE_PX, 2 * TAKEN_PX);
        await framesPassed(page);
        const { y: pulledTop } = await boxOf(opened);
        const pulled = await sliderValue(slider);
        await finger.release();

        expect(pulledTop).toBeGreaterThan(top);
        expect(pulled).toBe(value);
        expect(await sliderValue(slider)).toBe(value);
      });

      for (const { does, act } of NEXT_TOUCHES) {
        test(`leaves the value alone and the slider ready for ${does}`, async ({
          page,
        }) => {
          const opened = await sheet.open(page);
          await settle(opened);
          const slider = opened.getByRole("slider", { name: sheet.slider });
          const value = await sliderValue(slider);

          const finger = await devToolsFinger(
            page,
            await spotOn(slider, PULLED_AT),
            MOVES,
          );
          await finger.to(0, PULL_PX);
          await finger.release();
          await settle(opened);
          expect(await sliderValue(slider)).toBe(value);

          await act(page, slider);

          await expect
            .poll(async () => Number(await sliderValue(slider)))
            .not.toBe(Number(value));
        });
      }
    },
  );
}
