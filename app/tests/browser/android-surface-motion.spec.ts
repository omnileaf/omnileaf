import type { Locator, Page } from "@playwright/test";

import { BackSwipes, moved, started } from "./back-swipe.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import {
  BOOK_ID,
  pressControl,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { devToolsFinger } from "./touch-finger.ts";

const EMPHASIZED = "cubic-bezier(0.2, 0, 0, 1)";
const DECELERATE = "cubic-bezier(0.05, 0.7, 0.1, 1)";
const ACCELERATE = "cubic-bezier(0.3, 0, 0.8, 0.15)";
const SPRING = /^linear\(/;
const ANIMATIONS_STILL = "omnileaf.animationsStill";
const SLOW_RELEASE_MS = 2000;
const UNDER_A_THIRD = 0.3;
const PAST_A_THIRD = 0.4;
const PULL_UP_PX = -60;
const DRAG_STEPS = 6;
const HELD_GROWTH_MS = 100_000;
const PART_GROWN = 0.2;
const REVEAL_STEP_MS = 5;
const ROLES = 7;
const LAST_ROLE_TAPPABLE_MS = 250;
const BACK_PROGRESS = 0.6;
const backSwipes = new BackSwipes();

interface Started {
  readonly who: string;
  readonly property: string;
  readonly ms: number;
  readonly easing: string;
  readonly from: string;
  readonly to: string;
}

declare global {
  interface Window {
    startedTransitions?: Started[];
  }
}

let systemMotions: FakeChannel<boolean> | undefined;
let shelf = new FakeShelf([]);

test.beforeEach(() => {
  shelf = new FakeShelf([{ state: "started", page: 14 }]);
  systemMotions = undefined;
  backSwipes.forget();
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    keepsDetailEdits: () => true,
    seriesDetails: () => ({
      title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
      people: { fromFile: [], edited: null },
      tags: { fromFile: [], edited: null },
      summary: { fromFile: "", edited: null },
      year: null,
      language: null,
      isMarkedAdult: false,
      isRatedAdult: false,
    }),
    watchSystemReducedMotion: (channel) => {
      systemMotions = channel;
      return null;
    },
    watchBackSwipes: backSwipes.watch,
  },
});

/** Notes every transition and animation the moment it starts, with its timing and its first and last values, so a test never races one that has already ended. */
async function noteStartedTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.startedTransitions = [];
    const whoIs = (target: Element): string => {
      if (
        target.matches("[data-dialog-overlay], [data-alert-dialog-overlay]")
      ) {
        return "scrim";
      }
      if (target.matches("[data-tooltip-content]")) {
        return "tooltip";
      }
      return target.getAttribute("role") ?? target.tagName.toLowerCase();
    };
    const note = (
      target: EventTarget | null,
      property: string,
      key: string,
      isRunning: (animation: Animation) => boolean,
    ): void => {
      if (!(target instanceof Element)) {
        return;
      }
      const effect = target.getAnimations().find(isRunning)?.effect;
      if (!(effect instanceof KeyframeEffect)) {
        return;
      }
      const keyframes = effect.getKeyframes();
      const timing = effect.getTiming().easing ?? "linear";
      window.startedTransitions?.push({
        who: whoIs(target),
        property,
        ms: Number(effect.getComputedTiming().duration),
        easing: timing === "linear" ? (keyframes[0]?.easing ?? timing) : timing,
        from: String(keyframes[0]?.[key]),
        to: String(keyframes.at(-1)?.[key]),
      });
    };
    document.addEventListener("transitionrun", (event) => {
      note(
        event.target,
        event.propertyName,
        event.propertyName.replace(/-([a-z])/g, (_, letter: string) =>
          letter.toUpperCase(),
        ),
        (animation) =>
          animation instanceof CSSTransition &&
          animation.transitionProperty === event.propertyName,
      );
    });
    document.addEventListener("animationstart", (event) => {
      note(
        event.target,
        event.animationName,
        "clipPath",
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === event.animationName,
      );
    });
  });
}

