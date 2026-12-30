import type { Locator, Page } from "@playwright/test";

import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { devToolsFinger } from "./touch-finger.ts";

const ANIMATIONS_STILL = "omnileaf.animationsStill";
const READER_LOOK = "omnileaf.readerSettings.all";
const GUIDES_SEEN = [
  "omnileaf.readerGuide.leftToRight",
  "omnileaf.readerGuide.rightToLeft",
];
const TABLET = { width: 820, height: 1180 };
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const FAST_SPATIAL_MS = 383;
const EFFECTS_MS = 233;
const FAST_EFFECTS_MS = 150;
const GROW_MS = 200;
const NORMAL_TURN_MS = 350;
const EASING_PLACES = 3;
const OPENING = {
  reading: { state: "started", page: 14 },
  startPage: 13,
} as const;

interface Played {
  readonly tab: string | null;
  readonly slot: string | null;
  readonly tag: string;
  readonly name: string;
  readonly ms: number;
  readonly easing: string;
}

interface Settled {
  readonly ms: number;
  readonly easing: string;
}

declare global {
  interface Window {
    played?: Played[];
    settledTurns?: Settled[];
  }
}

let systemMotions: FakeChannel<boolean> | undefined;

test.beforeEach(({ platform }) => {
  test.skip(platform !== "android", "Android phones' motion");
  systemMotions = undefined;
});

function watchingSystemMotion(base: FakeBackend): FakeBackend {
  return {
    ...base,
    watchSystemReducedMotion: (channel) => {
      systemMotions = channel;
      return null;
    },
  };
}

/** Notes every transition and CSS animation as it starts, with its timing, so a test never races one that has already ended. */
async function notePlayed(page: Page): Promise<void> {
  await page.addInitScript((places) => {
    window.played = [];
    const rounded = (easing: string): string =>
      easing.replace(/\d+\.\d+/g, (number) =>
        String(Number(Number(number).toFixed(places))),
      );
    const note = (target: EventTarget | null, name: string): void => {
      if (!(target instanceof Element)) {
        return;
      }
      const running = target
        .getAnimations()
        .find(
          (animation) =>
            (animation instanceof CSSTransition &&
              animation.transitionProperty === name) ||
            (animation instanceof CSSAnimation &&
              animation.animationName === name),
        );
      const effect = running?.effect;
      if (!(effect instanceof KeyframeEffect)) {
        return;
      }
      const timing = effect.getTiming().easing ?? "linear";
      window.played?.push({
        tab: target.closest<HTMLElement>("[data-tab]")?.dataset.tab ?? null,
        slot: target.closest<HTMLElement>("[data-slot]")?.dataset.slot ?? null,
        tag: target.tagName.toLowerCase(),
        name,
        ms: Number(effect.getComputedTiming().duration),
        easing: rounded(
          timing === "linear"
            ? (effect.getKeyframes()[0]?.easing ?? timing)
            : timing,
        ),
      });
    };
    document.addEventListener("transitionrun", (event) => {
      note(event.target, event.propertyName);
    });
    document.addEventListener("animationstart", (event) => {
      note(event.target, event.animationName);
    });
  }, EASING_PLACES);
}

function played(page: Page): Promise<Played[]> {
  return page.evaluate(() => window.played ?? []);
}

async function forgetPlayed(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.played = [];
  });
}

function easingToken(page: Page, name: string): Promise<string> {
  return page.evaluate(
    ({ token, places }) => {
      const probe = document.createElement("div");
      probe.style.transitionTimingFunction = `var(--ease-${token})`;
      document.body.append(probe);
      const easing = getComputedStyle(probe).transitionTimingFunction;
      probe.remove();
      return easing.replace(/\d+\.\d+/g, (number) =>
        String(Number(Number(number).toFixed(places))),
      );
    },
    { token: name, places: EASING_PLACES },
  );
}

async function holdStill(page: Page, groups: string): Promise<void> {
  await page.addInitScript(
    ({ key, still }) => {
      localStorage.setItem(key, still);
    },
    { key: ANIMATIONS_STILL, still: groups },
  );
}

async function removeAnimationsOnThePhone(page: Page): Promise<void> {
  await expect.poll(() => systemMotions).toBeDefined();
  await systemMotions?.send(true);
  await expect(page.locator(":root")).toHaveAttribute(
    "data-system-motion",
    "removed",
  );
}

async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
}

