import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test as base,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  pressControl,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";

const LOOK_KEY = "omnileaf.readerSettings.all";
const DIRECTION_KEY = "omnileaf.readingMode.newSeries";
const STILL_KEY = "omnileaf.animationsStill";
const PREVIEW = "[data-page-turn-preview]";

interface ReplayContext {
  readonly usesSpring: boolean;
  readonly reportedPages: number[];
}

const test = base.extend<{ replayContext: ReplayContext }>({
  replayContext: async ({ platform }, use) => {
    await use({ usesSpring: platform === "android", reportedPages: [] });
  },
  backend: async ({ replayContext }, use) => {
    await use({
      ...readerBackend(DEFAULT_BACKEND),
      pageShown: (_, number) => {
        replayContext.reportedPages.push(number);
        return null;
      },
    });
  },
});

async function openSettings(page: Page): Promise<Locator> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await showReadingSettingsTab(page, "Controls");
  return page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
}

async function shownMiniature(preview: Locator): Promise<string | undefined> {
  return preview.evaluate((viewport) => {
    const frame = viewport.getBoundingClientRect();
    const center = frame.left + frame.width / 2;
    const shown = [
      ...viewport.querySelectorAll(":scope > div > div > div"),
    ].find((miniature) => {
      const bounds = miniature.getBoundingClientRect();
      return bounds.left < center && bounds.right > center;
    });
    const first = shown?.firstElementChild;
    const last = shown?.lastElementChild;
    if (!shown || !first || !last) {
      return undefined;
    }
    const card = shown.getBoundingClientRect();
    const emptyAbove = first.getBoundingClientRect().top - card.top;
    const emptyBelow = card.bottom - last.getBoundingClientRect().bottom;
    return emptyAbove < emptyBelow ? "start" : "end";
  });
}

async function startPreview(replay: Locator) {
  return replay.evaluate((button, selector) => {
    const preview = button.parentElement?.querySelector(selector);
    if (!(button instanceof HTMLButtonElement) || !preview) {
      throw new Error("Page turn preview is missing");
    }
    button.click();
    return preview.getAnimations({ subtree: true }).map((animation) => {
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect)) {
        throw new Error("Page turn keyframes are missing");
      }
      const { duration, easing } = effect.getTiming();
      const from: unknown = effect.getKeyframes()[0]?.["translate"];
      animation.pause();
      animation.currentTime = 0;
      return { duration, easing, from };
    });
  }, PREVIEW);
}

async function replayButton(settings: Locator): Promise<Locator> {
  await expect(settings).toBeVisible();
  await settle(settings);
  const replay = settings.getByRole("button", { name: "Replay page turn" });
  await expect(replay).toBeVisible();
  return replay;
}

const cases = [
  { speed: "fast", duration: 220 },
  { speed: "normal", duration: 350, direction: "rightToLeft" },
  { speed: "slow", duration: 500 },
  { speed: "instant", duration: 0 },
  { speed: "slide", duration: 350 },
  { speed: "slide", duration: 0, still: true },
  { speed: "slow", duration: 0, reducedMotion: "reduce" },
] as const;