/** Holds the next menu's reveal in the step that starts it, so neither a slow test nor a stalled page can miss it. */
async function holdNextReveal(page: Page): Promise<void> {
  await page.evaluate(() => {
    const watch = new MutationObserver(() => {
      const reveal = document
        .getAnimations()
        .find(
          (animation) =>
            animation instanceof CSSAnimation &&
            animation.animationName === "menu-reveal",
        );
      if (reveal !== undefined) {
        watch.disconnect();
        reveal.pause();
      }
    });
    watch.observe(document, {
      attributes: true,
      childList: true,
      subtree: true,
    });
  });
}

/** Holds a menu's reveal part of the way open and reads where its clip starts. */
function holdRevealAt(
  menu: Locator,
  share: number,
): Promise<{ readonly from: string }> {
  return menu.evaluate((element, part) => {
    const reveal = element
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === "menu-reveal",
      );
    const effect = reveal?.effect;
    const duration = Number(effect?.getComputedTiming().duration);
    if (
      reveal === undefined ||
      !(effect instanceof KeyframeEffect) ||
      !Number.isFinite(duration)
    ) {
      throw new Error("the menu is not being uncovered");
    }
    reveal.pause();
    reveal.currentTime = duration * part;
    return { from: String(effect.getKeyframes()[0]?.clipPath) };
  }, share);
}

/** Steps a menu's held reveal through its whole time and notes when the middle of each item first takes a tap. */
function tappableTimes(menu: Locator): Promise<(number | null)[]> {
  return menu.evaluate((element, stepMs) => {
    const reveal = element
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === "menu-reveal",
      );
    const duration = Number(reveal?.effect?.getComputedTiming().duration);
    if (reveal === undefined || !Number.isFinite(duration)) {
      throw new Error("the menu is not being uncovered");
    }
    reveal.pause();
    const items = [...element.querySelectorAll("[role=option]")];
    const times: (number | null)[] = items.map(() => null);
    for (let ms = 0; ms <= duration; ms += stepMs) {
      reveal.currentTime = ms;
      getComputedStyle(element).getPropertyValue("clip-path");
      items.forEach((item, index) => {
        const box = item.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        if (times[index] === null && hit !== null && item.contains(hit)) {
          times[index] = ms;
        }
      });
    }
    return times;
  }, REVEAL_STEP_MS);
}

/** Holds the reveal of the menu or list `item` sits in at the first moment the top of the item shows, and says whether its middle shows yet. */
function holdRevealAtTopOf(item: Locator): Promise<boolean> {
  return item.evaluate((element, stepMs) => {
    const menu = element.closest("[role=menu], [role=listbox]");
    const reveal = menu
      ?.getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === "menu-reveal",
      );
    const duration = Number(reveal?.effect?.getComputedTiming().duration);
    if (menu === null || reveal === undefined || !Number.isFinite(duration)) {
      throw new Error("the menu is not being uncovered");
    }
    reveal.pause();
    const isShownAt = (y: number): boolean => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, y);
      return hit !== null && element.contains(hit);
    };
    for (let ms = 0; ms <= duration; ms += stepMs) {
      reveal.currentTime = ms;
      getComputedStyle(menu).getPropertyValue("clip-path");
      const box = element.getBoundingClientRect();
      if (isShownAt(box.top + 1)) {
        return isShownAt(box.top + box.height / 2);
      }
    }
    throw new Error("the reveal never showed the item");
  }, REVEAL_STEP_MS);
}

async function tapWithFinger(page: Page, target: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(target);
  const finger = await devToolsFinger(
    page,
    { x: x + width / 2, y: y + height / 2 },
    { steps: 1 },
  );
  await finger.release();
}

async function slowReveals(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `:root, :root * { --native-duration-flyout: ${String(HELD_GROWTH_MS)}ms !important; }`,
  });
}

/** Reads two frames on, since a transition's start is announced on the frame after it begins. */
function startedOn(page: Page, who: string): Promise<Started[]> {
  return page.evaluate(async (name) => {
    for (let frame = 0; frame < 2; frame += 1) {
      await new Promise(requestAnimationFrame);
    }
    return (window.startedTransitions ?? [])
      .filter((started) => started.who === name)
      .sort((one, other) => one.property.localeCompare(other.property));
  }, who);
}

