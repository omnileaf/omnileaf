import type { Locator, Page } from "@playwright/test";

import { notices, refused } from "./failed-actions.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  screenSizeOf,
  setTextScale,
  test,
} from "./fixtures.ts";
import { goToStep } from "./first-launch-steps.ts";

const SMALLEST_PHONE = { width: 320, height: 640 };
const LINK_STEP = 2;
const NOTICE = "Couldn’t add the folder";

const FAILS_TO_ADD: FakeBackend = {
  ...DEFAULT_BACKEND,
  addLibraryFolder: refused,
};

test.use({ backend: FAILS_TO_ADD });

/** Keeps every notice where its rise starts for as long as a test runs. */
async function holdNoticesWhereTheyStart(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `[data-sonner-toast][data-sonner-toast] {
      transition-duration: 600s !important;
      transition-timing-function: step-end !important;
      animation-duration: 600s !important;
    }`,
  });
}

async function failToAddAFolder(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Add a folder" }).click();
  await expect(notices(page).filter({ hasText: NOTICE })).toHaveAttribute(
    "data-mounted",
    "true",
  );
}

/** Taps the middle of a control as a finger does, without waiting for what lies over it to go. */
async function tapWhereItIs(control: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(control);
  await control.page().mouse.click(x + width / 2, y + height / 2);
}

const SIZES = [
  { at: "this screen's own size", viewport: undefined, scale: 1 },
  {
    at: "320x640 with 200% text",
    viewport: SMALLEST_PHONE,
    scale: LARGEST_TEXT_SCALE,
  },
];

for (const { at, viewport, scale } of SIZES) {
  test(
    `opens the tab tapped while a notice is only starting to rise at ${at}`,
    { tag: "@native" },
    async ({ page }) => {
      test.skip(screenSizeOf(page) !== "phone", "tabs along the bottom edge");
      if (viewport !== undefined) {
        await page.setViewportSize(viewport);
      }
      await setTextScale(page, scale);
      await page.goto("/settings/library");
      await holdNoticesWhereTheyStart(page);
      await failToAddAFolder(page);

      await tapWhereItIs(
        page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Library" }),
      );

      await expect(page).toHaveURL("/");
      await expect(
        page.getByRole("heading", { level: 1, name: "Library" }),
      ).toBeVisible();
    },
  );

  test(
    `goes back by the button tapped while a notice is only starting to slide in at ${at}`,
    { tag: "@native" },
    async ({ page }) => {
      test.skip(screenSizeOf(page) !== "phone", "Back stands in the top bar");
      if (viewport !== undefined) {
        await page.setViewportSize(viewport);
      }
      await setTextScale(page, scale);
      await page.goto("/settings/library");
      await holdNoticesWhereTheyStart(page);
      await failToAddAFolder(page);

      const back = page.getByRole("link", { name: "Back to Settings" });
      await back.scrollIntoViewIfNeeded();
      await tapWhereItIs(back);

      await expect(page).toHaveURL("/settings");
      await expect(
        page.getByRole("heading", { level: 1, name: "Settings" }),
      ).toBeVisible();
    },
  );
}

test.describe("on the first launch", () => {
  test.use({ backend: { ...FAILS_TO_ADD, firstLaunchFinished: () => false } });

  test(
    "leaves a step by the button tapped while a notice is only starting to rise",
    { tag: "@native" },
    async ({ page, platform }) => {
      test.skip(platform === "android", "an Android step has no such notice");
      await goToStep(page, LINK_STEP);
      await holdNoticesWhereTheyStart(page);
      await failToAddAFolder(page);

      await tapWhereItIs(
        page
          .getByRole("main")
          .getByRole("button", { name: /^(Skip|Continue)/ }),
      );

      await expect(
        page.getByRole("heading", { level: 1, name: "A few choices" }),
      ).toBeVisible();
    },
  );
});
