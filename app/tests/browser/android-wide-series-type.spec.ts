import type { Locator } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  targetOf,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { readRightToLeft } from "./right-to-left.ts";
import { SCREENS, type Screen, visit } from "./screens.ts";
import {
  differing,
  growAndroidFontTo,
  growTextTo,
  widthSpilled,
  withFontScale,
  wordsIn,
} from "./words-look.ts";

const PHONE = { width: 390, height: 844 } as const;
const FORMS = [
  { held: "a tablet on its side", viewport: { width: 1280, height: 800 } },
  { held: "a phone on its side", viewport: { width: 844, height: 390 } },
  { held: "an upright tablet", viewport: { width: 800, height: 1280 } },
] as const;
const SCHEMES = ["light", "dark"] as const;
const DETAILS_CARD = "[role=region][aria-label=Details]";
const LEAST_TARGET = 48;
const LARGEST_ANDROID_FONT = 200;

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen named ${name}`);
  }
  return found;
}

function shadeOf(card: Locator): Promise<string> {
  return card.evaluate((element) => {
    const { backgroundColor, borderTopWidth, boxShadow } =
      getComputedStyle(element);
    return [backgroundColor, borderTopWidth, boxShadow].join(" ");
  });
}

/** The words of a card that reach past its sides or are cut off. */
function wordsOutside(card: Locator): Promise<readonly string[]> {
  return card.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>("*")]
      .filter((part) => {
        const box = part.getBoundingClientRect();
        const isCut =
          getComputedStyle(part).overflowX !== "visible" &&
          part.scrollWidth > part.clientWidth + 1;
        return (
          part.textContent.trim() !== "" &&
          part.checkVisibility() &&
          (box.left < left - 1 || box.right > right + 1 || isCut)
        );
      })
      .map((part) => part.textContent.trim());
  });
}

testOnlyInItsWebview("android");

for (const { held, viewport } of FORMS) {
  test.describe(`a series on ${held}`, { tag: "@native" }, () => {
    test.use({ platform: "android", viewport });

    for (const name of ["series", "series with a long title"]) {
      const screen = screenNamed(name);

      test.describe(`the screen of ${name}`, () => {
        test.use({ backend: screen.backend("android") });

        for (const scale of [1, LARGEST_TEXT_SCALE]) {
          test(`has the phone's type and buttons, at ${String(scale)} times the text`, async ({
            page,
          }) => {
            await visit(page, screen, "android");
            await growTextTo(page, scale);
            const wide = await wordsIn(page, DETAILS_CARD);
            await page.setViewportSize(PHONE);

            expect(wide.length).toBeGreaterThan(20);
            await expect
              .poll(async () => differing(wide, await wordsIn(page)))
              .toEqual([]);
          });
        }

        test("has the phone's type and buttons, read right to left", async ({
          page,
        }) => {
          await readRightToLeft(page);
          await visit(page, screen, "android");
          const wide = await wordsIn(page, DETAILS_CARD);

          await expect(page.locator("main")).toHaveCSS("direction", "rtl");
          expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
          await page.setViewportSize(PHONE);
          await expect
            .poll(async () => differing(wide, await wordsIn(page)))
            .toEqual([]);
        });
      });

      test.describe(`the screen of ${name} at Android's largest font`, () => {
        test.use({ backend: withFontScale(screen.backend("android")) });

        test("keeps to its window", async ({ page, isMobile }) => {
          test.skip(
            !isMobile,
            "only a mobile Chromium zooms the type as Android does",
          );
          await visit(page, screen, "android");
          await growAndroidFontTo(page, LARGEST_ANDROID_FONT);

          expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
        });
      });
    }

    test.describe("its actions", () => {
      const screen = screenNamed("series");
      test.use({ backend: screen.backend("android") });

      test("are Android's buttons, each with room for a finger", async ({
        page,
      }) => {
        await visit(page, screen, "android");
        const about = page.getByRole("region", { name: "About this series" });

        for (const action of [
          about.getByRole("button", { name: /^Tags/ }),
          about.getByRole("button", { name: /^Mark/ }),
          page.getByRole("link", { name: /^Continue Volume/ }),
          page.getByRole("link", { name: "Back to the library" }),
          page.getByRole("button", { name: /^More for/ }),
        ]) {
          const box = await action.boundingBox();
          const target = await targetOf(action);

          expect(box?.height).toBe(40);
          expect(target.height).toBeGreaterThanOrEqual(LEAST_TARGET);
        }
      });

      test("stand beside the phone's words", async ({ page }) => {
        await visit(page, screen, "android");
        const main = page.getByRole("main");

        await expect(main.getByText("Manga · 8 volumes")).toBeVisible();
        await expect(
          main.getByText("2 of 8 volumes read", { exact: true }),
        ).toBeVisible();
        await expect(main.getByText("› Sample Series 04")).toBeVisible();
      });

      for (const scale of [1, LARGEST_TEXT_SCALE]) {
        test(`keep every word on their card in longer words, at ${String(scale)} times the text`, async ({
          page,
        }) => {
          await page.addInitScript(() => {
            localStorage.setItem("omnileaf.language", "en-XA");
          });
          await visit(page, screen, "android");
          await growTextTo(page, scale);
          const card = page.locator("[data-slot=card]", {
            has: page.getByRole("progressbar"),
          });
          await expect(card.first()).toBeVisible();

          expect(await wordsOutside(card.first())).toEqual([]);
          expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
        });
      }

      test("stand on a card shaded as the phone's", async ({ page }) => {
        await visit(page, screen, "android");
        const card = page.getByRole("region", { name: "Continue" });
        const shade = await shadeOf(card);

        await page.setViewportSize(PHONE);
        await expect.poll(() => shadeOf(card)).toBe(shade);
      });

      for (const colorScheme of SCHEMES) {
        for (const scale of [1, LARGEST_TEXT_SCALE]) {
          test(`fit in the ${colorScheme} theme at ${String(scale)} times the text`, async ({
            page,
          }) => {
            await page.emulateMedia({ colorScheme });
            await visit(page, screen, "android");
            await growTextTo(page, scale);

            expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
            expect(await accessibilityViolations(page)).toEqual([]);
          });
        }
      }
    });
  });
}