for (const example of cases) {
  const { speed } = example;
  const direction = "direction" in example ? example.direction : "leftToRight";
  const still = "still" in example;
  const reducedMotion =
    "reducedMotion" in example ? example.reducedMotion : "no-preference";

  test(
    `replays ${speed} in ${direction}${still ? " with legacy motion disabled" : reducedMotion === "reduce" ? " with reduced motion" : ""}`,
    { tag: "@native" },
    async ({ page, replayContext: { usesSpring, reportedPages } }) => {
      const duration = speed === "slide" && usesSpring ? 383 : example.duration;
      await page.emulateMedia({ reducedMotion });
      await page.addInitScript(
        ({ keys, values }) => {
          keys.forEach((key, index) => {
            localStorage.setItem(key, values[index] ?? "");
          });
        },
        {
          keys: [LOOK_KEY, DIRECTION_KEY, STILL_KEY],
          values: [
            JSON.stringify(
              speed === "fast" || speed === "instant"
                ? INSTANT_TURNS
                : { pageTurn: speed },
            ),
            direction,
            still ? "reader" : "",
          ],
        },
      );
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      const shown = page.getByRole("img", { name: "Page 1", exact: true });
      await expect(shown).toBeVisible();
      const settings = await openSettings(page);
      const replay = await replayButton(settings);
      if (speed === "fast") {
        await settings.getByRole("combobox", { name: "Page turn" }).click();
        await page.getByRole("option", { name: "Fast · 220 ms" }).click();
      }
      const preview = settings.locator(PREVIEW);
      const reportedBefore = [...reportedPages];
      const before = await page.evaluate(() => ({
        storage: JSON.stringify(localStorage),
        history: history.length,
        url: location.href,
      }));
      const initial = direction === "rightToLeft" ? "-100%" : "100%";
      const start = await shownMiniature(preview);
      expect(start).toBe("start");

      const easing = await preview.evaluate(
        (element, token) => {
          const easing = getComputedStyle(element)
            .getPropertyValue(token)
            .trim();
          return new KeyframeEffect(null, [], { easing }).getTiming().easing;
        },
        usesSpring ? "--ease-fast-spatial" : "--ease-emphasized",
      );
      const expectedMotion =
        duration === 0 ? [] : [{ duration, easing, from: initial }];
      let previous = start;
      for (const turn of [1, 2]) {
        expect(await startPreview(replay)).toEqual(expectedMotion);
        if (duration > 0) {
          const firstFrame = await shownMiniature(preview);
          expect(firstFrame, "turn starts on the resting page").toBe(previous);
          await preview.evaluate((element) => {
            for (const animation of element.getAnimations({ subtree: true })) {
              animation.finish();
            }
          });
        }
        const resting = await shownMiniature(preview);
        expect(resting, `visible page changes on turn ${String(turn)}`).toBe(
          turn === 1 ? "end" : "start",
        );
        previous = resting;
      }
      await expect(shown).toBeVisible();
      expect(reportedPages).toEqual(reportedBefore);
      expect(
        await page.evaluate(() => ({
          storage: JSON.stringify(localStorage),
          history: history.length,
          url: location.href,
        })),
      ).toEqual(before);
    },
  );
}

test(
  "replays with keyboard and touch at large text sizes",
  { tag: "@native" },
  async ({ page, platform }, info) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.addInitScript(
      ({ key, look }) => {
        localStorage.setItem(key, look);
      },
      { key: LOOK_KEY, look: JSON.stringify(INSTANT_TURNS) },
    );
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const settings = await openSettings(page);
    const replay = await replayButton(settings);
    const preview = settings.locator(PREVIEW);
    expect(await shownMiniature(preview)).toBe("start");
    await settings.getByRole("combobox", { name: "Page turn" }).focus();
    await page.keyboard.press("Tab");
    await expect(replay).toBeFocused();

    await page.keyboard.press("Space");

    expect(await shownMiniature(preview)).toBe("end");
    if (info.project.use.hasTouch === true) {
      await replay.tap();
      expect(await shownMiniature(preview)).toBe("start");
    }
    if (platform !== undefined) {
      expect((await boxOf(replay)).height).toBeGreaterThanOrEqual(44);
    }
  },
);

for (const change of ["speed", "direction", "reduced motion"] as const) {
  test(`cancels an in-flight preview when ${change} changes`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const settings = await openSettings(page);
    const replay = await replayButton(settings);
    const preview = settings.locator(PREVIEW);
    await settings.getByRole("combobox", { name: "Page turn" }).click();
    await page.getByRole("option", { name: "Slow · 500 ms" }).click();
    const first = await startPreview(replay);
    expect(first).toHaveLength(1);
    expect(
      await startPreview(replay),
      "one animation after rapid replay",
    ).toEqual(first);

    if (change === "reduced motion") {
      await page.emulateMedia({ reducedMotion: "reduce" });
    } else if (change === "direction") {
      await settings
        .getByRole("combobox", { name: "Reading mode" })
        .selectOption({ label: "Right to left" });
    } else {
      await settings.getByRole("combobox", { name: "Page turn" }).click();
      await page.getByRole("option", { name: "Fast · 220 ms" }).click();
    }

    await expect
      .poll(() =>
        preview.evaluate(
          (element) => element.getAnimations({ subtree: true }).length,
        ),
      )
      .toBe(0);
  });
}
