import type { Page } from "@playwright/test";

import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  expect,
  fakeAppInfo,
  onPlatform,
  openFakeApp,
  test,
} from "./fixtures.ts";
import { folderRow, goToStep, openFolderGuide } from "./first-launch-steps.ts";
import { expectNoticeUp } from "./notice-shown.ts";

const FIRST = { name: "Comics", location: "Internal storage › Comics" };
const SECOND = { name: "Manga", location: "SD card › Manga" };
const SCAN_CHANGED = "folder-scan-changed";
const UNDO_WINDOW_MS = 10_000;
const PAUSED_AHEAD_MS = 10_000;

type WireScan = Awaited<ReturnType<FakeBackend["libraryFolderScans"]>>[number];

function importState(scan: number, folder: typeof FIRST): WireScan {
  return {
    scan,
    revision: scan,
    task: {
      kind: "importing",
      beingAdded: folder,
      folder: null,
      step:
        scan === 1
          ? { kind: "running", count: { stage: "finding", found: 4 } }
          : { kind: "queued" },
    },
  };
}

async function stopTheClock(page: Page): Promise<void> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + PAUSED_AHEAD_MS);
}

for (const entry of ["first launch", "Settings Library"] as const) {
  const firstLaunch = entry === "first launch";
  test.describe(`${entry} folder imports`, { tag: "@native" }, () => {
    test("can choose and operate a second folder while the first is counting", async ({
      context,
      platform,
    }) => {
      test.skip(platform !== "android", "Android imports");
      let picks = 0;
      let finishNextPick: () => void = () => undefined;
      const canFinishNextPick = new Promise<void>((resolve) => {
        finishNextPick = resolve;
      });
      const cancelled: number[] = [];
      const states = new Map<number, WireScan>();
      const page: Page = await openFakeApp(context, {
        ...onPlatform("android").backend,
        firstLaunchFinished: () => !firstLaunch,
        libraryFolders: () => ({ folders: [], next: null }),
        libraryFolderScans: () => [...states.values()],
        async cancelLibraryFolderImport(scan) {
          cancelled.push(scan);
          const before = states.get(scan);
          if (before?.task.kind === "importing") {
            const ended: WireScan = {
              ...before,
              revision: before.revision + 1,
              task: { ...before.task, step: { kind: "cancelled" } },
            };
            states.set(scan, ended);
            await emitFakeEvent(page, SCAN_CHANGED, before);
          }
          return null;
        },
        async addLibraryFolder() {
          picks += 1;
          const folder = picks === 1 ? FIRST : SECOND;
          if (picks === 2) {
            await canFinishNextPick;
          }
          const state = importState(picks, folder);
          states.set(picks, state);
          await emitFakeEvent(page, SCAN_CHANGED, state);
          return { scan: picks };
        },
      });
      await page.clock.install();
      if (firstLaunch) {
        await goToStep(page, 2);
      } else {
        await page.goto("/settings/library");
      }
      const add = page.getByRole("button", { name: "Add a folder" });
      await add.click();
      const pickerGuide = page
        .getByRole("alertdialog", { name: "Pick a folder" })
        .getByRole("button", { name: "Continue" });
      if (firstLaunch) {
        await pickerGuide.click();
      }
      const first = folderRow(page, FIRST.name);
      const second = folderRow(page, SECOND.name);
      await expect(first.getByText(/Counting/)).toBeVisible();
      await expect(add).toBeEnabled();
      await add.click();
      await expect(add).toBeDisabled();
      await expect(first.getByText(/Counting/)).toBeVisible();
      finishNextPick();

      await expect(second.getByText(/Waiting to count/)).toBeVisible();
      await expect(second.locator("[data-slot=spinner]")).toHaveCount(0);
      if (firstLaunch) {
        await openFolderGuide(page);
        await page.goBack();
      } else {
        await page.getByRole("link", { name: "Back to Settings" }).click();
        await expect(
          page.getByRole("heading", { level: 1, name: "Settings" }),
        ).toBeFocused();
        await page
          .getByRole("main")
          .getByRole("link", { name: /^Library/ })
          .click();
      }
      await expect(first.getByText(/Counting/)).toBeVisible();
      await expect(second.getByText(/Waiting to count/)).toBeVisible();
      const removeSecond = second.getByRole("button", { name: "Remove Manga" });
      const removeFirst = first.getByRole("button", { name: "Remove Comics" });
      await removeSecond.click();
      await expect(second).toHaveCount(0);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(removeSecond).toBeEnabled();
      expect(cancelled).toEqual([]);

      await removeFirst.click();
      await expectNoticeUp(page, `${FIRST.name} removed`);
      await page.clock.runFor(UNDO_WINDOW_MS);
      await expect.poll(() => cancelled).toEqual([1]);
      await emitFakeEvent(page, SCAN_CHANGED, importState(1, FIRST));
      await expect(first).toHaveCount(0);
      await expect(second.getByText(/Waiting to count/)).toBeVisible();
      const queued = states.get(2);
      if (queued?.task.kind !== "importing") {
        throw new Error("the second picked folder did not queue");
      }
      const nowCounting: WireScan = {
        ...queued,
        revision: queued.revision + 2,
        task: {
          ...queued.task,
          step: { kind: "running", count: { stage: "finding", found: 6 } },
        },
      };
      states.set(2, nowCounting);
      await emitFakeEvent(page, SCAN_CHANGED, nowCounting);
      await expect(second.getByText(/Counting… 6 so far/)).toBeVisible();
      await expect(removeSecond).toBeEnabled();

      await removeSecond.click();
      await expectNoticeUp(page, `${SECOND.name} removed`);
      await page.clock.runFor(UNDO_WINDOW_MS);
      await expect.poll(() => cancelled).toEqual([1, 2]);
      await expect(second).toHaveCount(0);
    });
  });
}

test.describe("the sample's folders being imported", { tag: "@native" }, () => {
  test("starts the folder waiting its turn once the Undo for the counting one closes", async ({
    context,
    platform,
  }) => {
    test.skip(platform !== "android", "Android imports");
    const told: { page?: Page } = {};
    const page = await openFakeApp(context, {
      ...sampleBackend(
        scenarioFrom(
          new URLSearchParams({ platform: "android", folders: "importing" }),
        ),
        {
          emit: (event, payload) => {
            if (told.page !== undefined) {
              void emitFakeEvent(told.page, event, payload).catch(
                () => undefined,
              );
            }
          },
        },
      ),
      appInfo: () => fakeAppInfo("android"),
    });
    told.page = page;
    await page.clock.install();
    await page.goto("/settings/library");
    const counting = folderRow(page, "Sample Weekly");
    const waiting = folderRow(page, "Sample Monthly");
    await expect(waiting.getByText(/Waiting to count/)).toBeVisible();
    await stopTheClock(page);

    await counting
      .getByRole("button", { name: "Remove Sample Weekly" })
      .click();
    await expect(counting).toHaveCount(0);
    await page.clock.runFor(UNDO_WINDOW_MS - 1_000);
    await expect(waiting.getByText(/Waiting to count/)).toBeVisible();
    await page.clock.runFor(1_000);

    await expect(waiting.getByText(/Counting/)).toBeVisible();
  });
});
