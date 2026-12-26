import type { Locator, Page } from "@playwright/test";

import type { StorageUse } from "../../src/lib/ipc/bindings.ts";
import { notices, refused } from "./failed-actions.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  screenSizeOf,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { goToStep } from "./first-launch-steps.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const SMALLEST_PHONE = { width: 320, height: 640 };
const LINK_STEP = 2;
const NOTICE = "Couldn’t add the folder";
const OLDER_NOTICE = "Couldn’t read that folder";

const FAILS_TO_ADD: FakeBackend = {
  ...DEFAULT_BACKEND,
  addLibraryFolder: refused,
};

const GIGABYTE = 1_000_000_000;
const ALMOST_FULL: StorageUse = {
  omnileafBytes: 1.44 * GIGABYTE,
  cachedPagesBytes: 1.2 * GIGABYTE,
  coversBytes: 0.21 * GIGABYTE,
  freeBytes: 1.1 * GIGABYTE,
  totalBytes: 128 * GIGABYTE,
  isLow: true,
};

/** Fails a second time in other words, so that both notices stay on screen. */
let failuresToAdd = 0;
const FAILS_TO_ADD_TWICE: FakeBackend = {
  ...DEFAULT_BACKEND,
  addLibraryFolder: () => {
    failuresToAdd += 1;
    throw new CommandFailure({
      code: failuresToAdd === 1 ? "folderUnreadable" : "internal",
      message: "the folder could not be added",
    });
  },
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

test.describe("over an older notice", () => {
  test.use({ backend: FAILS_TO_ADD_TWICE });

  test.beforeEach(() => {
    failuresToAdd = 0;
  });

  for (const { at, viewport, scale } of SIZES) {
    test(
      `opens the tab tapped while a second notice is only starting to rise at ${at}`,
      { tag: "@native" },
      async ({ page, platform }) => {
        test.skip(screenSizeOf(page) !== "phone", "tabs along the bottom edge");
        test.skip(platform === "android", "Android shows these one at a time");
        if (viewport !== undefined) {
          await page.setViewportSize(viewport);
        }
        await setTextScale(page, scale);
        await page.goto("/settings/library");
        const add = page.getByRole("button", { name: "Add a folder" });
        await add.click();
        const older = notices(page).filter({ hasText: OLDER_NOTICE });
        await expect(older).toBeVisible();
        await settle(older);
        await holdNoticesWhereTheyStart(page);
        await add.dispatchEvent("click");
        await expect(notices(page).filter({ hasText: NOTICE })).toHaveAttribute(
          "data-mounted",
          "true",
        );
        await expect(older).toHaveAttribute("data-front", "false");

        await tapWhereItIs(
          page
            .getByRole("navigation", { name: "Main" })
            .getByRole("link", { name: "Library" }),
        );

        await expect(page).toHaveURL("/");
      },
    );
  }
});

test.describe("on an Android phone, where an Undo joins the notice on screen", () => {
  const shelf = new FakeShelf([{ state: "notStarted" }]);

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      ...shelf.backend(),
      checkStorage: () => ALMOST_FULL,
    },
  });

  for (const { at, viewport, scale } of SIZES) {
    test(
      `opens the tab tapped while the Undo is only starting to rise at ${at}`,
      { tag: "@native" },
      async ({ page, platform }) => {
        test.skip(platform !== "android", "Android's Undo beside a notice");
        if (viewport !== undefined) {
          await page.setViewportSize(viewport);
        }
        await setTextScale(page, scale);
        await page.goto(`/series/${SERIES_ID}`);
        const older = notices(page).filter({ hasText: "Almost out of space" });
        await expect(older).toBeVisible();
        await settle(older);
        await holdNoticesWhereTheyStart(page);
        await page
          .getByRole("button", { name: `Mark ${SERIES_TITLE} read` })
          .dispatchEvent("click");
        await expect(notices(page).filter({ hasText: "Undo" })).toHaveAttribute(
          "data-mounted",
          "true",
        );

        await tapWhereItIs(
          page
            .getByRole("navigation", { name: "Main" })
            .getByRole("link", { name: "History" }),
        );

        await expect(page).toHaveURL("/history");
      },
    );
  }
});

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
