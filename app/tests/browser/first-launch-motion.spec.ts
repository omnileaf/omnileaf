import type { Locator } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { goToStep } from "./first-launch-steps.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";

const HOME_PATH = "/data/Omnileaf";
const HOME_HEADING =
  /Where Omnileaf saves your data|Your backups and books are in Files/;
const READY_STEP = 4;
const LINK_HEADING = "Already have comics or books?";

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    firstLaunchFinished: () => false,
    libraryFolders: () => ({
      folders: [
        {
          kind: "home",
          id: "1",
          name: "Omnileaf",
          location: HOME_PATH,
          isAvailable: true,
        },
      ],
      next: null,
    }),
  },
});

async function stepAnimationCount(content: Locator): Promise<number> {
  return content.evaluate(
    (element) =>
      element
        .getAnimations({ subtree: true })
        .filter(
          (animation) =>
            animation instanceof CSSAnimation &&
            animation.animationName === "first-launch-step-in",
        ).length,
  );
}

test.describe("with a book folder linked", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      firstLaunchFinished: () => false,
      libraryFolders: () => ({
        folders: [
          {
            kind: "linked",
            id: "2",
            name: "Sample Comics",
            location: "/data/Sample Comics",
            isAvailable: true,
          },
        ],
        next: null,
      }),
    },
  });

  test("grows the finished mark on an Android phone's fast spatial spring", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android phones' motion");
    await goToStep(page, READY_STEP);
    const seal = page.locator("[data-ready-seal]");
    await expect(seal).toHaveCSS("animation-name", "ready-grow");
    await expect(seal).toHaveCSS("animation-duration", "0.383s");
    await expect(seal).toHaveCSS("animation-timing-function", /^linear\(/);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(seal).toHaveCSS("animation-name", "none");
  });
});

for (const mode of ["on", "navigation-off", "off", "reduced"] as const) {
  test(
    `moves between setup steps with motion ${mode}`,
    { tag: "@native" },
    async ({ page }) => {
      if (mode === "reduced") {
        await page.emulateMedia({ reducedMotion: "reduce" });
      } else if (mode !== "on") {
        await page.addInitScript(
          ({ key, groups }) => {
            localStorage.setItem(key, groups);
          },
          {
            key: ANIMATIONS_PREFERENCE_KEY,
            groups:
              mode === "off"
                ? "navigation sheets reader loading"
                : "navigation",
          },
        );
      }

      await goToStep(page, 0);
      await page.addStyleTag({
        content: "main * { animation-play-state: paused !important; }",
      });
      expect(await stepAnimationCount(page.getByRole("main"))).toBe(0);

      const heading = page.getByRole("heading", { level: 1 });
      await page.getByRole("button", { name: "Get started" }).press("Enter");
      await expect(heading).toBeFocused();
      await expect(heading).toHaveText(HOME_HEADING);
      const home = page.getByRole("region", {
        name: /^(Home folder|In Files)$/,
      });
      await expect(home).toHaveCount(1);

      await page
        .getByRole("button", { name: "Continue", exact: true })
        .press("Enter");
      await expect(heading).toHaveText(LINK_HEADING);
      await expect(heading).toBeFocused();
      await expect(page.getByText(HOME_PATH, { exact: true })).toHaveCount(0);
      await expect(page).toHaveURL("/first-launch");

      await expect(home).toHaveCount(0);
      expect(await stepAnimationCount(heading)).toBe(0);
      const folders = page.getByRole("region", { name: "Folders" });
      expect(await stepAnimationCount(folders)).toBe(mode === "on" ? 1 : 0);

      await page
        .getByRole("button", { name: "Back", exact: true })
        .press("Enter");
      await expect(heading).toHaveText(HOME_HEADING);
      await expect(heading).toBeFocused();
      await expect(page).toHaveURL("/first-launch");
      expect(await stepAnimationCount(home)).toBe(mode === "on" ? 1 : 0);
      await expect(folders).toHaveCount(0);

      await page
        .getByRole("button", { name: "Back", exact: true })
        .press("Enter");
      await expect(heading).toHaveText("Welcome to Omnileaf");
      await expect(heading).toBeFocused();
      await expect(home).toHaveCount(0);
    },
  );
}

test("does not replay the step entrance when reduced motion is turned back off", async ({
  page,
}) => {
  await goToStep(page, 0);
  await page.addStyleTag({
    content: "main * { animation-play-state: paused !important; }",
  });
  await page.getByRole("button", { name: "Get started" }).press("Enter");
  const main = page.getByRole("main");
  expect(await stepAnimationCount(main)).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => stepAnimationCount(main)).toBe(0);
  await expect(main.locator("[data-step-entering]")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await stepAnimationCount(main)).toBe(0);
});

test.describe("home details loaded after arrival", () => {
  let reply: PromiseWithResolvers<
    Awaited<ReturnType<typeof DEFAULT_BACKEND.libraryFolders>>
  >;

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      firstLaunchFinished: () => false,
      libraryFolders: () => reply.promise,
    },
  });

  test("does not animate a home card that mounts after the step is focused", async ({
    page,
  }) => {
    reply = Promise.withResolvers();
    await goToStep(page, 0);
    await page.addStyleTag({
      content: "main * { animation-play-state: paused !important; }",
    });
    await page.getByRole("button", { name: "Get started" }).press("Enter");
    await expect(
      page.getByRole("heading", { name: HOME_HEADING }),
    ).toBeFocused();
    const home = page.getByRole("region", { name: "Home folder" });
    await expect(home).toHaveCount(0);

    reply.resolve({
      folders: [
        {
          kind: "home",
          id: "1",
          name: "Omnileaf",
          location: HOME_PATH,
          isAvailable: true,
        },
      ],
      next: null,
    });

    await expect(home).toBeAttached();
    expect(await stepAnimationCount(home)).toBe(0);
  });
});
