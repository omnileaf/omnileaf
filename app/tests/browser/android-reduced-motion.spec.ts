import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  LibraryTab,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { heldAnimations, holdScriptedAnimations } from "./held-animations.ts";

const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
] as LibraryCategory[];
const TABS: readonly LibraryTab[] = [
  { id: { kind: "all" }, isHidden: false },
  { id: { kind: "newChapters" }, isHidden: true },
];
const DRAG_STEPS = 8;
const INSIDE_THE_ROW = 2;
const MOVE_SECONDS = "0.3s";
const NO_SECONDS = "0s";
const NO_ANIMATION = "none";

let systemReducedMotions: FakeChannel<boolean> | undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryCategories: () => [...CATEGORIES],
    categorySeriesCount: () => 6,
    libraryTabs: () => [...TABS],
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

async function reportSystemReducedMotion(isReduced: boolean): Promise<void> {
  await expect.poll(() => systemReducedMotions).toBeDefined();
  await systemReducedMotions?.send(isReduced);
}

function rowOf(page: Page, name: string): Locator {
  return page
    .getByRole("list", { name: "Library tabs" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

async function slideDurationOfNeighbourWhileDragging(
  page: Page,
): Promise<string> {
  const handle = rowOf(page, "Reading").getByRole("button", {
    name: "Move Reading",
  });
  const start = await boxOf(handle);
  const manga = await boxOf(rowOf(page, "Manga"));
  const x = start.x + start.width / 2;
  const startY = start.y + start.height / 2;

  await page.mouse.move(x, startY);
  await page.mouse.down();
  await page.mouse.move(x, manga.y + manga.height - INSIDE_THE_ROW, {
    steps: DRAG_STEPS,
  });
  const duration = await rowOf(page, "Manga").evaluate(
    (row) => getComputedStyle(row).transitionDuration,
  );
  await page.mouse.move(x, startY, { steps: DRAG_STEPS });
  await page.mouse.up();
  return duration;
}

function styleOf(
  page: Page,
  classes: string,
  property: "transitionDuration" | "animationName",
  pseudo?: "::before",
): Promise<string> {
  return page.evaluate(
    ({ className, name, element }) => {
      const probe = document.createElement("div");
      probe.className = className;
      document.body.append(probe);
      const value = getComputedStyle(probe, element)[name];
      probe.remove();
      return value;
    },
    { className: classes, name: property, element: pseudo },
  );
}

function transitionDurationOf(
  page: Page,
  classes: string,
  pseudo?: "::before",
): Promise<string> {
  return styleOf(page, classes, "transitionDuration", pseudo);
}

test.describe(
  "Library tabs with the phone's Remove animations",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Remove animations");
      systemReducedMotions = undefined;
    });

    test("slides the other rows while a tab is dragged until the phone removes animations", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(false);

      const duration = await slideDurationOfNeighbourWhileDragging(page);

      expect(duration).toBe(MOVE_SECONDS);
    });

    test("stops sliding the other rows at once when Remove animations turns on with the app open", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(true);

      const duration = await slideDurationOfNeighbourWhileDragging(page);

      expect(duration).toBe(NO_SECONDS);
    });

    test("slides the other rows again when Remove animations turns off with the app open", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(true);
      await slideDurationOfNeighbourWhileDragging(page);

      await reportSystemReducedMotion(false);
      const duration = await slideDurationOfNeighbourWhileDragging(page);

      expect(duration).toBe(MOVE_SECONDS);
    });

    test("sets a dropped tab down without animating once Remove animations is on", async ({
      page,
    }) => {
      await holdScriptedAnimations(page);
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(true);
      const handle = rowOf(page, "Reading").getByRole("button", {
        name: "Move Reading",
      });
      const start = await boxOf(handle);
      const manga = await boxOf(rowOf(page, "Manga"));
      const x = start.x + start.width / 2;

      await page.mouse.move(x, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, manga.y + manga.height - INSIDE_THE_ROW, {
        steps: DRAG_STEPS,
      });
      await page.mouse.up();

      expect(await heldAnimations(page)).toEqual([]);
    });

    test("stops the safe-motion spinner and starts the reduced-motion fade with the app open", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(false);
      const safe = () =>
        styleOf(page, "motion-safe:animate-spin", "animationName");
      const reduced = () =>
        transitionDurationOf(page, "motion-reduce:duration-grow");
      const before = [await safe(), await reduced()];

      await reportSystemReducedMotion(true);

      expect(before[0]).not.toBe(NO_ANIMATION);
      expect(before[1]).toBe(NO_SECONDS);
      await expect.poll(safe).toBe(NO_ANIMATION);
      await expect.poll(reduced).not.toBe(NO_SECONDS);
    });

    test("keeps a control's pseudo-element fade while Remove animations is off", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(false);

      const duration = await transitionDurationOf(
        page,
        "before:transition-control",
        "::before",
      );

      expect(duration).not.toBe(NO_SECONDS);
    });

    test("fades controls, tints and sheets in again once Remove animations turns off", async ({
      page,
    }) => {
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(true);
      const fades = () =>
        Promise.all(
          ["transition-control", "transition-tint", "fade-motion"].map(
            (utility) => transitionDurationOf(page, utility),
          ),
        );
      const stilled = await fades();

      await reportSystemReducedMotion(false);

      expect(stilled).toEqual([NO_SECONDS, NO_SECONDS, NO_SECONDS]);
      await expect
        .poll(async () => (await fades()).includes(NO_SECONDS))
        .toBe(false);
    });

    test("gives the motion back once the phone keeps animations, though the app opened with reduced motion", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/settings/library/tabs");
      await reportSystemReducedMotion(false);

      const duration = await slideDurationOfNeighbourWhileDragging(page);
      const spinner = await styleOf(
        page,
        "motion-safe:animate-spin",
        "animationName",
      );
      const fade = await transitionDurationOf(page, "transition-control");

      expect([duration, spinner]).toEqual([MOVE_SECONDS, "spin"]);
      expect(fade).not.toBe(NO_SECONDS);
    });

    test("lets Reduce motion be chosen once the phone keeps animations, though the app opened with reduced motion", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/settings/accessibility");
      const reduceMotion = page.getByRole("switch", { name: "Reduce motion" });
      await expect(reduceMotion).toBeDisabled();

      await reportSystemReducedMotion(false);

      await expect(reduceMotion).toBeEnabled();
      await expect(reduceMotion).not.toBeChecked();
    });
  },
);
