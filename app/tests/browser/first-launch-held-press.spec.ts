import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  adding,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  onPlatform,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/home/reader/Omnileaf",
  isAvailable: true,
};
const MANGA: WireFolder = {
  id: "3",
  kind: "linked",
  name: "Manga",
  location: "/media/usb/Manga",
  isAvailable: true,
};
const STEPS = {
  home: "Where Omnileaf saves your data",
  link: "Already have comics or books?",
  choices: "A few choices",
} as const;
const DESKTOPS = ["linux", "macos", "windows"] as const satisfies Platform[];

const folderReads: HeldReads = { isHolding: false, waiting: [] };
const scan: HeldReads = { isHolding: false, waiting: [] };
const device = { folders: [HOME] };

function backendOn(platform: Platform): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: onPlatform(platform).backend.appInfo,
    firstLaunchFinished: () => false,
    libraryFolders: async () => {
      await answerOnceReleased(folderReads);
      return { folders: device.folders, next: null };
    },
    addLibraryFolder: adding(async (report) => {
      await answerOnceReleased(scan);
      await report({
        stage: "adding",
        name: MANGA.name,
        location: MANGA.location,
      });
      await report({ stage: "finding", found: 38 });
      return new Promise(() => {});
    }),
  };
}

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function button(page: Page, name: RegExp | string): Locator {
  return page.getByRole("main").getByRole("button", { name });
}

async function openStep(page: Page, step: "home" | "link"): Promise<void> {
  await page.goto("/first-launch");
  await button(page, "Get started").click();
  await expect(heading(page, STEPS.home)).toBeVisible();
  if (step === "link") {
    await button(page, "Continue").click();
    await expect(heading(page, STEPS.link)).toBeVisible();
  }
}

async function press(page: Page, pressed: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(pressed);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
}

async function answerAndDraw(page: Page, held: HeldReads): Promise<void> {
  releaseEvery(held);
  await framesPassed(page);
  await framesPassed(page);
}

async function placeOf(button: Locator): Promise<{ x: number; y: number }> {
  const { x, y } = await boxOf(button);
  return { x: Math.round(x), y: Math.round(y) };
}

for (const platform of DESKTOPS) {
  test.describe(`setup's buttons on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({ backend: backendOn(platform) });

    test.beforeEach(() => {
      device.folders = [HOME, MANGA];
      releaseEvery(folderReads);
      releaseEvery(scan);
    });

    test("keep Continue under a press while the home folder arrives", async ({
      page,
    }) => {
      folderReads.isHolding = true;
      await openStep(page, "home");
      const onward = button(page, "Continue");
      const before = await placeOf(onward);
      await press(page, onward);

      await answerAndDraw(page, folderReads);
      const during = await placeOf(onward);
      await page.mouse.up();

      expect(during).toEqual(before);
      await expect(heading(page, STEPS.link)).toBeVisible();
    });

    test("keep Skip under a press while a linked folder arrives", async ({
      page,
    }) => {
      folderReads.isHolding = true;
      await openStep(page, "link");
      const skip = button(page, /^Skip/);
      const before = await placeOf(skip);
      await press(page, skip);

      await answerAndDraw(page, folderReads);
      const during = await placeOf(skip);
      await page.mouse.up();

      expect(during).toEqual(before);
      await expect(heading(page, STEPS.choices)).toBeVisible();
    });

    test("keep Skip under a press while a scan arrives", async ({ page }) => {
      device.folders = [HOME];
      scan.isHolding = true;
      await openStep(page, "link");
      await button(page, "Add a folder").click();
      await expect(button(page, "Continue")).toBeVisible();
      const skip = button(page, /^Skip/);
      const before = await placeOf(skip);
      await press(page, skip);

      await answerAndDraw(page, scan);
      const during = await placeOf(skip);
      await page.mouse.up();

      expect(during).toEqual(before);
      await expect(heading(page, STEPS.choices)).toBeVisible();
    });

    test("make room for the folders once a press ends beside the button", async ({
      page,
    }) => {
      folderReads.isHolding = true;
      await openStep(page, "link");
      await press(page, button(page, /^Skip/));
      await answerAndDraw(page, folderReads);
      await expect(page.getByText(MANGA.location)).toBeHidden();

      await page.mouse.move(1, 1);
      await page.mouse.up();

      await expect(page.getByText(MANGA.location)).toBeVisible();
      await expect(button(page, "Continue")).toBeVisible();
      await expect(heading(page, STEPS.link)).toBeVisible();
    });

    test("take Space held on Skip while a linked folder arrives", async ({
      page,
    }) => {
      folderReads.isHolding = true;
      await openStep(page, "link");
      await button(page, /^Skip/).focus();
      await page.keyboard.down("Space");

      await answerAndDraw(page, folderReads);
      await expect(button(page, "Continue")).toBeVisible();
      await expect(heading(page, STEPS.link)).toBeVisible();
      await page.keyboard.up("Space");

      await expect(heading(page, STEPS.choices)).toBeVisible();
    });
  });
}
