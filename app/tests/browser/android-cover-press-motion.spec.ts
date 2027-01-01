import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  hasPhoneForm,
  selectByLongPress,
  settle,
  test,
} from "./fixtures.ts";
import { heldAnimations, holdScriptedAnimations } from "./held-animations.ts";
import { openLibrary, scrollTo, seriesList } from "./library-pager.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { SAMPLE_SERIES, sampleLibraryOn } from "./screens.ts";
import { serveCovers } from "./served-covers.ts";
import { devToolsFinger } from "./touch-finger.ts";

const LIBRARY = sampleSeries(60);
const FAST_SPATIAL_MS = 383;
const EFFECTS_MS = 233;
const FADE_REDUCED_MS = 150;
const SUNK = 0.97;
const BEFORE_ANY_LONG_PRESS_MS = 60_000;
const LONGEST_PRESS_MS = 800;
const PRESSED = 4;
const OTHER = 5;
const PAST_THE_END_PX = 20_000;
const SAME_WIDTH_PLACES = 0;

let systemMotions: FakeChannel<boolean> | undefined;

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  watchSystemReducedMotion: (channel) => {
    systemMotions = channel;
    return null;
  },
};

test.use({ platform: "android", backend: BACKEND });

test.beforeEach(({ page }) => {
  systemMotions = undefined;
  test.skip(!hasPhoneForm(page, "android"), "a phone's covers");
});

interface Moving {
  readonly id: string;
  readonly duration: number;
}

/** The moves of the covers themselves that are under way, held where they start. */
function moving(page: Page): Promise<Moving[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter(({ id }) => id === "cover-settles" || id === "panel-fades-in")
      .map(({ id, effect }) => ({
        id,
        duration: Number(effect?.getTiming().duration),
      })),
  );
}

function tile(page: Page, at: number): Locator {
  return seriesList(page).getByRole("listitem").nth(at);
}

function art(page: Page, at: number): Locator {
  return tile(page, at).locator(".aspect-cover");
}

async function artWidth(page: Page, at: number): Promise<number> {
  return (await boxOf(art(page, at))).width;
}

function pictureOpacity(page: Page, at: number): Promise<number> {
  return art(page, at)
    .locator("img")
    .first()
    .evaluate((picture) => Number(getComputedStyle(picture).opacity));
}

async function startPicking(page: Page, at: number): Promise<void> {
  await selectByLongPress(page, tile(page, at));
  await expect(tile(page, at).getByRole("checkbox")).toBeChecked();
}

async function finishMoves(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.constructor === Animation) {
        animation.finish();
      }
    }
  });
}

function sinking(link: Locator): Promise<number> {
  return link.evaluate((element) => {
    const { scale } = getComputedStyle(element);
    return scale === "none" ? 1 : Number.parseFloat(scale);
  });
}

function linkIn(page: Page, at: number): Locator {
  return tile(page, at).locator("[data-pickable-link]");
}

interface PressShown {
  readonly isPressed: boolean;
  readonly ripple: string | undefined;
}

const NO_PRESS: PressShown = { isPressed: false, ripple: undefined };

function pressShown(link: Locator): Promise<PressShown> {
  return link.evaluate((element) => ({
    isPressed: element.dataset.pressed !== undefined,
    ripple: element.dataset.ripple,
  }));
}

/** Whether `:active` shades the cover, set by DevTools, whose own finger never sets it as a phone's does. */
async function isShadedWhileActive(
  page: Page,
  link: Locator,
): Promise<boolean> {
  const session = await page.context().newCDPSession(page);
  await link.evaluate((element) => {
    element.dataset.measured = "";
  });
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: "[data-measured]",
  });
  await session.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: ["active"],
  });
  const isShaded = await link.evaluate((element) => {
    for (const animation of element.getAnimations({ subtree: true })) {
      if (animation instanceof CSSTransition) {
        animation.finish();
      }
    }
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--native-color-row-pressed)";
    document.body.append(probe);
    const shade = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return ["", "::after"].some(
      (part) => getComputedStyle(element, part).backgroundColor === shade,
    );
  });
  await session.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: [],
  });
  await session.detach();
  return isShaded;
}