async function forgetStarted(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.startedTransitions = [];
  });
}

async function holdStill(page: Page, groups: string): Promise<void> {
  await page.addInitScript(
    ({ key, still }) => {
      localStorage.setItem(key, still);
    },
    { key: ANIMATIONS_STILL, still: groups },
  );
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

async function openMenu(page: Page): Promise<Locator> {
  await page
    .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
    .click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

async function openBookSheet(page: Page): Promise<Locator> {
  await page
    .getByRole("button", { name: `More for ${shelf.titleOf(0)}` })
    .click();
  const sheet = page.getByRole("dialog", { name: shelf.titleOf(0) });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function openDiscard(page: Page): Promise<Locator> {
  await openMenu(page);
  await page.getByRole("menuitem", { name: "Edit details" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("A different title");
  await page.getByRole("button", { name: "Close" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Discard your changes?",
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function dragSheet(
  page: Page,
  sheet: Locator,
  distance: number,
): Promise<void> {
  const handle = await boxOf(sheet.locator("[data-sheet-handle]"));
  const finger = await devToolsFinger(
    page,
    { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
    { steps: DRAG_STEPS },
  );
  await finger.to(0, distance);
  await page.clock.runFor(SLOW_RELEASE_MS);
  await finger.release();
}

async function reportSystemMotion(isRemoved: boolean): Promise<void> {
  await expect.poll(() => systemMotions).toBeDefined();
  await systemMotions?.send(isRemoved);
}

function properties(transitions: Started[]): string[] {
  return transitions.map(({ property }) => property);
}

async function holdBack(page: Page, sheet: Locator): Promise<string | null> {
  await settle(sheet);
  await backSwipes.send(started());
  await backSwipes.send(moved(BACK_PROGRESS));
  await page.evaluate(
    () =>
      new Promise((frame) => {
        requestAnimationFrame(() => {
          frame(undefined);
        });
      }),
  );
  return sheet.getAttribute("data-back");
}

async function showTooltip(page: Page): Promise<Locator> {
  const more = page.getByRole("button", {
    name: `More for ${shelf.titleOf(0)}`,
  });
  await more.focus();
  await page.keyboard.press("Shift+Tab");
  await settle(page.locator("body"));
  await forgetStarted(page);
  await page.keyboard.press("Tab");
  const tooltip = page.locator("[data-tooltip-content]");
  await expect(tooltip).toBeVisible();
  return tooltip;
}

test.describe(
  "menus, dialogs and sheets on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's own motion");
      await noteStartedTransitions(page);
    });

    test.describe("with motion", () => {
      test("grows a menu down from its button, its height on the emphasized curve over 500 ms as it fades in on fast effects", async ({
        page,
      }) => {
        await openSeries(page);

        await openMenu(page);

        const started = await startedOn(page, "menu");
        expect(started).toEqual([
          {
            who: "menu",
            property: "menu-reveal",
            ms: 500,
            easing: EMPHASIZED,
            from: "inset(-16px -16px 100%)",
            to: expect.any(String),
          },
          {
            who: "menu",
            property: "opacity",
            ms: 150,
            easing: expect.stringMatching(SPRING),
            from: "0",
            to: "1",
          },
        ]);
      });

      test("puts focus on a menu's first item while the menu is still growing", async ({
        page,
      }) => {
        await openSeries(page);
        await slowReveals(page);
        await page
          .getByRole("button", {
            name: `More for ${SERIES_TITLE}`,
            exact: true,
          })
          .focus();

        await page.keyboard.press("Enter");

        await expect(page.getByRole("menuitem").first()).toBeFocused();
        expect(
          await page
            .getByRole("menu")
            .evaluate((menu) =>
              menu
                .getAnimations()
                .map((animation) =>
                  animation instanceof CSSAnimation
                    ? `${animation.animationName} ${animation.playState}`
                    : "",
                ),
            ),
        ).toContain("menu-reveal running");
      });

      test("acts on an item already uncovered while the menu is still opening", async ({
        page,
      }) => {
        await openSeries(page);
        await slowReveals(page);
        const menu = await openMenu(page);
        await holdRevealAt(menu, PART_GROWN);
        const edit = page.getByRole("menuitem", { name: "Edit details" });
        const isUncovered = await edit.evaluate((item) => {
          const box = item.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          );
          return hit !== null && item.contains(hit);
        });

        await edit.tap();

        expect(isUncovered).toBe(true);
        await expect(
          page.getByRole("textbox", { name: "Title" }),
        ).toBeVisible();
      });

      test("lets every role of the seven-item Role menu be tapped within 250 ms, top first", async ({
        page,
      }) => {
        await openSeries(page);
        await openMenu(page);
        await page.getByRole("menuitem", { name: "Edit details" }).click();
        await page.getByRole("button", { name: "Add a person" }).click();
        await holdNextReveal(page);
        await page.getByRole("combobox", { name: "Role" }).click();
        const roles = page.getByRole("listbox");
        await expect(roles).toBeVisible();

        const times = await tappableTimes(roles);

        expect(times).toHaveLength(ROLES);
        expect(times.every((ms) => ms !== null)).toBe(true);
        expect(times).toEqual(
          [...times].sort((one, other) => (one ?? 0) - (other ?? 0)),
        );
        expect(
          Math.max(...times.map((ms) => ms ?? Infinity)),
        ).toBeLessThanOrEqual(LAST_ROLE_TAPPABLE_MS);
      });

      test("acts on an item a finger taps as soon as the reveal shows it, the menu opened with a finger too", async ({
        page,
      }) => {
        await openSeries(page);
        await holdNextReveal(page);
        await tapWithFinger(
          page,
          page.getByRole("button", {
            name: `More for ${SERIES_TITLE}`,
            exact: true,
          }),
        );
        const edit = page.getByRole("menuitem", { name: "Edit details" });
        const isMiddleShown = await holdRevealAtTopOf(edit);

        await tapWithFinger(page, edit);

        expect(isMiddleShown).toBe(false);
        await expect(
          page.getByRole("textbox", { name: "Title" }),
        ).toBeVisible();
      });

      test("chooses the role a finger taps as soon as the Role menu's reveal shows it, the menu opened with a finger too", async ({
        page,
      }) => {
        await openSeries(page);
        await openMenu(page);
        await page.getByRole("menuitem", { name: "Edit details" }).click();
        await page.getByRole("button", { name: "Add a person" }).click();
        const role = page.getByRole("combobox", { name: "Role" });
        await settle(page.getByRole("dialog").filter({ has: role }).last());
        await holdNextReveal(page);
        await tapWithFinger(page, role);
        const last = page.getByRole("option").last();
        const lastRole = (await last.textContent())?.trim() ?? "";
        const isMiddleShown = await holdRevealAtTopOf(last);

        await tapWithFinger(page, last);

        expect(isMiddleShown).toBe(false);
        await expect(page.getByRole("listbox")).toHaveCount(0);
        await expect(role).toContainText(lastRole);
      });

      test("fades a tooltip in over fast effects", async ({ page }) => {
        await openSeries(page);

        await showTooltip(page);

        const shown = (await startedOn(page, "tooltip")).filter(
          ({ to }) => to === "1",
        );
        expect(shown).toEqual([
          expect.objectContaining({
            property: "opacity",
            ms: 150,
            easing: expect.stringMatching(SPRING),
          }),
        ]);
      });

      test("shrinks an ordinary sheet under a back swipe while only the reader is held still", async ({
        page,
      }) => {
        await holdStill(page, "reader");
        await openSeries(page);

        const sheet = await openBookSheet(page);

        expect(await holdBack(page, sheet)).toBe("held");
      });

      test("holds an ordinary sheet still under a back swipe with Sheets and menus off", async ({
        page,
      }) => {
        await holdStill(page, "sheets");
        await openSeries(page);

        const sheet = await openBookSheet(page);

        expect(await holdBack(page, sheet)).toBeNull();
      });

      test("closes a menu in 150 ms on the emphasized accelerate curve", async ({
        page,
      }) => {
        await openSeries(page);
        await settle(await openMenu(page));
        await forgetStarted(page);

        await page.keyboard.press("Escape");

        await expect(page.getByRole("menu")).toHaveCount(0);
        const started = await startedOn(page, "menu");
        expect(
          started.map(({ property, ms, easing }) => [property, ms, easing]),
        ).toEqual([
          ["clip-path", 150, ACCELERATE],
          ["opacity", 150, ACCELERATE],
        ]);
      });

      test("drops a confirm dialog in on emphasized decelerate over 500 ms, its scrim keeping pace", async ({
        page,
      }) => {
        await openSeries(page);
        await openDiscard(page);

        const dialog = await startedOn(page, "alertdialog");
        const scrims = await startedOn(page, "scrim");
        expect(
          dialog.map(({ property, ms, easing }) => [property, ms, easing]),
        ).toEqual([
          ["clip-path", 500, DECELERATE],
          ["opacity", 500, DECELERATE],
          ["transform", 500, DECELERATE],
        ]);
        expect(scrims.at(-1)).toMatchObject({
          property: "opacity",
          ms: 500,
          easing: DECELERATE,
        });
      });

      test("folds a confirm dialog back up over 150 ms on emphasized accelerate, its scrim keeping pace", async ({
        page,
      }) => {
        await openSeries(page);
        const dialog = await openDiscard(page);
        await settle(dialog);
        await forgetStarted(page);

        await page.getByRole("button", { name: "Keep editing" }).click();

        await expect(dialog).toHaveCount(0);
        const folding = await startedOn(page, "alertdialog");
        const scrims = await startedOn(page, "scrim");
        expect(
          folding.map(({ property, ms, easing }) => [property, ms, easing]),
        ).toEqual([
          ["clip-path", 150, ACCELERATE],
          ["opacity", 150, ACCELERATE],
          ["transform", 150, ACCELERATE],
        ]);
        expect(folding.at(-1)?.to).toBe("translateY(-22px) scaleY(0.9)");
        expect(scrims.at(-1)).toMatchObject({
          property: "opacity",
          ms: 150,
          easing: ACCELERATE,
        });
      });

      test("raises a sheet on emphasized decelerate over 400 ms with its scrim, and lowers both on emphasized accelerate over 300 ms", async ({
        page,
      }) => {
        await openSeries(page);
        const sheet = await openBookSheet(page);
        const rising = [
          ...(await startedOn(page, "dialog")),
          ...(await startedOn(page, "scrim")),
        ];
        await settle(sheet);
        await forgetStarted(page);

        await page.keyboard.press("Escape");

        await expect(sheet).toHaveCount(0);
        const lowering = [
          ...(await startedOn(page, "dialog")),
          ...(await startedOn(page, "scrim")),
        ];
        expect(
          rising.map(({ property, ms, easing }) => [property, ms, easing]),
        ).toEqual([
          ["translate", 400, DECELERATE],
          ["opacity", 400, DECELERATE],
        ]);
        expect(
          lowering.map(({ property, ms, easing }) => [property, ms, easing]),
        ).toEqual([
          ["translate", 300, ACCELERATE],
          ["opacity", 300, ACCELERATE],
        ]);
      });

      test("slides a sheet let go before a third of its height back on fast spatial, its scrim with it", async ({
        page,
      }) => {
        await page.clock.install();
        await openSeries(page);
        const sheet = await openBookSheet(page);
        await settle(sheet);
        const { height } = await boxOf(sheet);
        await forgetStarted(page);

        await dragSheet(page, sheet, height * UNDER_A_THIRD);

        await expect(sheet).toBeVisible();
        const back = [
          ...(await startedOn(page, "dialog")),
          ...(await startedOn(page, "scrim")),
        ];
        expect(back).toEqual([
          expect.objectContaining({
            property: "translate",
            ms: 383,
            easing: expect.stringMatching(SPRING),
            to: "none",
          }),
          expect.objectContaining({
            property: "opacity",
            ms: 383,
            easing: expect.stringMatching(SPRING),
            to: "1",
          }),
        ]);
      });

      test("closes a sheet let go past a third of its height on emphasized accelerate", async ({
        page,
      }) => {
        await page.clock.install();
        await openSeries(page);
        const sheet = await openBookSheet(page);
        await settle(sheet);
        const { height } = await boxOf(sheet);
        await forgetStarted(page);

        await dragSheet(page, sheet, height * PAST_A_THIRD);

        await expect(sheet).toHaveCount(0);
        const closing = await startedOn(page, "dialog");
        expect(closing).toEqual([
          expect.objectContaining({
            property: "translate",
            ms: 300,
            easing: ACCELERATE,
          }),
        ]);
      });
    });

    test.describe("the reader's sheets", () => {
      test.use({
        backend: readerBackend(
          { ...DEFAULT_BACKEND, watchBackSwipes: backSwipes.watch },
          {
            reading: { state: "started", page: 14 },
            startPage: 13,
          },
        ),
      });

      async function openBook(page: Page): Promise<void> {
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await waitForTheBook(page);
      }

      async function openReadingSettings(page: Page): Promise<Locator> {
        await openBook(page);
        await pressControl(
          page.getByRole("button", { name: "Reading settings", exact: true }),
          "tap",
        );
        const sheet = page.getByRole("dialog", { name: "Reading settings" });
        await expect(sheet).toBeVisible();
        return sheet;
      }

      async function openJumpToBook(page: Page): Promise<Locator> {
        await openBook(page);
        await pressControl(
          page.getByRole("button", { name: /Jump to a book/u }),
          "tap",
        );
        const sheet = page.getByRole("dialog", { name: "Jump to a book" });
        await expect(sheet).toBeVisible();
        return sheet;
      }

      test("holds Reading settings still under a back swipe with Reader controls off", async ({
        page,
      }) => {
        await holdStill(page, "reader");

        const sheet = await openReadingSettings(page);

        expect(await holdBack(page, sheet)).toBeNull();
      });

      test("shrinks Reading settings under a back swipe with only Sheets and menus off", async ({
        page,
      }) => {
        await holdStill(page, "sheets");

        const sheet = await openReadingSettings(page);

        expect(await holdBack(page, sheet)).toBe("held");
      });

      test("raises Jump to a book while Sheets and menus is off", async ({
        page,
      }) => {
        await holdStill(page, "sheets");

        await openJumpToBook(page);

        expect(properties(await startedOn(page, "dialog"))).toContain(
          "translate",
        );
      });

      test("shows Jump to a book at once with Reader controls off", async ({
        page,
      }) => {
        await holdStill(page, "reader");

        await openJumpToBook(page);

        expect(await startedOn(page, "dialog")).toEqual([]);
        expect(await startedOn(page, "scrim")).toEqual([]);
      });

      test("grows the Direction menu up from its bottom edge, above the reader's bar", async ({
        page,
      }) => {
        await openBook(page);
        await slowReveals(page);

        await pressControl(
          page
            .getByRole("group", { name: "Quick settings" })
            .getByRole("button")
            .first(),
        );

        const menu = page.getByRole("menu", { name: "Reading direction" });
        await expect(menu).toHaveAttribute("data-side", "top");
        expect(await holdRevealAt(menu, 0)).toEqual({
          from: "inset(100% -16px -16px)",
        });
      });

      test("expands Reading settings on emphasized decelerate after it slid back from a drag", async ({
        page,
      }) => {
        const sheet = await openReadingSettings(page);
        await settle(sheet);
        await page.clock.install();
        await dragSheet(page, sheet, 24);
        await settle(sheet);
        await forgetStarted(page);

        await sheet.locator("[data-sheet-handle]").tap();

        expect(await startedOn(page, "dialog")).toContainEqual(
          expect.objectContaining({
            property: "height",
            ms: 400,
            easing: DECELERATE,
          }),
        );
      });

      test("raises Reading settings as every sheet rises while Sheets and menus is off", async ({
        page,
      }) => {
        await holdStill(page, "sheets");

        await openReadingSettings(page);

        const rising = [
          ...(await startedOn(page, "dialog")),
          ...(await startedOn(page, "scrim")),
        ];
        expect(
          rising.map(({ property, ms, easing }) => [property, ms, easing]),
        ).toEqual(
          expect.arrayContaining([
            ["translate", 400, DECELERATE],
            ["opacity", 400, DECELERATE],
          ]),
        );
      });

      test("shows Reading settings at once with Reader controls off", async ({
        page,
      }) => {
        await holdStill(page, "reader");

        await openReadingSettings(page);

        expect(await startedOn(page, "dialog")).toEqual([]);
        expect(await startedOn(page, "scrim")).toEqual([]);
      });
    });

    test.describe("with reduced motion", () => {
      test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
      });

      test("fades a menu in where it opens, over the reduced fade, without growing", async ({
        page,
      }) => {
        await openSeries(page);

        await openMenu(page);

        const started = await startedOn(page, "menu");
        expect(started).toEqual([
          expect.objectContaining({
            property: "opacity",
            ms: 150,
            from: "0",
            to: "1",
          }),
        ]);
      });

      test("fades a confirm dialog and its scrim in over the reduced fade, without dropping", async ({
        page,
      }) => {
        await openSeries(page);
        await openDiscard(page);

        expect(properties(await startedOn(page, "alertdialog"))).toEqual([
          "opacity",
        ]);
        expect(await startedOn(page, "scrim")).toEqual([
          expect.objectContaining({ property: "opacity", ms: 150 }),
        ]);
      });

      test("shows a tooltip at once", async ({ page }) => {
        await openSeries(page);

        await showTooltip(page);

        expect(await startedOn(page, "tooltip")).toEqual([]);
      });

      test("fades a sheet in where it rests, without rising", async ({
        page,
      }) => {
        await openSeries(page);

        await openBookSheet(page);

        expect(await startedOn(page, "dialog")).toEqual([
          expect.objectContaining({ property: "opacity", ms: 150 }),
        ]);
      });

      test("follows the finger, then puts a sheet back at once", async ({
        page,
      }) => {
        await openSeries(page);
        const sheet = await openBookSheet(page);
        await settle(sheet);
        const rest = await boxOf(sheet);
        await forgetStarted(page);

        await dragSheet(page, sheet, PULL_UP_PX);

        expect(await startedOn(page, "dialog")).toEqual([]);
        expect((await boxOf(sheet)).y).toBeCloseTo(rest.y, 0);
      });

      test("follows the finger, then closes a sheet at once", async ({
        page,
      }) => {
        await page.clock.install();
        await openSeries(page);
        const sheet = await openBookSheet(page);
        await settle(sheet);
        const { height } = await boxOf(sheet);
        await forgetStarted(page);

        await dragSheet(page, sheet, height * PAST_A_THIRD);

        await expect(sheet).toHaveCount(0);
        expect(await startedOn(page, "dialog")).toEqual([]);
        expect(await startedOn(page, "scrim")).toEqual([]);
      });
    });

    test.describe("held still", () => {
      for (const { name, beforeOpening, onceOpen } of [
        {
          name: "with Sheets and menus off",
          beforeOpening: (page: Page) => holdStill(page, "sheets"),
          onceOpen: () => Promise.resolve(),
        },
        {
          name: "once the phone removes animations",
          beforeOpening: () => Promise.resolve(),
          onceOpen: () => reportSystemMotion(true),
        },
      ]) {
        test(`opens a menu, a sheet and a confirm dialog without moving ${name}`, async ({
          page,
        }) => {
          await beforeOpening(page);
          await openSeries(page);
          await onceOpen();

          const sheet = await openBookSheet(page);
          await page.keyboard.press("Escape");
          await expect(sheet).toHaveCount(0);
          await openDiscard(page);

          expect(await startedOn(page, "menu")).toEqual([]);
          expect(await startedOn(page, "dialog")).toEqual([]);
          expect(await startedOn(page, "alertdialog")).toEqual([]);
          expect(await startedOn(page, "scrim")).toEqual([]);
        });
      }

      test("shows a tooltip at once with Sheets and menus off", async ({
        page,
      }) => {
        await holdStill(page, "sheets");
        await openSeries(page);

        await showTooltip(page);

        expect(await startedOn(page, "tooltip")).toEqual([]);
      });
    });
  },
);
