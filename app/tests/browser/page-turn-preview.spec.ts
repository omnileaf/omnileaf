import type { Locator } from "@playwright/test";

import { DEFAULT_BACKEND, expect, settle, test as base } from "./fixtures.ts";
import { BOOK_ID, readerBackend, servePages } from "./reader-book.ts";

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
            JSON.stringify({ pageTurn: speed === "fast" ? "instant" : speed }),
            direction,
            still ? "reader" : "",
          ],
        },
      );
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      const shown = page.getByRole("img", { name: "Page 1", exact: true });
      await expect(shown).toBeVisible();
      await page
        .getByRole("button", { name: "Reading settings", exact: true })
        .click();
      const settings = page
        .getByRole("dialog", { name: "Reading settings" })
        .or(page.getByRole("complementary", { name: "Reading settings" }));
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
      const track = preview.locator("> div");
      const initial = direction === "rightToLeft" ? "-100%" : "100%";
      await expect(track).toHaveCSS("translate", initial);
      expect(
        await preview.evaluate(
          (element) => element.getAnimations({ subtree: true }).length,
        ),
      ).toBe(0);

      const motion = await replay.evaluate((button, selector) => {
        const preview = button.parentElement?.querySelector(selector);
        if (
          !(button instanceof HTMLButtonElement) ||
          preview === null ||
          preview === undefined
        ) {
          throw new Error("Page turn preview is missing");
        }
        button.click();
        button.click();
        return preview.getAnimations({ subtree: true }).map((animation) => {
          const effect = animation.effect;
          if (!(effect instanceof KeyframeEffect)) {
            throw new Error("Page turn keyframes are missing");
          }
          const { duration, easing } = effect.getTiming();
          const from: unknown = effect.getKeyframes()[0]?.["translate"];
          animation.finish();
          return { duration, easing, from };
        });
      }, PREVIEW);

      const easing = await preview.evaluate(
        (element, token) => {
          const easing = getComputedStyle(element)
            .getPropertyValue(token)
            .trim();
          return new KeyframeEffect(null, [], { easing }).getTiming().easing;
        },
        usesSpring ? "--ease-fast-spatial" : "--ease-emphasized",
      );
      expect(motion).toEqual(
        duration === 0
          ? []
          : [
              {
                duration,
                easing,
                from: initial,
              },
            ],
      );
      await expect(track).toHaveCSS("translate", "none");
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
  async ({ page }, info) => {
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await page
      .getByRole("button", { name: "Reading settings", exact: true })
      .click();
    const settings = page
      .getByRole("dialog", { name: "Reading settings" })
      .or(page.getByRole("complementary", { name: "Reading settings" }));
    const replay = await replayButton(settings);
    const track = settings.locator(PREVIEW).locator("> div");
    await settings.getByRole("combobox", { name: "Page turn" }).focus();
    await page.keyboard.press("Tab");
    await expect(replay).toBeFocused();

    await page.keyboard.press("Space");

    await expect(track).toHaveCSS("translate", "none");
    if (info.project.use.hasTouch === true) {
      await replay.tap();
      await expect(track).toHaveCSS("translate", "none");
      expect(
        await replay.evaluate(
          (button) => button.getBoundingClientRect().height,
        ),
      ).toBeGreaterThanOrEqual(44);
    }
  },
);
