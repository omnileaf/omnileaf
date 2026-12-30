import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { goToStep } from "./first-launch-steps.ts";
import { APP_STORAGE_HOME } from "./home-picker.ts";

const LANDSCAPE = { width: 1280, height: 800 };
const NARROWEST_WITH_PICTURE = { width: 840, height: 1180 };
const PORTRAIT = { width: 820, height: 1180 };
const LANDSCAPE_PHONE = { width: 915, height: 412 };
const WIDEST_PHONE_COLUMN = 392;
const PICTURE_SHARE = 0.34;
const COLUMN_WIDTH = 512;
const BUTTON_TO_SCREEN_END = 24;
const LEDE_WIDTH = 440;
const BUTTON_GAP = 8;
const COMICS = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "Internal storage › Comics",
  isAvailable: true,
} as const;
const STEPS = [0, 1, 2, 3, 4] as const;

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  appInfo: () => fakeAppInfo("android"),
  firstLaunchFinished: () => false,
  libraryFolders: () => ({ folders: [APP_STORAGE_HOME, COMICS], next: null }),
};

test.use({ backend: BACKEND });

test.beforeEach(({ platform }) => {
  test.skip(platform !== "android", "Android's setup steps");
});

function picture(page: Page): Locator {
  return page.locator("img[src*='hills-and-lantern']");
}

function mainAction(page: Page): Locator {
  return page.getByRole("main").locator("footer").getByRole("button").first();
}

async function centreOf(locator: Locator): Promise<number> {
  const { x, width } = await boxOf(locator);
  return x + width / 2;
}

test.describe("first launch on an Android tablet", { tag: "@native" }, () => {
  for (const step of STEPS) {
    test(`fills a landscape tablet with the picture and step ${String(step)}, its button in a centred column`, async ({
      page,
    }) => {
      await page.setViewportSize(LANDSCAPE);
      await goToStep(page, step);
      const art = await boxOf(picture(page));
      const main = page.getByRole("main");
      const pane = await boxOf(main);
      const action = await boxOf(mainAction(page));

      expect([art.x, art.y, art.height]).toEqual([0, 0, LANDSCAPE.height]);
      expect(art.width).toBeCloseTo(LANDSCAPE.width * PICTURE_SHARE, 0);
      expect(pane.x).toBeCloseTo(art.width, 0);
      expect(pane.x + pane.width).toBe(LANDSCAPE.width);
      expect(action.width).toBe(COLUMN_WIDTH);
      expect(await centreOf(mainAction(page))).toBeCloseTo(
        await centreOf(main),
        0,
      );
    });
  }

  test("ends a step's last button 24px over the bottom of the screen", async ({
    page,
  }) => {
    await page.setViewportSize(LANDSCAPE);
    await goToStep(page, 1);
    const action = await boxOf(mainAction(page));

    expect(action.y + action.height).toBe(
      LANDSCAPE.height - BUTTON_TO_SCREEN_END,
    );
  });

  test("puts Back and the step count at the top of the step, as on a phone", async ({
    page,
  }) => {
    await page.setViewportSize(LANDSCAPE);
    await goToStep(page, 1);
    const main = page.getByRole("main");
    const back = await boxOf(main.getByRole("button", { name: "Back" }));
    const progress = await boxOf(main.getByRole("progressbar"));

    await expect(main.getByRole("button", { name: "Back" })).toHaveCount(1);
    expect(Math.round(back.y + back.height / 2)).toBe(
      Math.round(progress.y + progress.height / 2),
    );
    expect(back.x).toBeLessThan(progress.x);
  });

  test("keeps the step's words to a readable width", async ({ page }) => {
    await page.setViewportSize(LANDSCAPE);
    await goToStep(page, 2);
    const lede = await boxOf(page.getByRole("main").locator("h1 + p"));

    expect(lede.width).toBeLessThanOrEqual(LEDE_WIDTH);
  });

  for (const [where, screen] of [
    ["a landscape tablet", LANDSCAPE],
    ["a portrait tablet", PORTRAIT],
    ["a landscape phone", LANDSCAPE_PHONE],
  ] as const) {
    test(`says that folders can be added later on ${where}, as an upright phone does`, async ({
      page,
    }) => {
      await page.setViewportSize(screen);
      await goToStep(page, 2);

      await expect(
        page.getByRole("main").locator("footer").getByRole("button"),
      ).toHaveText(["Continue", "Skip, I’ll add them later"]);
    });
  }

  test("lines the reading speed switch up with the choices over it", async ({
    page,
  }) => {
    await page.setViewportSize(LANDSCAPE);
    await goToStep(page, 3);
    const covers = await boxOf(
      page.getByRole("heading", { name: "18+ covers" }),
    );
    const speed = await boxOf(
      page.getByText("Learn my reading speed", { exact: true }),
    );

    expect(speed.x).toBe(covers.x);
  });

  test("stacks a step's buttons 8px apart", async ({ page }) => {
    await page.setViewportSize(LANDSCAPE);
    await goToStep(page, 2);
    const buttons = page
      .getByRole("main")
      .locator("footer")
      .getByRole("button");
    const boxes = await Promise.all((await buttons.all()).map(boxOf));

    expect(boxes.length).toBeGreaterThan(1);
    for (const [index, box] of boxes.slice(1).entries()) {
      const above = boxes[index];
      expect(box.y - ((above?.y ?? 0) + (above?.height ?? 0))).toBe(BUTTON_GAP);
    }
  });

  test("shows the picture from 840px on, where the step is still wider than on any phone", async ({
    page,
  }) => {
    await page.setViewportSize(NARROWEST_WITH_PICTURE);
    await goToStep(page, 1);

    await expect(picture(page)).toBeVisible();
    expect((await boxOf(mainAction(page))).width).toBeGreaterThan(
      WIDEST_PHONE_COLUMN,
    );
  });

  for (const [where, screen] of [
    ["a portrait tablet", PORTRAIT],
    ["a landscape phone", LANDSCAPE_PHONE],
  ] as const) {
    test(`leaves the picture out on ${where} and centres the step`, async ({
      page,
    }) => {
      await page.setViewportSize(screen);
      await goToStep(page, 1);

      await expect(picture(page)).toBeHidden();
      expect((await boxOf(mainAction(page))).width).toBe(COLUMN_WIDTH);
      expect(await centreOf(mainAction(page))).toBe(screen.width / 2);
    });
  }

  test("fits every step beside the picture at the largest text", async ({
    page,
  }) => {
    await page.setViewportSize(NARROWEST_WITH_PICTURE);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    for (const step of STEPS) {
      await goToStep(page, step);
      expect(await sidewaysOverflow(page)).toEqual([]);
    }
  });

  test.describe("while a choice can't be kept", () => {
    test.use({
      backend: {
        ...BACKEND,
        setLibraryAdultContent: () => {
          throw new CommandFailure({
            code: "internal",
            message: "the library couldn't keep the choice",
          });
        },
      },
    });

    test("says so over the step, clear of the picture beside it", async ({
      page,
    }) => {
      await page.setViewportSize(NARROWEST_WITH_PICTURE);
      await goToStep(page, 3);
      await mainAction(page).tap();
      const notice = page.locator("[data-sonner-toast] > div");

      await expect(notice).toContainText("Couldn’t keep that choice.");
      await settle(notice.locator(".."));
      const pane = await boxOf(page.getByRole("main"));
      const { x, width } = await boxOf(notice);
      expect(x).toBeGreaterThan(pane.x);
      expect(x + width).toBeLessThan(pane.x + pane.width);
    });
  });
});
