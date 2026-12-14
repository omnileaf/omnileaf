import type { Page } from "@playwright/test";

import type { Platform, WallpaperColours } from "../../src/lib/ipc/bindings.ts";
import { BLUE_WALLPAPER } from "../sample-wallpaper.ts";
import { CommandFailure, commandsAsked } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  leaveAndComeBack,
  onPlatform,
  test,
  tokenColour,
} from "./fixtures.ts";
import { BOOK_ID, NOT_STARTED, readerBook, servePages } from "./reader-book.ts";

const ROOT = ":root";
const LIGHT_PRIMARY = "--android-wallpaper-light-primary";
const BLUE_PRIMARY = "#416189";
const OMNILEAF_FOOTER = "Covers and pages keep their own colours.";

let isWallpaperReadable = true;
let canKeepNativeShell = true;
let nativeShell: unknown;
let requestedNativeShell: unknown;
let readWallpaper: (() => Promise<WallpaperColours>) | undefined;
let nativePage: unknown;

test.use({
  backend: {
    ...onPlatform("android").backend,
    openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
    matchSystemBars: (...args: unknown[]) => {
      requestedNativeShell = args[3];
      if (!canKeepNativeShell) {
        throw new CommandFailure({
          code: "internal",
          message: "could not keep the starting appearance",
        });
      }
      nativeShell = args[3];
      nativePage = args[0];
      return null;
    },
    wallpaperColours: () => {
      if (readWallpaper !== undefined) {
        return readWallpaper();
      }
      if (!isWallpaperReadable) {
        throw new CommandFailure({
          code: "internal",
          message:
            "Android took too long to give the colours it takes from the wallpaper",
        });
      }
      return BLUE_WALLPAPER;
    },
  },
});

test.beforeEach(() => {
  isWallpaperReadable = true;
  canKeepNativeShell = true;
  nativeShell = null;
  requestedNativeShell = null;
  readWallpaper = undefined;
  nativePage = null;
});

async function openAppearance(page: Page): Promise<void> {
  await page.goto("/settings/appearance");
  await expect(
    page.getByRole("heading", { level: 1, name: "Appearance" }),
  ).toBeVisible();
}

function wallpaperPrimary(page: Page): Promise<string> {
  return page.evaluate(
    (name) =>
      getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    LIGHT_PRIMARY,
  );
}