test.describe("Details beside the books", { tag: "@native" }, () => {
  const screen = screenNamed("series");
  test.use({
    platform: "android",
    viewport: { width: 1280, height: 800 },
    backend: screen.backend("android"),
  });

  test("stands on the same card as Continue, its pencil level with its title", async ({
    page,
  }) => {
    await visit(page, screen, "android");
    const card = page.getByRole("region", { name: "Details", exact: true });
    const title = await boxOf(card.getByText("Details", { exact: true }));
    const pencil = await boxOf(
      card.getByRole("button", { name: "Edit details" }),
    );

    expect(await shadeOf(card)).toBe(
      await shadeOf(page.getByRole("region", { name: "Continue" })),
    );
    expect(pencil.y + pencil.height / 2).toBeCloseTo(
      title.y + title.height / 2,
      0,
    );
  });
});

test.describe("Details on an upright tablet", { tag: "@native" }, () => {
  const screen = screenNamed("series");
  test.use({
    platform: "android",
    viewport: { width: 800, height: 1280 },
    backend: screen.backend("android"),
  });

  test("opens from the phone's row, its icon in line with the page's text", async ({
    page,
  }) => {
    await visit(page, screen, "android");
    const row = page.getByRole("button", { name: "Details", exact: true });
    const icon = await boxOf(row.locator("[data-icon=info]"));
    const tags = await boxOf(page.getByRole("button", { name: /^Tags/ }));

    expect(icon.x).toBeCloseTo(tags.x, 0);
    await expect(row).toHaveCSS("border-top-width", "0px");
    await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
    expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});