test.describe("the bottom bar", { tag: "@native" }, () => {
  test.use({ backend: watchingSystemMotion(DEFAULT_BACKEND) });

  function navigation(page: Page): Locator {
    return page.getByRole("navigation", { name: "Main" });
  }

  async function openTheLibrary(page: Page): Promise<void> {
    await page.goto("/");
    await expect(navigation(page)).toBeVisible();
  }

  /** Reads the moves only once the new pill is fully shown, since Android starts them two frames after the tab becomes current and the browser may report the pill's grow another frame after its fade. */
  async function openHistoryFromTheLibrary(page: Page): Promise<Played[]> {
    const history = navigation(page).getByRole("link", { name: "History" });
    const pill = history.locator('[data-slot="navigation-pill"]');
    await settle(navigation(page));
    await expect(pill).toHaveCSS("opacity", "0");
    await forgetPlayed(page);

    await history.click();
    await expect(history).toHaveAttribute("aria-current", "page");
    await expect(pill).toHaveCSS("opacity", "1");
    await nextFrames(page);
    return (await played(page)).filter(
      ({ slot }) => slot === "navigation-pill" || slot === "navigation-icon",
    );
  }

  test("grows the new tab's pill on the fast spatial spring, and fades pills and fills icons on the effects time", async ({
    page,
  }) => {
    await notePlayed(page);
    await openTheLibrary(page);

    const moves = await openHistoryFromTheLibrary(page);

    const spring = await easingToken(page, "fast-spatial");
    const effects = await easingToken(page, "effects");
    const pills = moves.filter(({ slot }) => slot === "navigation-pill");
    const glyphs = moves.filter(({ slot }) => slot === "navigation-icon");
    expect(pills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tab: "history",
          name: "pill-grow",
          ms: FAST_SPATIAL_MS,
          easing: spring,
        }),
        expect.objectContaining({
          tab: "library",
          name: "opacity",
          ms: EFFECTS_MS,
          easing: effects,
        }),
      ]),
    );
    expect(glyphs.filter(({ name }) => name === "opacity")).not.toEqual([]);
    for (const glyph of glyphs.filter(({ name }) => name === "opacity")) {
      expect(glyph).toMatchObject({ ms: EFFECTS_MS, easing: effects });
    }
  });

  test("keeps the icon's own moves on their times", async ({ page }) => {
    await notePlayed(page);
    await openTheLibrary(page);

    const moves = await openHistoryFromTheLibrary(page);

    expect(moves).toContainEqual(
      expect.objectContaining({ tab: "history", name: "clock-rewind" }),
    );
  });

  test("changes tabs at once under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await notePlayed(page);
    await openTheLibrary(page);

    expect(await openHistoryFromTheLibrary(page)).toEqual([]);
  });

  test("changes tabs at once once the phone removes animations", async ({
    page,
  }) => {
    await notePlayed(page);
    await openTheLibrary(page);
    await removeAnimationsOnThePhone(page);

    expect(await openHistoryFromTheLibrary(page)).toEqual([]);
  });

  test("changes tabs at once with Navigation off", async ({ page }) => {
    await holdStill(page, "navigation");
    await notePlayed(page);
    await openTheLibrary(page);

    expect(await openHistoryFromTheLibrary(page)).toEqual([]);
  });

  test("keeps an Android tablet's rail on the grow time and the emphasized curve", async ({
    page,
  }) => {
    await page.setViewportSize(TABLET);
    await notePlayed(page);
    await openTheLibrary(page);

    const moves = await openHistoryFromTheLibrary(page);

    const emphasized = await easingToken(page, "emphasized");
    expect(moves).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tab: "history",
          name: "pill-grow",
          ms: GROW_MS,
          easing: emphasized,
        }),
      ]),
    );
    for (const glyph of moves.filter(
      ({ slot, name }) => slot === "navigation-icon" && name === "opacity",
    )) {
      expect(glyph).toMatchObject({ ms: GROW_MS, easing: emphasized });
    }
  });
});

