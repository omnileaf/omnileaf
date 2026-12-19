import type { Locator, Page } from "@playwright/test";

import type { FakeChannel } from "./fake-backend.ts";
import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import { BOOK_ID, readerBackend, servePages } from "./reader-book.ts";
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
  },
});

/** Notes every transition the moment it starts, with its timing and its first and last values, so a test never races one that has already ended. */
async function noteStartedTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.startedTransitions = [];
    document.addEventListener("transitionrun", (event) => {
      const { target } = event;
      if (!(target instanceof Element)) {
        return;
      }
      const transition = target
        .getAnimations()
        .find(
          (animation): animation is CSSTransition =>
            animation instanceof CSSTransition &&
            animation.transitionProperty === event.propertyName,
        );
      const effect = transition?.effect;
      if (!(effect instanceof KeyframeEffect)) {
        return;
      }
      const keyframes = effect.getKeyframes();
      const key = event.propertyName.replace(/-([a-z])/g, (_, letter: string) =>
        letter.toUpperCase(),
      );
      const who = target.matches(
        "[data-dialog-overlay], [data-alert-dialog-overlay]",
      )
        ? "scrim"
        : (target.getAttribute("role") ?? target.tagName.toLowerCase());
      window.startedTransitions?.push({
        who,
        property: event.propertyName,
        ms: Number(effect.getComputedTiming().duration),
        easing: effect.getTiming().easing ?? "",
        from: String(keyframes[0]?.[key]),
        to: String(keyframes.at(-1)?.[key]),
      });
    });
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

function properties(started: Started[]): string[] {
  return started.map(({ property }) => property);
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
            property: "clip-path",
            ms: 500,
            easing: EMPHASIZED,
            from: "inset(-16px -16px 100%)",
            to: "inset(-16px)",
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
        await page.addStyleTag({
          content: `:root, :root * { --native-duration-flyout: ${String(HELD_GROWTH_MS)}ms !important; }`,
        });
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
                  animation instanceof CSSTransition
                    ? `${animation.transitionProperty} ${animation.playState}`
                    : "",
                ),
            ),
        ).toContain("clip-path running");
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
        backend: readerBackend(DEFAULT_BACKEND, {
          reading: { state: "started", page: 14 },
          startPage: 13,
        }),
      });

      async function openReadingSettings(page: Page): Promise<void> {
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await page
          .getByRole("button", { name: "Reading settings", exact: true })
          .tap();
        await expect(
          page.getByRole("dialog", { name: "Reading settings" }),
        ).toBeVisible();
      }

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
    });
  },
);
