import type { Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  IPAD_USER_AGENT,
  IPHONE_USER_AGENT,
  MISSING_COMICS,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const IPAD = { width: 1180, height: 820 };
const IPAD_UPRIGHT = { width: 820, height: 1180 };
const NARROW_WINDOW = { width: 500, height: 820 };
const IPHONE = { width: 390, height: 844 };
const IPHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const WIDE_WINDOW = { width: 1280, height: 800 };
const OTHER = { phone: /\btablet\b/iu, tablet: /\bphone\b/iu };

const APPLE_DEVICES = [
  { name: "an iPhone", kind: "phone", viewport: IPHONE },
  {
    name: "an iPhone on its side",
    kind: "phone",
    viewport: IPHONE_ON_ITS_SIDE,
  },
  { name: "an iPad", kind: "tablet", viewport: IPAD },
  { name: "an iPad held upright", kind: "tablet", viewport: IPAD_UPRIGHT },
  {
    name: "an iPad in a narrow window",
    kind: "tablet",
    viewport: NARROW_WINDOW,
  },
] as const;

for (const { name, kind, viewport } of APPLE_DEVICES) {
  test.describe(`the device named on ${name}`, { tag: "@native" }, () => {
    test.skip(({ platform }) => platform !== "ios", "Apple's devices");
    test.use({
      viewport,
      userAgent: kind === "phone" ? IPHONE_USER_AGENT : IPAD_USER_AGENT,
      backend: sampleLibraryOn("ios"),
    });

    test("is the one in the reader's hand", async ({ page }) => {
      await page.goto("/settings/storage");
      await expect(
        page.getByRole("heading", { name: `On this ${kind}` }),
      ).toBeVisible();

      await page.goto("/settings/privacy");
      await expect(page.getByText(/^Nothing leaves this/u)).toContainText(
        `this ${kind}`,
      );

      await page.goto("/settings/about/reports");
      await expect(page.getByText(/^Each report has/u)).toContainText(
        `kept on this ${kind}`,
      );
    });

    test("is the one whose settings can reduce motion", async ({ page }) => {
      await page.goto("/settings/advanced/animations");

      await expect(page.getByText(/^Reduce motion in your/u)).toContainText(
        `your ${kind}’s settings`,
      );
    });

    test.describe("when Omnileaf is first opened", () => {
      test.use({ backend: sampleLibraryOn("ios", { launch: "first" }) });

      test("is the one in the reader's hand", async ({ page }) => {
        await page.goto("/first-launch");
        const words = page.getByRole("main");

        await expect(words).toContainText(
          kind === "phone"
            ? "Your library stays on your phone."
            : "Your library stays on this device.",
        );
        await expect(words).not.toContainText(OTHER[kind]);
      });
    });
  });
}

test.describe("the Settings list on an iPad", { tag: "@native" }, () => {
  test.skip(({ platform }) => platform !== "ios", "an iPad");
  test.use({ viewport: IPAD, userAgent: IPAD_USER_AGENT });

  test.describe("while a folder is missing", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        ...onPlatform("ios").backend,
        missingLibraryFolders: () => [MISSING_COMICS],
      },
    });

    test("holds Needs attention above its sections, which opens the problems", async ({
      page,
    }) => {
      await page.goto("/settings/general");
      const card = page.getByRole("button", { name: /^Needs attention/u });
      const sections = page.getByRole("navigation", {
        name: "Settings sections",
      });
      await expect(card).toHaveCount(1);
      await expect(card).toHaveAccessibleName("Needs attention 1 thing to fix");

      const shown = await card.boundingBox();
      const row = await sections.getByRole("link").first().boundingBox();
      expect((shown?.y ?? Infinity) + (shown?.height ?? 0)).toBeLessThanOrEqual(
        row?.y ?? 0,
      );
      expect(shown?.x).toBeCloseTo(row?.x ?? 0, 0);
      expect(shown?.width).toBeCloseTo(row?.width ?? 0, 0);

      await card.click();
      await expect(
        page.getByRole("dialog", { name: "Needs attention" }),
      ).toBeVisible();
    });
  });

  test.describe("while nothing is wrong", () => {
    test.use({ backend: onPlatform("ios").backend });

    test("holds only its sections", async ({ page }) => {
      await page.goto("/settings/general");
      await expect(
        page.getByRole("navigation", { name: "Settings sections" }),
      ).toBeVisible();

      await expect(
        page.getByRole("button", { name: /^Needs attention/u }),
      ).toHaveCount(0);
    });
  });
});

for (const platform of ["linux", "macos", "windows"] as const) {
  test.describe(`the device named on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.skip(({ hasTouch }) => hasTouch, "a computer's window");
    test.use({ backend: sampleLibraryOn(platform) });

    async function openViewOptions(page: Page): Promise<void> {
      await page.goto("/");
      await page.getByRole("button", { name: "View options" }).click();
      const options = page.getByRole("dialog", { name: "View options" });
      await expect(options).toBeVisible();
      await settle(options);
      await options.getByRole("radio", { name: "Choose" }).click();
    }

    test("is the computer in a narrow window's View options", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_WINDOW);
      await openViewOptions(page);
      const options = page.getByRole("dialog", { name: "View options" });

      await expect(options.getByText("Kept on this computer.")).toBeVisible();
      await expect(
        options.getByText(/^\d+ to \d+$/u).filter({ visible: true }),
      ).toHaveCount(1);
      await expect(options).not.toContainText(/\b(phone|tablet)\b/iu);
    });

    for (const [name, size] of [
      ["wide", WIDE_WINDOW],
      ["narrow", NARROW_WINDOW],
    ] as const) {
      test(`is the computer in a ${name} window's Settings`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await page.goto("/settings/storage");
        await expect(
          page.getByRole("heading", { name: "On this computer" }),
        ).toBeVisible();
        await page.goto("/settings/advanced/animations");
        await expect(page.getByText(/^Reduce motion in your/u)).toContainText(
          "your computer’s settings",
        );
      });
    }
  });
}
