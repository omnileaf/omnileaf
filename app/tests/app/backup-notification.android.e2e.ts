import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import type {
  AutomaticBackups,
  BackupWorkList,
  RecentBackup,
} from "../../src/lib/ipc/bindings.ts";
import { withoutKeptActivities } from "./always-finish.ts";
import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import {
  bringAppBack,
  putAppInTheBackground,
  restartAppAsAndroidWould,
} from "./app-in-background.ts";
import { unlockTheApp, withAppLock } from "./app-lock.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  openLibraryPage,
  openSettingsPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { followRestartedApp } from "./restarted-app.ts";
import {
  type ShownNotification,
  shownNotifications,
  workService,
} from "./shown-notifications.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 5 * 60_000;
const STEP_TIMEOUT_MS = 30_000;
/** Android may hold a service's notification back for ten seconds. */
const HELD_BACK_MS = 20_000;
const JOB_ID = "7002";
const DAY_MS = 86_400_000;
const RECORD = "no_backup/automatic-backup-record.json";
const SAVED_RECORD = "no_backup/saved-record";
const NEXT_RECORD = "no_backup/next-record";
const GATE_BESIDE_IT = "gate";
const GATE = `no_backup/${GATE_BESIDE_IT}`;
const SETTINGS = "automatic-backups.json";
const PRIVATE_BACKUPS = "backups";
const NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";
const IN_THE_FOREGROUND = /isForeground=true/u;
const AS_A_DATA_TRANSFER = /isForeground=true.*types=(?:0x)?0*1\b/u;
const IS_LOCKED = `return window.__TAURI_INTERNALS__.invoke("app_lock_covering");`;

const PREVIEW = xpath(
  "//*[@role='alertdialog'][.//*[normalize-space()='Restore this backup?']]",
);
const CANCEL_THE_PREVIEW = xpath(
  "//*[@role='alertdialog']//button[normalize-space()='Cancel']",
);

const invoked = (command: string, args: object = {}): string =>
  `return window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then((answer) => JSON.stringify(answer ?? null));`;
const begun = (command: string, args: object = {}): string =>
  `void window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}); return true;`;
const shelving = (name: string): string => `return (async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const listing = await invoke("library_listing");
  const [series] = (await invoke("library_series", { after: null, listing })).series;
  await invoke("label_series", {
    series: [series.id],
    changes: {
      categoriesAdded: [],
      categoriesRemoved: [],
      categoriesCreated: [${JSON.stringify(name)}],
      tagsAdded: [],
      tagsRemoved: [],
    },
  });
  return JSON.stringify([series.id, series.title]);
})();`;

async function call<T>(
  session: Session,
  command: string,
  args: object = {},
): Promise<T> {
  return JSON.parse(String(await session.run(invoked(command, args)))) as T;
}

function asTheApp(command: string): Promise<string> {
  return adbShell("run-as", ANDROID_TEST_APP_ID, "sh", "-c", `'${command}'`);
}

async function writeAsTheApp(path: string, value: object): Promise<void> {
  const encoded = Buffer.from(JSON.stringify(value)).toString("base64");
  await asTheApp(`echo ${encoded} | base64 -d > ${path}`);
}

/** Holds the next backup or restore where it reads the record of backups, which a pipe answers only once it is fed, until it is let go or the test ends. */
async function holdingBackupWork(
  meanwhile: (letGo: () => Promise<void>) => Promise<void>,
): Promise<void> {
  let isHeld = true;
  const letGo = async (): Promise<void> => {
    if (!isHeld) {
      return;
    }
    isHeld = false;
    await asTheApp(
      `cp ${SAVED_RECORD} ${NEXT_RECORD} && mv -f ${NEXT_RECORD} ${RECORD} && cat ${SAVED_RECORD} 1<>${GATE}; rm -f ${GATE} ${SAVED_RECORD}`,
    );
  };
  await asTheApp(
    `cp ${RECORD} ${SAVED_RECORD} && rm -f ${GATE} && mkfifo ${GATE} && ln -sf ${GATE_BESIDE_IT} ${RECORD}`,
  );
  try {
    await meanwhile(letGo);
  } finally {
    await letGo();
  }
}

function shown(
  title: string,
  timeoutMs = STEP_TIMEOUT_MS,
): Promise<ShownNotification> {
  return pollUntil(
    async () =>
      (await shownNotifications()).find(
        (notification) => notification.title === title,
      ),
    timeoutMs,
    `the notification "${title}"`,
  );
}

function untilNoneIsShown(): Promise<true> {
  return pollUntil(
    async () => ((await shownNotifications()).length === 0 ? true : undefined),
    STEP_TIMEOUT_MS,
    "every notification to go",
  );
}

function untilKeptGoing(): Promise<string> {
  return pollUntil(
    async () => {
      const service = (await workService()).replaceAll(/\s+/gu, " ");
      return IN_THE_FOREGROUND.test(service) ? service : undefined;
    },
    STEP_TIMEOUT_MS,
    "the service in the foreground",
  );
}

function untilLetGo(): Promise<true> {
  return pollUntil(
    async () => ((await workService()) === "" ? true : undefined),
    STEP_TIMEOUT_MS,
    "the service to go",
  );
}

