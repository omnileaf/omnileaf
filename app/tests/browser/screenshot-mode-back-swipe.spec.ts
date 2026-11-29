import type { Locator, Page } from "@playwright/test";

import type {
  BackSwipe,
  IconAction,
  Platform,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { expect, fakeAppInfo, test } from "./fixtures.ts";
import {
  describeFrames,
  framesOnceShown,
  framesUntilAtRest,
  libraryFrameNow,
  startRecordingFrames,
  watchLibraryFrames,
} from "./library-frames.ts";
import { sampleLibraryOn } from "./screens.ts";

const PHONE = { width: 412, height: 700 };
const REAL_NAME = /Sample Series/;
const STAND_IN = /(?<!Sample )Series \d{2,3}/;
const HALFWAY = 0.5;
const SCREEN_CORNER_PX = 32;

let swipes: FakeChannel<BackSwipe> | undefined;
let iconActions: FakeChannel<IconAction> | undefined;
let seriesGate: Promise<void> | undefined;
let openSeriesGate: () => void = () => undefined;
let seriesAskedWhileHeld = 0;
let seriesAnsweredWhileHeld = 0;

function holdSeriesAnswers(): void {
  seriesGate = new Promise((open) => {
    openSeriesGate = open;
  });
}

function backendOn(platform: Platform) {
  const sample = sampleLibraryOn(platform);
  return {
    ...sample,
    librarySeries: async (
      ...asked: Parameters<typeof sample.librarySeries>
    ) => {
      const gate = seriesGate;
      if (gate === undefined) {
        return sample.librarySeries(...asked);
      }
      seriesAskedWhileHeld += 1;
      await gate;
      seriesAnsweredWhileHeld += 1;
      return sample.librarySeries(...asked);
    },
    appInfo: () => fakeAppInfo(platform),
    watchBackSwipes: (channel: FakeChannel<BackSwipe>) => {
      swipes = channel;
      return null;
    },
    allowBackSwipe: () => null,
    watchIconActions: (channel: FakeChannel<IconAction>) => {
      iconActions = channel;
      return null;
    },
  };
}

function behindTheSwipe(page: Page): Locator {
  return page.locator("[data-previous-screen]");
}

async function openSeriesFromLibrary(page: Page): Promise<void> {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  const first = page.getByRole("main").locator("a[href^='/series/']").first();
  await expect(first).toBeVisible();
  await expect(page.getByRole("main")).toContainText(REAL_NAME);
  await first.click();
  await expect(page).toHaveURL(/\/series\//);
}

async function turnOnFromTheIcon(page: Page): Promise<void> {
  await expect.poll(() => iconActions).toBeDefined();
  await iconActions?.send("screenshotMode");
  await expect(page.getByText("Screenshot mode is on")).toBeAttached();
}

async function turnOffFromTheIcon(page: Page): Promise<void> {
  await iconActions?.send("screenshotMode");
  await expect(page.getByText("Screenshot mode is on")).toHaveCount(0);
}

async function expectNothingReal(behind: Locator): Promise<void> {
  await expect(behind).toBeAttached();
  await expect(behind.locator("img")).toHaveCount(0);
  await expect(behind).not.toContainText(REAL_NAME);
}

test.beforeEach(() => {
  swipes = undefined;
  iconActions = undefined;
  openSeriesGate();
  seriesGate = undefined;
  seriesAskedWhileHeld = 0;
  seriesAnsweredWhileHeld = 0;
});

test.describe("on an iPhone", () => {
  test.use({ backend: backendOn("ios") });

  async function swipeHalfway(): Promise<void> {
    await expect.poll(() => swipes).toBeDefined();
    await swipes?.send({ kind: "moved", progress: HALFWAY });
  }

  test("shows no real covers or names behind a back swipe once the icon turned screenshot mode on", async ({
    page,
  }) => {
    await openSeriesFromLibrary(page);
    await turnOnFromTheIcon(page);

    await swipeHalfway();

    await expectNothingReal(behindTheSwipe(page));
  });

  test("shows no stand-ins behind a back swipe once the icon turned screenshot mode off", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(REAL_NAME);
    await turnOnFromTheIcon(page);
    await expect(page.getByRole("main")).toContainText(STAND_IN);
    await page.getByRole("main").locator("a[href^='/series/']").first().click();
    await expect(page).toHaveURL(/\/series\//);
    await turnOffFromTheIcon(page);

    await swipeHalfway();

    await expect(behindTheSwipe(page)).toBeAttached();
    await expect(behindTheSwipe(page)).not.toContainText(STAND_IN);
  });
});

test.describe("on the Library left before screenshot mode's reload lands", () => {
  test.use({ backend: backendOn("ios") });

  test("draws no covers kept from the list that was reloading when it was left", async ({
    page,
  }) => {
    await watchLibraryFrames(page);
    await page.setViewportSize(PHONE);
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(REAL_NAME);
    holdSeriesAnswers();
    await turnOnFromTheIcon(page);
    await expect.poll(() => seriesAskedWhileHeld).toBeGreaterThan(0);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "History", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "History" }),
    ).toBeVisible();
    expect(seriesAnsweredWhileHeld).toBe(0);

    await startRecordingFrames(page);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Library", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Library" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__omnileafLibraryFrames?.some(
              (frame) => frame.isLibraryShown,
            ) ?? false,
        ),
      )
      .toBe(true);
    const whileHeld = await libraryFrameNow(page);
    openSeriesGate();
    const frames = framesOnceShown(await framesUntilAtRest(page));

    expect(whileHeld.covers, JSON.stringify(whileHeld)).toBe(0);
    expect(frames[0]?.covers, describeFrames(frames)).toBe(0);
  });
});

test.describe("on an Android phone", () => {
  test.use({ backend: backendOn("android") });

  async function followBackGesture(): Promise<void> {
    await expect.poll(() => swipes).toBeDefined();
    await swipes?.send({
      kind: "started",
      progress: 0,
      edge: "left",
      touchY: 0.5,
      corner: SCREEN_CORNER_PX,
    });
    await swipes?.send({
      kind: "moved",
      progress: HALFWAY,
      edge: "left",
      touchY: 0.5,
      corner: SCREEN_CORNER_PX,
    });
  }

  test("shows no real covers or names behind a back gesture once the icon turned screenshot mode on", async ({
    page,
  }) => {
    await openSeriesFromLibrary(page);
    await turnOnFromTheIcon(page);

    await followBackGesture();

    await expectNothingReal(behindTheSwipe(page));
  });

  test("takes real covers and names off the screen behind a held back gesture once the icon turns screenshot mode on", async ({
    page,
  }) => {
    await openSeriesFromLibrary(page);
    await followBackGesture();
    await expect(behindTheSwipe(page)).toContainText(REAL_NAME);

    await turnOnFromTheIcon(page);

    await expectNothingReal(behindTheSwipe(page));
  });

  test("takes stand-ins off the screen behind a held back gesture once the icon turns screenshot mode off", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/");
    await expect(page.getByRole("main")).toContainText(REAL_NAME);
    await turnOnFromTheIcon(page);
    await page.getByRole("main").locator("a[href^='/series/']").first().click();
    await expect(page).toHaveURL(/\/series\//);
    await followBackGesture();
    await expect(behindTheSwipe(page)).toContainText(STAND_IN);

    await turnOffFromTheIcon(page);

    await expect(behindTheSwipe(page)).toBeAttached();
    await expect(behindTheSwipe(page)).not.toContainText(STAND_IN);
  });
});