const HELD_TO_PICK: readonly {
  readonly shows: string;
  readonly backend: FakeBackend;
  readonly open: (page: Page) => Promise<unknown>;
  readonly shadesWhileActive: boolean;
  readonly shadesOncePicked: boolean;
}[] = [
  {
    shows: "in the Library",
    backend: BACKEND,
    open: openLibrary,
    shadesWhileActive: true,
    shadesOncePicked: true,
  },
  {
    shows: "in the Library's list",
    backend: {
      ...BACKEND,
      libraryView: async () => ({
        ...(await DEFAULT_BACKEND.libraryView()),
        display: "list",
      }),
    },
    open: openLibrary,
    shadesWhileActive: true,
    shadesOncePicked: false,
  },
  {
    shows: "on a series' page",
    backend: sampleLibraryOn("android"),
    open: async (page) => {
      await page.goto(`/series/${SAMPLE_SERIES}`);
    },
    shadesWhileActive: false,
    shadesOncePicked: false,
  },
];

test.describe("picking a cover in the phone's form", { tag: "@native" }, () => {
  test("shrinks the cover into its panel from its own size", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    const whole = await artWidth(page, PRESSED);

    await startPicking(page, PRESSED);

    expect(await artWidth(page, PRESSED)).toBeCloseTo(whole, SAME_WIDTH_PLACES);
    expect(await moving(page)).toEqual([
      { id: "cover-settles", duration: FAST_SPATIAL_MS },
      { id: "panel-fades-in", duration: EFFECTS_MS },
    ]);
    await finishMoves(page);
    expect(await artWidth(page, PRESSED)).toBeLessThan(whole - 1);
  });

  test("grows the cover back once it is no longer picked", async ({ page }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await startPicking(page, PRESSED);
    await tile(page, OTHER).getByRole("checkbox").click();
    await finishMoves(page);
    const picked = await artWidth(page, PRESSED);

    await tile(page, PRESSED).getByRole("checkbox").click();
    await expect(tile(page, PRESSED).getByRole("checkbox")).not.toBeChecked();

    expect(await artWidth(page, PRESSED)).toBeCloseTo(
      picked,
      SAME_WIDTH_PLACES,
    );
    expect(await moving(page)).toEqual([
      { id: "cover-settles", duration: FAST_SPATIAL_MS },
    ]);
  });

  test("only shrinks the covers in view when all are picked, and never again on a scroll", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await openLibrary(page);
    await startPicking(page, PRESSED);
    await finishMoves(page);

    await page.getByRole("button", { name: "Select all" }).click();
    await expect(tile(page, 0).getByRole("checkbox")).toBeChecked();

    const played = await moving(page);
    expect(played.length).toBeGreaterThan(1);
    expect(played.length).toBeLessThan(LIBRARY.length / 2);
    expect(new Set(played.map(({ id }) => id))).toEqual(
      new Set(["cover-settles"]),
    );
    await finishMoves(page);
    const held = await heldAnimations(page);
    await scrollTo(page, PAST_THE_END_PX);
    await expect(
      seriesList(page).getByText(LIBRARY.at(-1)?.title ?? "", {
        exact: true,
      }),
    ).toBeInViewport();
    expect(await heldAnimations(page)).toEqual(held);
  });

  test("only fades the panel in under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await holdScriptedAnimations(page);
    await openLibrary(page);

    await startPicking(page, PRESSED);

    expect(await moving(page)).toEqual([
      { id: "panel-fades-in", duration: FADE_REDUCED_MS },
    ]);
  });
});

test.describe(
  "picking a cover that has its picture",
  { tag: "@native" },
  () => {
    test.use({ backend: sampleLibraryOn("android") });

    test("lets the panel show through the cover no sooner than it is there", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "covers served by DevTools");
      await serveCovers(page);
      await holdScriptedAnimations(page);
      await openLibrary(page);
      await expect.poll(() => pictureOpacity(page, PRESSED)).toBe(1);

      await startPicking(page, PRESSED);
      expect(await pictureOpacity(page, PRESSED)).toBe(1);
      await finishMoves(page);
      expect(await pictureOpacity(page, PRESSED)).toBeLessThan(1);

      await tile(page, OTHER).getByRole("checkbox").click();
      await finishMoves(page);
      await tile(page, PRESSED).getByRole("checkbox").click();
      await expect(tile(page, PRESSED).getByRole("checkbox")).not.toBeChecked();
      expect(await pictureOpacity(page, PRESSED)).toBe(1);
    });
  },
);