function notice(session: Session, text: string): Promise<unknown> {
  return session.waitFor(
    xpath(`//*[@data-sonner-toast]//*[normalize-space()='${text}']`),
    STEP_TIMEOUT_MS,
  );
}

async function chooseAutomatic(
  session: Session,
  settings: Partial<AutomaticBackups>,
): Promise<void> {
  await call(session, "change_automatic_backups", {
    settings: { on: null, every: null, keep: null, ...settings },
  });
}

async function newestBackup(session: Session): Promise<RecentBackup> {
  const [newest] = await call<RecentBackup[]>(session, "recent_backups");
  if (newest === undefined) {
    throw new Error("no backup was made");
  }
  return newest;
}

/** Takes the results an earlier test left untold when it failed, and their notifications with them. */
function untilNothingWaitsToBeTold(session: Session): Promise<true> {
  return pollUntil(
    async () => {
      const { works } = await call<BackupWorkList>(session, "backup_work");
      await Promise.all(
        works
          .filter(({ outcome }) => outcome !== null)
          .map(({ id }) => call(session, "take_backup_result", { id })),
      );
      return works.length === 0 ? true : undefined;
    },
    STEP_TIMEOUT_MS,
    "the backup work of the test before to go",
  );
}

async function restartWithNotifications(
  session: Session,
  permission: "grant" | "revoke",
): Promise<void> {
  await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
  await adbShell("pm", permission, ANDROID_TEST_APP_ID, NOTIFICATIONS);
  await bringAppBack(session);
  await followRestartedApp(session);
  await openLibraryPage(session);
}

async function tapInTheShade(session: Session, title: string): Promise<void> {
  await adbShell("cmd", "statusbar", "expand-notifications");
  await session.inNativeContext(async () => {
    const row = await session.waitFor(
      xpath(`//*[@text='${title}']`),
      STEP_TIMEOUT_MS,
    );
    await row.click();
  });
}

