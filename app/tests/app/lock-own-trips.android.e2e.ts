import { afterAll, beforeAll, expect, onTestFinished, test } from "vitest";

import { withoutKeptActivities } from "./always-finish.ts";
import { ANDROID_TEST_MAIN_COMPONENT, adbShell } from "./android-settings.ts";
import {
  answerThePin,
  chooseLockAfter,
  isAppLocked,
  setScreenLock,
  turnAppLockOff,
  turnAppLockOn,
} from "./app-lock.ts";
import { describeOnEmulator, openLibraryPage } from "./app-session.ts";
import {
  backOutOfThePicker,
  isPickerInFront,
  waitForThePicker,
} from "./documents-picker.ts";
import {
  chooseOnTheIcon,
  CLEAR_TASK,
  NEW_TASK,
  openFromTheLauncher,
} from "./icon-action-intent.ts";
import {
  openRecents,
  tapTheCard,
  waitForAppFocus,
  waitForLauncherFocus,
} from "./recents.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { pollUntil } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const STOPPED_APP = /mResumed=false mStopped=true/u;
const CLOSED_APP = /ACTIVITY .* pid=\(not running\)/u;
const ASK_FOR_A_FOLDER = `void window.__TAURI_INTERNALS__.invoke("add_library_folder", { kept: "never" }).catch(() => {}); return true;`;

async function openAFile(): Promise<void> {
  await adbShell(
    "am",
    "start",
    "-W",
    "-n",
    ANDROID_TEST_MAIN_COMPONENT,
    "-a",
    "android.intent.action.VIEW",
    "-d",
    "content://documents.test/document/sample.cbz",
    "-t",
    "application/x-cbz",
  );
}

describeOnEmulator("app lock and the folder picker", (appSession) => {
  let removeScreenLock: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    removeScreenLock = await setScreenLock();
    await turnAppLockOn(appSession(), "immediately");
  }, TEST_TIMEOUT_MS);

  afterAll(async () => {
    await turnAppLockOff(appSession()).finally(removeScreenLock);
  }, TEST_TIMEOUT_MS);

  async function openThePicker(appBehind = STOPPED_APP): Promise<void> {
    await openLibraryPage(appSession());
    await appSession().run(ASK_FOR_A_FOLDER);
    await waitForThePicker(appSession());
    await pollUntil(
      async () =>
        appBehind.test(
          await adbShell("dumpsys", "activity", ANDROID_TEST_MAIN_COMPONENT),
        )
          ? true
          : undefined,
      SYSTEM_TIMEOUT_MS,
      "the app to leave the front for the picker",
    );
  }

  async function leaveThePickerForHome(appBehind?: RegExp): Promise<void> {
    await openThePicker(appBehind);
    await adbShell("input", "keyevent", "HOME");
    await waitForLauncherFocus();
  }

  async function expectThePinAskedFor(): Promise<void> {
    await answerThePin(appSession());
    await waitForAppFocus(true);
    await followRestartedApp(appSession());
    await expect.poll(() => isAppLocked(appSession())).toBe(false);
  }

  async function expectNoPinAskedFor(): Promise<void> {
    await waitForAppFocus(true);
    expect(await isAppLocked(appSession())).toBe(false);
  }

  test.each([
    { way: "the icon", open: openFromTheLauncher },
    { way: "a shortcut", open: () => chooseOnTheIcon("searchLibrary") },
    { way: "a file", open: openAFile },
    {
      way: "a start that closes its old screen",
      open: () => chooseOnTheIcon("searchLibrary", NEW_TASK | CLEAR_TASK),
    },
  ])(
    "asks for the PIN when $way opens the app after Home in the picker",
    { timeout: TEST_TIMEOUT_MS },
    async ({ open }) => {
      await leaveThePickerForHome();

      await open();

      await expectThePinAskedFor();
    },
  );

  test(
    "asks for the PIN when the icon opens a screen Android closed behind the picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await withoutKeptActivities(async () => {
        await leaveThePickerForHome(CLOSED_APP);

        await openFromTheLauncher();

        await expectThePinAskedFor();
      });
    },
  );

  test(
    "waits out a longer delay after Home in the picker, as after Home anywhere",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      onTestFinished(() => chooseLockAfter(appSession(), "immediately"));
      await chooseLockAfter(appSession(), "thirtyMinutes");
      await leaveThePickerForHome();

      await openFromTheLauncher();

      await expectNoPinAskedFor();
    },
  );

  test(
    "asks for no PIN after Back out of the picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openThePicker();

      await backOutOfThePicker(appSession());

      await expectNoPinAskedFor();
    },
  );

  test(
    "asks for no PIN after a look at recent apps from the picker",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await openThePicker();

      await openRecents();
      await tapTheCard(() => isPickerInFront(appSession()));
      await backOutOfThePicker(appSession());

      await expectNoPinAskedFor();
    },
  );
});