test.describe(
  "pressing a cover on an Android phone",
  {
    tag: "@native",
  },
  () => {
    test.beforeEach(({ browserName }) => {
      test.skip(browserName !== "chromium", "a finger sent by DevTools");
    });

    test("sinks it under the finger and lets it spring back", async ({
      page,
    }) => {
      await page.clock.install();
      await openLibrary(page);
      const link = linkIn(page, PRESSED);
      const box = await boxOf(link);
      await page.clock.pauseAt(Date.now() + BEFORE_ANY_LONG_PRESS_MS);

      const finger = await devToolsFinger(
        page,
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        { steps: 1 },
      );

      await expect.poll(() => sinking(link)).toBeCloseTo(SUNK, 2);
      await finger.to(0, -3 * box.height);
      await expect.poll(() => sinking(link)).toBe(1);
      await finger.release();
    });

    test("leaves the covers alone while a finger scrolls them", async ({
      page,
    }) => {
      await openLibrary(page);
      const link = linkIn(page, PRESSED);
      const box = await boxOf(link);
      await link.evaluate((element) => {
        const note = (): void => {
          if (Number.parseFloat(getComputedStyle(element).scale) < 1) {
            element.dataset.sank = "";
          }
          requestAnimationFrame(note);
        };
        note();
      });
      await page.addStyleTag({
        content: `:root { --delay-press: ${String(BEFORE_ANY_LONG_PRESS_MS)}ms !important; }`,
      });

      const finger = await devToolsFinger(
        page,
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        { steps: 4 },
      );
      await expect(link).toHaveAttribute("data-pressed");
      await finger.to(0, -box.height);

      expect(await link.getAttribute("data-pressed")).toBeNull();
      await finger.release();
      await settle(page.getByRole("main"));
      await expect(link).not.toHaveAttribute("data-sank");
    });

    for (const {
      shows,
      backend,
      open,
      shadesWhileActive,
      shadesOncePicked,
    } of HELD_TO_PICK) {
      test.describe(shows, () => {
        test.use({ backend });

        test("lets go of it as the hold picks it, with the finger still down", async ({
          page,
        }) => {
          await page.clock.install();
          await open(page);
          const cover = page.locator("main li [data-pickable-link]").first();
          await cover.evaluate((link) => {
            link.scrollIntoView({ block: "center" });
          });
          await settle(page.getByRole("main"));
          const press = async () => {
            const box = await boxOf(cover);
            return devToolsFinger(
              page,
              { x: box.x + box.width / 2, y: box.y + box.height / 2 },
              { steps: 1 },
            );
          };
          const expectPressed = async (isShaded: boolean) => {
            await expect.poll(() => pressShown(cover)).not.toEqual(NO_PRESS);
            expect(await isShadedWhileActive(page, cover)).toBe(isShaded);
          };
          await page.clock.pauseAt(Date.now() + BEFORE_ANY_LONG_PRESS_MS);

          const finger = await press();
          await expectPressed(shadesWhileActive);
          await page.clock.runFor(LONGEST_PRESS_MS);
          await expect(cover).toHaveAttribute("aria-checked", "true");

          expect(await pressShown(cover)).toEqual(NO_PRESS);
          expect(await isShadedWhileActive(page, cover)).toBe(false);
          await expect.poll(() => sinking(cover)).toBe(1);

          await finger.release();
          await expect(cover).toHaveAttribute("aria-checked", "true");
          const next = await press();
          await expectPressed(shadesOncePicked);
          await next.release();
          await expect(cover).not.toHaveAttribute("aria-checked", "true");
        });
      });
    }

    for (const still of [
      "reduced motion",
      "Navigation off",
      "Remove animations",
    ] as const) {
      test(`keeps it at its size with ${still}`, async ({ page }) => {
        if (still === "reduced motion") {
          await page.emulateMedia({ reducedMotion: "reduce" });
        }
        if (still === "Navigation off") {
          await page.addInitScript((key) => {
            localStorage.setItem(key, "navigation");
          }, ANIMATIONS_PREFERENCE_KEY);
        }
        await holdScriptedAnimations(page);
        await openLibrary(page);
        if (still === "Remove animations") {
          await expect.poll(() => systemMotions).toBeDefined();
          await systemMotions?.send(true);
          await expect(page.locator(":root")).toHaveAttribute(
            "data-system-motion",
            "removed",
          );
        }
        const link = linkIn(page, PRESSED);
        const box = await boxOf(link);

        const finger = await devToolsFinger(
          page,
          { x: box.x + box.width / 2, y: box.y + box.height / 2 },
          { steps: 1 },
        );

        await expect(link).toHaveAttribute("data-pressed");
        expect(await sinking(link)).toBe(1);
        if (still !== "reduced motion") {
          await finger.to(0, 0);
          await expect(tile(page, PRESSED).getByRole("checkbox")).toBeChecked();
          expect(await moving(page)).toEqual([]);
        }
        await finger.release();
      });
    }
  },
);