describeOnEmulator("backup work while the app is away", (appSession) => {
  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    await restartWithNotifications(appSession(), "grant");
  }, TEST_TIMEOUT_MS);

  beforeEach(async () => {
    const session = appSession();
    await bringAppBack(session);
    await openLibraryPage(session);
    await call(session, "set_screenshot_mode", { on: false });
    await untilNothingWaitsToBeTold(session);
    await chooseAutomatic(session, { on: false });
    await call(session, "back_up_now");
    await untilNoneIsShown();
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await adbShell("cmd", "statusbar", "collapse");
    await asTheApp(
      `rm -rf ${RECORD} ${SAVED_RECORD} ${NEXT_RECORD} ${GATE} ${SETTINGS} ${PRIVATE_BACKUPS}`,
    );
  });

  test(
    "goes on with a restore the reader leaves, and tells how it ended until the app has",
    async () => {
      const session = appSession();
      const shelf = `Shelf ${randomUUID()}`;
      const [, seriesTitle = ""] = JSON.parse(
        String(await session.run(shelving(shelf))),
      ) as string[];
      const backup = await newestBackup(session);
      const chosen = await call<{ handle: string }>(
        session,
        "choose_recent_backup",
        { id: backup.id },
      );
      await call(session, "set_screenshot_mode", { on: true });
      await holdingBackupWork(async (letGo) => {
        await session.run(begun("restore_backup", { handle: chosen.handle }));
        await putAppInTheBackground(session);

        const service = await untilKeptGoing();
        const working = await shown("Restoring…", HELD_BACK_MS);
        await letGo();
        const ended = await shown("Library restored");
        await untilLetGo();
        const afterwards = await shownNotifications();

        expect(service).toMatch(AS_A_DATA_TRANSFER);
        expect(working).toMatchObject({
          channel: "backup_progress",
          isOngoing: true,
          isForService: true,
          hasEndlessBar: true,
          isPublic: true,
          showsTime: false,
        });
        expect(ended).toMatchObject({
          channel: "backup_results",
          isOngoing: false,
          isPublic: true,
          showsTime: true,
        });
        expect(afterwards.map(({ title }) => title)).toEqual([
          "Library restored",
        ]);
        expect(seriesTitle).not.toBe("");
        for (const { dump } of [working, ended]) {
          for (const name of [shelf, seriesTitle, backup.id.file]) {
            expect(dump).not.toContain(name);
          }
          expect(dump).not.toMatch(
            /android\.(?:text|subText|bigText|infoText)=/u,
          );
        }
      });

      await bringAppBack(session);
      await notice(session, "Library restored");
      await untilNoneIsShown();
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "shows nothing for work that ends while the app is in front",
    async () => {
      const session = appSession();

      await session.run(begun("back_up_now"));
      await notice(session, "Backed up");

      expect(await shownNotifications()).toEqual([]);
      expect(await workService()).toBe("");
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "goes on once Android has closed the screen the reader left",
    async () => {
      const session = appSession();
      await holdingBackupWork(async (letGo) => {
        await session.run(begun("back_up_now"));

        await withoutKeptActivities(async () => {
          await putAppInTheBackground(session);
          await untilKeptGoing();
          await shown("Backing up…", HELD_BACK_MS);
          await letGo();
          await shown("Backed up");
          await untilLetGo();
        });
      });
      const afterwards = await shownNotifications();

      expect(afterwards.map(({ title }) => title)).toEqual(["Backed up"]);
      await bringAppBack(session);
      await followRestartedApp(session);

      await untilNoneIsShown();
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "takes back how a restore ended once the app has told it, though Android ended the app in between",
    async () => {
      const session = appSession();
      const backup = await newestBackup(session);
      const chosen = await call<{ handle: string }>(
        session,
        "choose_recent_backup",
        { id: backup.id },
      );
      await holdingBackupWork(async (letGo) => {
        await session.run(begun("restore_backup", { handle: chosen.handle }));
        await putAppInTheBackground(session);
        await untilKeptGoing();
        await letGo();
        await shown("Library restored");
        await untilLetGo();
      });

      await restartAppAsAndroidWould(session);
      const told = await notice(session, "Library restored");
      await untilNoneIsShown();

      expect(told).toBeDefined();
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "ends with a file given up while it arrives",
    async () => {
      const session = appSession();
      const { id } = await newestBackup(session);
      await holdingBackupWork(async () => {
        await session.run(begun("choose_recent_backup", { id }));
        await putAppInTheBackground(session);
        await untilKeptGoing();
        await shown("Getting the backup…", HELD_BACK_MS);
        await bringAppBack(session);
        const { works } = await call<BackupWorkList>(session, "backup_work");
        const stillShown = await shownNotifications();

        const answers = await Promise.all(
          works.map((work) =>
            call<boolean>(session, "cancel_backup_fetch", { id: work.id }),
          ),
        );

        await untilNoneIsShown();
        await untilLetGo();
        expect(stillShown.map(({ title }) => title)).toEqual([
          "Getting the backup…",
        ]);
        expect(answers).toEqual([true]);
      });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "says a file is ready when it arrives while the app is away, until the app shows what it holds",
    async () => {
      const session = appSession();
      const { id } = await newestBackup(session);
      await openSettingsPage(session, "Backups");
      await putAppInTheBackground(session);
      await holdingBackupWork(async (letGo) => {
        await session.run(begun("choose_recent_backup", { id }));
        await shown("Getting the backup…", HELD_BACK_MS);
        await letGo();
        const ready = await shown("Backup ready");
        await untilLetGo();

        expect(ready).toMatchObject({
          channel: "backup_results",
          isOngoing: false,
          isPublic: true,
          showsTime: true,
        });
      });

      await bringAppBack(session);
      await session.waitFor(PREVIEW, STEP_TIMEOUT_MS);
      await untilNoneIsShown();
      await clickWhenShown(session, CANCEL_THE_PREVIEW);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "is kept going without notifications too, and the app tells how it ended",
    async () => {
      const session = appSession();
      await restartWithNotifications(session, "revoke");
      try {
        await holdingBackupWork(async (letGo) => {
          await session.run(begun("back_up_now"));
          await putAppInTheBackground(session);

          await untilKeptGoing();
          const working = await shownNotifications();
          await letGo();
          await untilLetGo();
          const ended = await shownNotifications();

          expect([working, ended]).toEqual([[], []]);
        });
        await bringAppBack(session);
        await notice(session, "Backed up");
      } finally {
        await restartWithNotifications(session, "grant");
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "opens the app locked when its notification is tapped",
    async () => {
      const session = appSession();
      await withAppLock(session, "immediately", async () => {
        await holdingBackupWork(async (letGo) => {
          await session.run(begun("back_up_now"));
          await putAppInTheBackground(session);
          await letGo();
          await shown("Backed up");
        });

        await tapInTheShade(session, "Backed up");
        const isLocked = await session.run(IS_LOCKED);
        await unlockTheApp(session);

        expect(isLocked).toBe(true);

        await notice(session, "Backed up");
        await untilNoneIsShown();
      });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "says once that automatic backups stopped, and takes it back at the next one that works",
    async () => {
      const session = appSession();
      await chooseAutomatic(session, { on: true, every: "day" });
      await putAppInTheBackground(session);
      await asTheApp(`rm -rf ${PRIVATE_BACKUPS} && touch ${PRIVATE_BACKUPS}`);
      await writeAsTheApp(RECORD, {
        attemptingSinceMs: Date.now() - 4 * DAY_MS,
        lastFailure: { atMs: Date.now() - DAY_MS, kind: "unwritable" },
      });
      const runTheJob = (): Promise<string> =>
        adbShell(
          "cmd",
          "jobscheduler",
          "run",
          "-f",
          ANDROID_TEST_APP_ID,
          JOB_ID,
        );

      await runTheJob();
      const stopped = await shown("Backups stopped");
      await asTheApp(`rm -f ${PRIVATE_BACKUPS}`);
      await runTheJob();
      await untilNoneIsShown();
      await bringAppBack(session);

      expect(stopped).toMatchObject({
        channel: "backup_results",
        isOngoing: false,
        isPublic: true,
        showsTime: true,
      });
    },
    TEST_TIMEOUT_MS,
  );
});