test.describe("the reader", { tag: "@native" }, () => {
  test.use({
    backend: readerBackend(watchingSystemMotion(DEFAULT_BACKEND), OPENING),
  });

  async function openBook(
    page: Page,
    look: object = {},
    still?: string,
  ): Promise<void> {
    await page.addInitScript(
      ({ key, value, guides, stillKey, stillGroups }) => {
        localStorage.setItem(key, value);
        for (const guide of guides) {
          localStorage.setItem(guide, "seen");
        }
        if (stillGroups !== undefined) {
          localStorage.setItem(stillKey, stillGroups);
        }
      },
      {
        key: READER_LOOK,
        value: JSON.stringify(look),
        guides: GUIDES_SEEN,
        stillKey: ANIMATIONS_STILL,
        stillGroups: still,
      },
    );
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
    ).toBeAttached();
    await expect(
      page.getByRole("main").getByRole("img", { name: "Page 14", exact: true }),
    ).toBeVisible();
  }

  async function hideTheBars(page: Page): Promise<Played[]> {
    const settings = page.getByRole("button", {
      name: "Reading settings",
      exact: true,
    });
    await expect(settings).toBeVisible();
    await settle(page.locator("main"));
    await forgetPlayed(page);
    await page
      .locator("[data-tap-zones]")
      .getByRole("button", { name: /the controls$/ })
      .press("Enter");
    await expect(page.locator("[data-reader-resting-count]")).toBeAttached();
    await nextFrames(page);
    return (await played(page)).filter(({ tag }) => tag === "header");
  }

  interface Settle {
    readonly moving: number;
    readonly ms: number[];
    readonly easings: string[];
  }

  async function turnWithArrow(page: Page): Promise<Settle> {
    await expect(
      page.getByRole("main").locator('img[alt="Page 15"]'),
    ).not.toHaveClass(/invisible/);
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("main").getByRole("img", { name: "Page 15", exact: true }),
    ).toBeAttached();
    return page.evaluate((places) => {
      const moving = document
        .getAnimations()
        .filter(
          (animation) =>
            !(animation instanceof CSSTransition) &&
            !(animation instanceof CSSAnimation) &&
            animation.effect instanceof KeyframeEffect &&
            animation.effect
              .getKeyframes()
              .some((frame) => "translate" in frame),
        );
      const timings = moving.map((animation) => animation.effect?.getTiming());
      for (const animation of moving) {
        animation.finish();
      }
      return {
        moving: moving.length,
        ms: [...new Set(timings.map((timing) => Number(timing?.duration)))],
        easings: [
          ...new Set(
            timings.map((timing) =>
              String(timing?.easing).replace(/\d+\.\d+/g, (number) =>
                String(Number(Number(number).toFixed(places))),
              ),
            ),
          ),
        ],
      };
    }, EASING_PLACES);
  }

  for (const { device, viewport } of [
    { device: "an Android phone", viewport: undefined },
    { device: "an Android phone on its side", viewport: PHONE_ON_ITS_SIDE },
    { device: "an Android tablet", viewport: TABLET },
  ]) {
    test(`fades and slides the bars on the effects curve over the fast effects time on ${device}`, async ({
      page,
    }) => {
      if (viewport !== undefined) {
        await page.setViewportSize(viewport);
      }
      await notePlayed(page);
      await openBook(page);

      const moves = await hideTheBars(page);

      const effects = await easingToken(page, "effects");
      expect(moves).not.toEqual([]);
      for (const move of moves) {
        expect(move).toMatchObject({ ms: FAST_EFFECTS_MS, easing: effects });
      }
    });
  }

  test("hides the bars at once under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await notePlayed(page);
    await openBook(page);

    expect(await hideTheBars(page)).toEqual([]);
  });

  test("hides the bars at once once the phone removes animations", async ({
    page,
  }) => {
    await notePlayed(page);
    await openBook(page);
    await removeAnimationsOnThePhone(page);

    expect(await hideTheBars(page)).toEqual([]);
  });

  test("hides the bars at once with Reader controls off", async ({ page }) => {
    await notePlayed(page);
    await openBook(page, {}, "reader");

    expect(await hideTheBars(page)).toEqual([]);
  });

  /** Notes each page a turn settles as its animation starts, so a test never races one that has already ended. */
  async function noteTurns(page: Page): Promise<void> {
    await page.addInitScript((places) => {
      window.settledTurns = [];
      const { animate } = Element.prototype as {
        animate: (
          this: Element,
          ...args: Parameters<Element["animate"]>
        ) => Animation;
      };
      Element.prototype.animate = function noted(keyframes, options) {
        const animation = animate.call(this, keyframes, options);
        const { effect } = animation;
        if (
          effect instanceof KeyframeEffect &&
          effect.getKeyframes().some((frame) => "translate" in frame)
        ) {
          window.settledTurns?.push({
            ms: Number(effect.getTiming().duration),
            easing: String(effect.getTiming().easing).replace(
              /\d+\.\d+/g,
              (number) => String(Number(Number(number).toFixed(places))),
            ),
          });
        }
        return animation;
      };
    }, EASING_PLACES);
  }

  async function turnWithAFinger(page: Page): Promise<Settled[]> {
    await expect(
      page.getByRole("main").locator('img[alt="Page 15"]'),
    ).not.toHaveClass(/invisible/);
    const { width, height } = viewportOf(page);
    const finger = await devToolsFinger(
      page,
      { x: width * 0.8, y: height / 2 },
      { steps: 6 },
    );
    await finger.to(-width * 0.6);
    await page.evaluate(() => {
      window.settledTurns = [];
    });
    await finger.release();
    await expect(
      page.getByRole("main").getByRole("img", { name: "Page 15", exact: true }),
    ).toBeAttached();
    await expect
      .poll(() => page.evaluate(() => window.settledTurns?.length))
      .toBeGreaterThan(0);
    return page.evaluate(() => window.settledTurns ?? []);
  }

  async function expectAFingerTurnOnTheSpring(page: Page): Promise<void> {
    await noteTurns(page);
    await openBook(page, { pageTurn: "slide" });

    const settled = await turnWithAFinger(page);

    const spring = await easingToken(page, "fast-spatial");
    for (const move of settled) {
      expect(move).toEqual({ ms: FAST_SPATIAL_MS, easing: spring });
    }
  }

  test("settles a turn let go by a finger on the fast spatial spring", async ({
    page,
  }) => {
    await expectAFingerTurnOnTheSpring(page);
  });

  test("settles a Slide turn on the fast spatial spring", async ({ page }) => {
    await openBook(page, { pageTurn: "slide" });

    const turn = await turnWithArrow(page);

    expect(turn.moving).toBeGreaterThan(0);
    expect(turn.ms).toEqual([FAST_SPATIAL_MS]);
    expect(turn.easings).toEqual([await easingToken(page, "fast-spatial")]);
  });

  for (const [speed, milliseconds] of [
    ["fast", 220],
    ["normal", 350],
    ["slow", 500],
  ] as const) {
    test(`settles a ${speed} page turn in ${String(milliseconds)} ms with Reader controls off`, async ({
      page,
    }) => {
      await openBook(page, { pageTurn: speed }, "reader");

      const turn = await turnWithArrow(page);

      expect(turn.ms).toEqual([milliseconds]);
      expect(turn.easings).toEqual([await easingToken(page, "fast-spatial")]);
    });
  }

  test("turns a Slow page at once under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openBook(page, { pageTurn: "slow" });

    expect((await turnWithArrow(page)).moving).toBe(0);
  });

  test("keeps sliding pages with Reader controls off, as Page turn is its own setting", async ({
    page,
  }) => {
    await openBook(page, { pageTurn: "slide" }, "reader");

    const turn = await turnWithArrow(page);

    expect(turn.moving).toBeGreaterThan(0);
    expect(turn.ms).toEqual([FAST_SPATIAL_MS]);
  });

  test("turns a Slide page at once under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openBook(page, { pageTurn: "slide" });

    expect((await turnWithArrow(page)).moving).toBe(0);
  });

  test("turns a Slide page at once once the phone removes animations", async ({
    page,
  }) => {
    await openBook(page, { pageTurn: "slide" });
    await removeAnimationsOnThePhone(page);

    expect((await turnWithArrow(page)).moving).toBe(0);
  });

  for (const { device, viewport } of [
    { device: "an Android phone on its side", viewport: PHONE_ON_ITS_SIDE },
    { device: "an Android tablet", viewport: TABLET },
  ]) {
    test.describe(`on ${device}`, () => {
      test.use({ viewport });

      test("settles a Slide turn on the upright phone's fast spatial spring", async ({
        page,
      }) => {
        await openBook(page, { pageTurn: "slide" });

        const turn = await turnWithArrow(page);

        expect(turn.ms).toEqual([FAST_SPATIAL_MS]);
        expect(turn.easings).toEqual([await easingToken(page, "fast-spatial")]);
      });

      test("settles a turn let go by a finger on the upright phone's fast spatial spring", async ({
        page,
      }) => {
        await expectAFingerTurnOnTheSpring(page);
      });

      test("settles a Normal page turn in its own time on the upright phone's curve with Reader controls off", async ({
        page,
      }) => {
        await openBook(page, { pageTurn: "normal" }, "reader");

        const turn = await turnWithArrow(page);

        expect(turn.ms).toEqual([NORMAL_TURN_MS]);
        expect(turn.easings).toEqual([await easingToken(page, "fast-spatial")]);
      });

      test("keeps sliding pages with Reader controls off, as on an upright phone", async ({
        page,
      }) => {
        await openBook(page, { pageTurn: "slide" }, "reader");

        const turn = await turnWithArrow(page);

        expect(turn.moving).toBeGreaterThan(0);
        expect(turn.ms).toEqual([FAST_SPATIAL_MS]);
      });
    });
  }
});
