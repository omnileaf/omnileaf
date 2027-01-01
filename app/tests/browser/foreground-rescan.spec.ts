import type { BrowserContext, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  expect,
  framesPassed,
  leaveAndComeBack,
  MISSING_COMICS,
  onPlatform,
  openFakeApp,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { TROUBLED_FOLDERS } from "../../src/lib/sample-library/sample-states.ts";
import { sampleLibraryOn } from "./screens.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { stopTheClock } from "./stopped-clock.ts";

const SWITCH_NAME = "Check folders for new books";

const RESCANS_ON_RETURN = {
  android: true,
  ios: true,
  linux: false,
  macos: false,
  windows: false,
} satisfies Record<Platform, boolean>;

const calls = { rescans: 0, schedules: [] as boolean[] };
let finishRescans: () => void = () => undefined;
let rescansFinished = Promise.resolve();

function counting(platform: Platform): FakeBackend {
  return {
    ...onPlatform(platform).backend,
    rescanLibraryFolders: async () => {
      calls.rescans += 1;
      await rescansFinished;
      return [];
    },
    setScheduledRescans: (isOn) => {
      calls.schedules.push(isOn);
    },
  };
}

async function settleCommands(page: Page): Promise<void> {
  const told = calls.schedules.length;
  await page.getByRole("switch", { name: SWITCH_NAME }).click();
  await expect.poll(() => calls.schedules.length).toBeGreaterThan(told);
}

async function openAfterTheLaunchRescan(
  page: Page,
  section: "Advanced" | "Library" = "Advanced",
): Promise<void> {
  await page.goto(`/settings/${section.toLowerCase()}`);
  await expect(
    page.getByRole("heading", { level: 1, name: section }),
  ).toBeVisible();
  await expect.poll(() => calls.rescans).toBe(1);
}

test.beforeEach(() => {
  calls.rescans = 0;
  calls.schedules = [];
  rescansFinished = Promise.resolve();
});

for (const platform of ["ios", "android", "linux"] as const) {
  test.describe(`on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({ backend: counting(platform) });

    test(`${RESCANS_ON_RETURN[platform] ? "rescans every folder again" : "leaves the folders alone"} when the app comes back to the screen`, async ({
      page,
    }) => {
      await openAfterTheLaunchRescan(
        page,
        platform === "linux" ? "Library" : "Advanced",
      );

      await leaveAndComeBack(page);

      if (RESCANS_ON_RETURN[platform]) {
        await expect.poll(() => calls.rescans).toBe(2);
      } else {
        const told = calls.schedules.length;
        await page
          .getByRole("combobox", { name: "Rescan folders" })
          .selectOption("off");
        await expect.poll(() => calls.schedules.length).toBeGreaterThan(told);
        expect(calls.rescans).toBe(1);
      }
    });
  });
}

test.describe("on a phone coming back while a rescan runs", () => {
  test.use({ backend: counting("ios") });

  test.beforeEach(() => {
    rescansFinished = new Promise((finish) => {
      finishRescans = finish;
    });
  });

  test("waits for the launch rescan, then rescans once more for all returns made while it ran", async ({
    page,
  }) => {
    await openAfterTheLaunchRescan(page);

    await leaveAndComeBack(page);
    await leaveAndComeBack(page);
    await settleCommands(page);
    const whileLaunchRan = calls.rescans;
    finishRescans();
    await expect.poll(() => calls.rescans).toBe(2);
    await settleCommands(page);

    expect([whileLaunchRan, calls.rescans]).toEqual([1, 2]);
  });
});

const COUNTED_FOLDER_RESCANS: string[] = [];
const SHOWN_FOLDER = TROUBLED_FOLDERS.empty.id;
const ON_THE_SAME_CARD = {
  ...MISSING_COMICS,
  folder: {
    ...MISSING_COMICS.folder,
    id: "5a4d1e00-0000-4000-8002-000000000003",
    name: "Sample Shelf",
    location: "/media/Sample Shelf",
  },
};
const OWN_RETURN_LIMIT_MS = 120_000;

function countingFolders(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    rescanLibraryFolders: counting("android").rescanLibraryFolders,
    rescanLibraryFolder: (id) => {
      COUNTED_FOLDER_RESCANS.push(id);
      return { scan: 1, failure: null };
    },
  };
}

async function openCounting(
  context: BrowserContext,
  backend: (page: () => Page) => FakeBackend,
  path: string,
): Promise<Page> {
  const opened: { page?: Page } = {};
  const page = await openFakeApp(
    context,
    countingFolders(
      backend(() => {
        if (opened.page === undefined) {
          throw new Error("the page is not open yet");
        }
        return opened.page;
      }),
    ),
  );
  opened.page = page;
  await page.clock.install();
  await page.goto(path);
  await expect.poll(() => calls.rescans).toBe(1);
  return page;
}

function showingFolders(platform: Platform): FakeBackend {
  return {
    ...sampleLibraryOn(platform, { folders: "trouble" }),
    showLibraryFolderInFileManager: () => null,
  };
}

async function showTheFolder(page: Page): Promise<void> {
  const show = page.getByRole("button", { name: /^Show the folder, / });
  await show.waitFor();
  await stopTheClock(page);
  await show.click();
}

async function leave(page: Page, state: "hidden" | "visible"): Promise<void> {
  await page.evaluate((visibility) => {
    Object.defineProperty(document, "visibilityState", {
      value: visibility,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

test.describe("on Android coming back from a screen the app opened", () => {
  testOnlyInItsWebview("android");

  test.beforeEach(() => {
    COUNTED_FOLDER_RESCANS.length = 0;
  });

  test("rescans nothing after its folder picker, and every folder after a real return", async ({
    context,
  }) => {
    let picked = false;
    const page = await openCounting(
      context,
      (opened) => ({
        ...onPlatform("android").backend,
        addLibraryFolder: async () => {
          await leaveAndComeBack(opened());
          picked = true;
          return null;
        },
      }),
      "/settings/library",
    );

    await page.getByRole("button", { name: "Add a folder" }).click();
    await expect.poll(() => picked).toBe(true);
    await leaveAndComeBack(page);

    await expect.poll(() => calls.rescans).toBe(2);
    expect(COUNTED_FOLDER_RESCANS).toEqual([]);
  });

  test("rescans only the folder it showed after the file manager it opened, so books put back there show", async ({
    context,
  }) => {
    const page = await openCounting(
      context,
      () => showingFolders("android"),
      "/settings/library",
    );

    await showTheFolder(page);
    await leave(page, "hidden");
    await page.clock.runFor(OWN_RETURN_LIMIT_MS - 1_000);
    await leave(page, "visible");

    await expect.poll(() => COUNTED_FOLDER_RESCANS).toEqual([SHOWN_FOLDER]);
    await leaveAndComeBack(page);
    await expect.poll(() => calls.rescans).toBe(2);
    expect(COUNTED_FOLDER_RESCANS).toEqual([SHOWN_FOLDER]);
  });

  for (const { from, open } of [
    {
      from: "the library",
      open: (page: Page) =>
        page.getByRole("button", { name: "Find the folder" }).click(),
    },
    {
      from: "Needs attention",
      open: async (page: Page) => {
        await page.getByRole("button", { name: /need.*attention/i }).click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Find it" })
          .click();
      },
    },
  ]) {
    test(`rescans the folder looked for from ${from} after a folder picker left with nothing chosen, so a card put back in shows`, async ({
      context,
    }) => {
      const page = await openCounting(
        context,
        (opened) => ({
          ...onPlatform("android").backend,
          missingLibraryFolders: () => [MISSING_COMICS],
          relocateLibraryFolder: async () => {
            await leaveAndComeBack(opened());
            return null;
          },
        }),
        "/",
      );

      await open(page);

      await expect
        .poll(() => COUNTED_FOLDER_RESCANS)
        .toEqual([MISSING_COMICS.folder.id]);
      expect(calls.rescans).toBe(1);
    });
  }

  for (const { ends, relocated, rescanned } of [
    {
      ends: "a folder was chosen, which reads it",
      relocated: () => ({
        id: MISSING_COMICS.folder.id,
        name: MISSING_COMICS.folder.name,
        outcome: { kind: "foundEmpty" as const },
      }),
      rescanned: [],
    },
    {
      ends: "the folder chosen could not be linked",
      relocated: () => {
        throw new CommandFailure({
          code: "folderUnreadable",
          message: "no access",
        });
      },
      rescanned: [MISSING_COMICS.folder.id],
    },
  ]) {
    test(`reads the folder looked for once when ${ends}`, async ({
      context,
    }) => {
      const asked = { isAnswered: false };
      const page = await openCounting(
        context,
        (opened) => ({
          ...onPlatform("android").backend,
          missingLibraryFolders: () => [MISSING_COMICS],
          relocateLibraryFolder: async () => {
            await leaveAndComeBack(opened());
            asked.isAnswered = true;
            return relocated();
          },
        }),
        "/",
      );

      await page.getByRole("button", { name: "Find the folder" }).click();
      await expect.poll(() => asked.isAnswered).toBe(true);
      await emitFakeEvent(page, "library-changed");
      await framesPassed(page);

      await expect.poll(() => COUNTED_FOLDER_RESCANS).toEqual(rescanned);
      expect(calls.rescans).toBe(1);
    });
  }

  test("brings back both folders of a card put in while one was looked for, each read once", async ({
    context,
  }) => {
    const card = { isIn: false, named: new Set<string>() };
    const both = [MISSING_COMICS, ON_THE_SAME_CARD];
    const series = sampleSeries(2);
    const unread = () =>
      both.filter(({ folder }) => !COUNTED_FOLDER_RESCANS.includes(folder.id));
    const page = await openCounting(
      context,
      (opened) => {
        const backend: FakeBackend = {
          ...onPlatform("android").backend,
          librarySeries: pagedSeries(() => series.slice(unread().length)),
          missingLibraryFolders: () => (card.isIn ? [] : both),
          waitingLibraryFolders: () => {
            const waiting = card.isIn
              ? unread()
                  .map(({ folder }) => folder.id)
                  .filter((id) => !card.named.has(id))
              : [];
            for (const id of waiting) {
              card.named.add(id);
            }
            return waiting;
          },
          relocateLibraryFolder: async () => {
            await leave(opened(), "hidden");
            card.isIn = true;
            await emitFakeEvent(opened(), "library-changed");
            await framesPassed(opened());
            await leave(opened(), "visible");
            return null;
          },
        };
        return backend;
      },
      "/",
    );
    const found = page
      .getByRole("list", { name: "Series" })
      .getByRole("listitem");
    await expect(
      page.getByRole("button", { name: "Find the folder" }).first(),
    ).toBeVisible();

    await page.getByRole("button", { name: "Find the folder" }).first().click();
    await expect.poll(() => COUNTED_FOLDER_RESCANS.length).toBe(2);
    await emitFakeEvent(page, "library-changed");

    await expect(found).toHaveCount(2);
    expect(COUNTED_FOLDER_RESCANS.toSorted()).toEqual(
      both.map(({ folder }) => folder.id).toSorted(),
    );
    expect(calls.rescans).toBe(1);
  });

  test("rescans every folder when the person stays away past the limit after the file manager", async ({
    context,
  }) => {
    const page = await openCounting(
      context,
      () => showingFolders("android"),
      "/settings/library",
    );

    await showTheFolder(page);
    await leave(page, "hidden");
    await page.clock.runFor(OWN_RETURN_LIMIT_MS + 1_000);
    await leave(page, "visible");

    await expect.poll(() => calls.rescans).toBe(2);
    expect(COUNTED_FOLDER_RESCANS).toEqual([]);
  });

  test("rescans every folder on a return once a file manager it asked for never came up", async ({
    context,
  }) => {
    const page = await openCounting(
      context,
      () => showingFolders("android"),
      "/settings/library",
    );

    await showTheFolder(page);
    await page.clock.runFor(OWN_RETURN_LIMIT_MS);
    await leaveAndComeBack(page);

    await expect.poll(() => calls.rescans).toBe(2);
    expect(COUNTED_FOLDER_RESCANS).toEqual([]);
  });
});

test.describe("on an iPhone coming back from a screen the app opened", () => {
  testOnlyInItsWebview("ios");

  test("rescans every folder as on any return", async ({ context }) => {
    const page = await openCounting(
      context,
      (opened) => ({
        ...onPlatform("ios").backend,
        addLibraryFolder: async () => {
          await leaveAndComeBack(opened());
          return null;
        },
      }),
      "/settings/library",
    );

    await page.getByRole("button", { name: "Add a folder" }).click();

    await expect.poll(() => calls.rescans).toBe(2);
  });
});