test.describe("the Colours choice on Android", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's Colours choice");
  });

  test("offers Omnileaf, chosen and marked the default, and From your wallpaper", async ({
    page,
  }) => {
    await openAppearance(page);

    const colours = page.getByRole("radiogroup", { name: "Colours" });

    await expect(colours.getByRole("radio")).toHaveText([
      /Omnileaf/,
      /From your wallpaper/,
    ]);
    await expect(
      colours.getByRole("radio", { name: "Omnileaf" }),
    ).toBeChecked();
    await expect(colours.getByText("The default.")).toBeVisible();
    await expect(
      colours.getByRole("radio", { name: "From your wallpaper" }),
    ).toHaveText("From your wallpaper");
    await expect(page.getByText(OMNILEAF_FOOTER)).toBeVisible();
    await expect(page.locator(ROOT)).not.toHaveAttribute("data-colours");
  });

  test("takes the wallpaper's colours at once when they are chosen and keeps them after a reload", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openAppearance(page);

    await page.getByRole("radio", { name: "From your wallpaper" }).click();

    await expect(page.locator(ROOT)).toHaveAttribute(
      "data-colours",
      "wallpaper",
    );
    await expect.poll(() => wallpaperPrimary(page)).toBe(BLUE_PRIMARY);
    await expect
      .poll(() => tokenColour(page, "--native-color-button-primary"))
      .toBe("rgb(65, 97, 137)");
    await page.reload();
    await expect(
      page.getByRole("radio", { name: "From your wallpaper" }),
    ).toBeChecked();
    await expect(page.locator(ROOT)).toHaveAttribute(
      "data-colours",
      "wallpaper",
    );
  });

  test("goes back to Omnileaf's colours at once when Omnileaf is chosen again", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openAppearance(page);
    const omnileafPrimary = await tokenColour(
      page,
      "--native-color-button-primary",
    );
    await page.getByRole("radio", { name: "From your wallpaper" }).click();
    await expect.poll(() => wallpaperPrimary(page)).toBe(BLUE_PRIMARY);

    await page.getByRole("radio", { name: "Omnileaf" }).click();

    await expect(page.locator(ROOT)).not.toHaveAttribute("data-colours");
    expect(await wallpaperPrimary(page)).toBe("");
    await expect
      .poll(() => tokenColour(page, "--native-color-button-primary"))
      .toBe(omnileafPrimary);
  });

  test("updates Android's shell when the colours or theme change", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openAppearance(page);
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        theme: "light",
        usesWallpaper: false,
      });

    await page.getByRole("radio", { name: "From your wallpaper" }).click();
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        theme: "light",
        usesWallpaper: true,
        appliedWallpaper: { rgb: BLUE_WALLPAPER.light.surface },
      });

    await page.getByRole("radio", { name: "Dark" }).click();
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        theme: "dark",
        usesWallpaper: true,
        appliedWallpaper: { rgb: BLUE_WALLPAPER.dark.surface },
      });

    await page.getByRole("radio", { name: "Omnileaf" }).click();
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        theme: "dark",
        usesWallpaper: false,
      });
  });

  test("waits for wallpaper colours before the first page and falls back on a rejected read", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.colours", "wallpaper");
    });
    const response = Promise.withResolvers<WallpaperColours>();
    const requested = Promise.withResolvers<undefined>();
    readWallpaper = () => {
      requested.resolve(undefined);
      return response.promise;
    };
    await page.goto("/settings/appearance", { waitUntil: "domcontentloaded" });
    await requested.promise;

    try {
      await expect(
        page.getByRole("heading", { level: 1, name: "Appearance" }),
      ).toHaveCount(0);
    } finally {
      response.reject(new Error("wallpaper transport disconnected"));
    }

    await expect(
      page.getByRole("heading", { level: 1, name: "Appearance" }),
    ).toBeVisible();
    await expect(page.locator(ROOT)).not.toHaveAttribute("data-colours");
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        usesWallpaper: true,
        appliedWallpaper: { rgb: null },
      });
    readWallpaper = undefined;
    await leaveAndComeBack(page);
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        usesWallpaper: true,
        appliedWallpaper: { rgb: BLUE_WALLPAPER.light.surface },
      });
  });

  test("uses the reader's page appearance until the wallpaper shell returns", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await servePages(page);
    await openAppearance(page);
    await page.getByRole("radio", { name: "From your wallpaper" }).click();
    await expect(page.locator(ROOT)).toHaveAttribute(
      "data-colours",
      "wallpaper",
    );

    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await expect.poll(() => nativePage).toBe("dark");
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        theme: "light",
        isReader: true,
        appliedWallpaper: { rgb: BLUE_WALLPAPER.light.surface },
      });

    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/\/read\//u);
    await expect.poll(() => nativePage).toBe("light");
    await expect
      .poll(() => nativeShell)
      .toMatchObject({
        isReader: false,
        appliedWallpaper: { rgb: BLUE_WALLPAPER.light.surface },
      });
  });

  test("opens Library when a palette reply never arrives and ignores it if it arrives after recovery", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.colours", "wallpaper");
    });
    const old = Promise.withResolvers<WallpaperColours>();
    readWallpaper = () => old.promise;
    await page.goto("/", { waitUntil: "domcontentloaded" });
    try {
      await expect(
        page.getByRole("heading", { level: 1, name: "Library" }),
      ).toBeVisible();
      await expect(page.locator(ROOT)).not.toHaveAttribute("data-colours");
      await expect
        .poll(() => nativeShell)
        .toMatchObject({
          usesWallpaper: true,
          appliedWallpaper: { rgb: null },
        });

      readWallpaper = undefined;
      await leaveAndComeBack(page);
      await expect.poll(() => wallpaperPrimary(page)).toBe(BLUE_PRIMARY);
      await expect
        .poll(() => nativeShell)
        .toMatchObject({
          appliedWallpaper: { rgb: BLUE_WALLPAPER.light.surface },
        });
      old.resolve({
        ...BLUE_WALLPAPER,
        light: {
          ...BLUE_WALLPAPER.light,
          primary: 0x884433,
          surface: 0xffddcc,
        },
      });
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      expect(await wallpaperPrimary(page)).toBe(BLUE_PRIMARY);
      expect(nativeShell).toMatchObject({
        appliedWallpaper: { rgb: BLUE_WALLPAPER.light.surface },
      });
    } finally {
      old.resolve(BLUE_WALLPAPER);
    }
  });

  test("retries the wallpaper appearance when Android returns to the app", async ({
    page,
  }) => {
    await openAppearance(page);
    await expect
      .poll(() => nativeShell)
      .toMatchObject({ usesWallpaper: false });
    canKeepNativeShell = false;

    await page.getByRole("radio", { name: "From your wallpaper" }).click();
    await expect(page.locator(ROOT)).toHaveAttribute(
      "data-colours",
      "wallpaper",
    );
    await expect
      .poll(() => requestedNativeShell)
      .toMatchObject({ usesWallpaper: true });
    expect(nativeShell).toMatchObject({ usesWallpaper: false });

    canKeepNativeShell = true;
    await leaveAndComeBack(page);

    await expect.poll(() => nativeShell).toMatchObject({ usesWallpaper: true });
  });

  test("draws the wallpaper's swatch from the wallpaper while Omnileaf's colours are on", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openAppearance(page);

    const swatch = page.locator('[data-colours-swatch="wallpaper"]');

    await expect(swatch).toHaveCSS("width", "40px");
    await expect(swatch).toHaveCSS("background-image", /rgb\(65, 97, 137\)/);
  });

  test("rims each swatch in the outline on a phone, as Material draws a swatch", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openAppearance(page);
    const outline = await tokenColour(page, "--android-outline");

    for (const choice of ["omnileaf", "wallpaper"]) {
      await expect(page.locator(`[data-colours-swatch="${choice}"]`)).toHaveCSS(
        "border-top-color",
        outline,
      );
    }
  });

  test("keeps Omnileaf's own swatch in Omnileaf's colours once the wallpaper's are on", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openAppearance(page);
    await page.getByRole("radio", { name: "From your wallpaper" }).click();
    await expect(page.locator(ROOT)).toHaveAttribute(
      "data-colours",
      "wallpaper",
    );

    await expect(page.locator('[data-colours-swatch="omnileaf"]')).toHaveCSS(
      "background-image",
      /rgb\(50, 106, 77\)/,
    );
  });

  test("hides the choice when Android can't give its wallpaper colours", async ({
    page,
  }) => {
    isWallpaperReadable = false;

    await openAppearance(page);

    await expect(page.getByRole("radiogroup", { name: "Colours" })).toHaveCount(
      0,
    );
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openAppearance(page);
      await expect(
        page.getByRole("radiogroup", { name: "Colours" }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);

      await page.getByRole("radio", { name: "From your wallpaper" }).click();
      await expect(page.locator(ROOT)).toHaveAttribute(
        "data-colours",
        "wallpaper",
      );

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
  test("heads Light or dark and Colours with 44px accent headings, the choice flush", async ({
    page,
  }) => {
    await openAppearance(page);
    const theme = page.getByRole("heading", { name: "Light or dark" });
    const colours = page.getByRole("heading", { name: "Colours" });

    for (const heading of [theme, colours]) {
      expect((await boxOf(heading)).height).toBe(44);
      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS("font-weight", "500");
    }
    expect(
      (await boxOf(page.getByRole("radiogroup", { name: "Light or dark" }))).x,
    ).toBe(16);
    await expect(page.getByRole("region", { name: "Light or dark" })).toHaveCSS(
      "border-top-width",
      "0px",
    );
  });
});

const OTHER_PLATFORMS: readonly Platform[] = ["linux", "windows", "macos"];

for (const platform of OTHER_PLATFORMS) {
  test.describe(`the Colours choice on ${platform}`, () => {
    test.skip(
      ({ platform: fixed }) => fixed !== undefined,
      "this project fixes the platform",
    );
    test.use({
      backend: {
        ...onPlatform(platform).backend,
        wallpaperColours: () => BLUE_WALLPAPER,
      },
    });

    test("is not shown", async ({ page }) => {
      await openAppearance(page);

      await expect(
        page.getByRole("radiogroup", { name: "Colours" }),
      ).toHaveCount(0);
    });
  });
}
