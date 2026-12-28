import type { Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { type FakeBackend } from "./fake-backend.ts";
import { tellScansReplaced } from "./fake-folder-scans.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import {
  ANDROID_EFFECTS_MS,
  easingOf,
  notePlayedMotions,
  playedMotions,
  REDUCED_FADE_MS,
} from "./played-motion.ts";

const FOLDER_RECONNECTED = "library-folder-reconnected";

let isAvailable = false;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryFolders: () => ({
      folders: [
        {
          kind: "linked",
          id: "2",
          name: "Sample Comics",
          location: "/media/Sample Comics",
          isAvailable,
        },
      ],
      next: null,
    }),
  } satisfies FakeBackend,
});

function folder(page: Page) {
  return page.getByRole("listitem").filter({ hasText: "Sample Comics" });
}

async function reconnect(page: Page): Promise<void> {
  isAvailable = true;
  await tellScansReplaced();
  await expect(folder(page)).not.toContainText("Not available");
}

test.describe(
  "a folder reached again on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android phones' motion");
      isAvailable = false;
    });

    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      test(`fades its new words in, the row staying in place, with ${reducedMotion} motion`, async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion });
        await notePlayedMotions(page);
        await page.goto("/settings/library");
        await expect(folder(page)).toContainText("Not available");
        const before = await boxOf(folder(page));
        await reconnect(page);

        const isReduced = reducedMotion === "reduce";
        const played = await playedMotions(page, FOLDER_RECONNECTED);
        expect(played).toHaveLength(2);
        for (const fade of played) {
          expect(fade).toMatchObject({
            ms: isReduced ? REDUCED_FADE_MS : ANDROID_EFFECTS_MS,
            easing: await easingOf(page, isReduced ? "out" : "effects"),
            from: { opacity: "0" },
          });
        }
        expect((await boxOf(folder(page))).y).toBe(before.y);
      });
    }

    test("changes at once with Loading and progress off", async ({ page }) => {
      await page.addInitScript((key) => {
        localStorage.setItem(key, "loading");
      }, ANIMATIONS_PREFERENCE_KEY);
      await notePlayedMotions(page);
      await page.goto("/settings/library");
      await expect(folder(page)).toContainText("Not available");
      await reconnect(page);
      await framesPassed(page);
      expect(await playedMotions(page, FOLDER_RECONNECTED)).toEqual([]);
    });
  },
);
