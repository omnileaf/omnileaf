import { expect, test } from "vitest";

import type { ChosenBackup } from "../../src/lib/ipc/bindings.ts";
import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbShell,
} from "./android-settings.ts";
import { describeOnEmulator } from "./app-session.ts";
import {
  backOutOfThePicker,
  pressBackInAnOpenPicker,
  waitForThePicker,
} from "./documents-picker.ts";
import { finishFirstLaunchIfShown } from "./first-launch.ts";
import { followRecreatedScreen } from "./recreated-screen.ts";
import { followRestartedApp } from "./restarted-app.ts";
import { pollUntil, type Session } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const ANSWERS_TIMEOUT_MS = 60_000;
const APP_ENDS_TIMEOUT_MS = 30_000;
const RIGHT_TO_LEFT_LANGUAGE = "ar";
const NEW_TASK_IN_PLACE_OF_THE_OLD = "0x10008000";

const FOLDER_PICKER = {
  command: "add_library_folder",
  args: { kept: "never", linkedBefore: null },
};
const OPEN_PICKER = { command: "choose_backup", args: {} };
const CANCELLED: ChosenBackup = { kind: "cancelled" };

type Asked = typeof FOLDER_PICKER | typeof OPEN_PICKER;

/** Asks for every picker in one go, and keeps the answers on the page, since a picker holds its answer far longer than a script may run. */
const askedAtOnce = (...asked: readonly Asked[]): string =>
  `window.__pickerAnswers = {};
  for (const { command, args } of ${JSON.stringify(asked)}) {
    window.__TAURI_INTERNALS__.invoke(command, args).then(
      (answer) => { window.__pickerAnswers[command] = { answer }; },
      (error) => { window.__pickerAnswers[command] = { error }; },
    );
  }
  return true;`;
const ANSWERS = "return JSON.stringify(window.__pickerAnswers);";

async function answers(session: Session): Promise<Record<string, unknown>> {
  return JSON.parse(String(await session.run(ANSWERS))) as Record<
    string,
    unknown
  >;
}

/** Presses Back in each picker as it opens, until every request has heard its answer. */
async function backOutOfEveryPicker(
  session: Session,
  asked: number,
): Promise<Record<string, unknown>> {
  return pollUntil(
    async () => {
      await pressBackInAnOpenPicker(session);
      const heard = await answers(session);
      return Object.keys(heard).length === asked ? heard : undefined;
    },
    ANSWERS_TIMEOUT_MS,
    "every picker's own answer",
  );
}

async function appLanguages(): Promise<string> {
  const listed = await adbShell(
    "cmd",
    "locale",
    "get-app-locales",
    ANDROID_TEST_APP_ID,
  );
  return /\[(.*)\]/u.exec(listed)?.[1] ?? "";
}

async function setAppLanguages(languages: string): Promise<void> {
  await adbShell(
    "cmd",
    "locale",
    "set-app-locales",
    ANDROID_TEST_APP_ID,
    ...(languages === "" ? [] : ["--locales", languages]),
  );
}

/** Android closes the app's screen for good, picker and all, and the app's process ends with it. */
async function closeTheScreenForGood(): Promise<void> {
  await adbShell(
    "am",
    "start",
    "-W",
    "-f",
    NEW_TASK_IN_PLACE_OF_THE_OLD,
    "-n",
    ANDROID_TEST_MAIN_COMPONENT,
  );
  await pollUntil(
    async () =>
      (await adbShell(`pidof ${ANDROID_TEST_APP_ID} || true`)) === ""
        ? true
        : undefined,
    APP_ENDS_TIMEOUT_MS,
    "the app's process to end with its screen",
  );
}

describeOnEmulator("the system's pickers", (appSession) => {
  async function expectTheNextPickerToAnswer(): Promise<void> {
    await appSession().run(askedAtOnce(OPEN_PICKER));
    await backOutOfThePicker(appSession());

    expect(await backOutOfEveryPicker(appSession(), 1)).toEqual({
      choose_backup: { answer: CANCELLED },
    });
  }

  test.each([
    { first: "folder", asked: [FOLDER_PICKER, OPEN_PICKER] },
    { first: "backup", asked: [OPEN_PICKER, FOLDER_PICKER] },
  ])(
    "a folder and a backup asked for at once, the $first first, each hear their own answer",
    { timeout: TEST_TIMEOUT_MS },
    async ({ asked }) => {
      await appSession().run(askedAtOnce(...asked));

      expect(await backOutOfEveryPicker(appSession(), asked.length)).toEqual({
        add_library_folder: { answer: null },
        choose_backup: { answer: CANCELLED },
      });
    },
  );

  test(
    "a picker left after Android rebuilt the screen under it lets the next one open",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const languages = await appLanguages();
      try {
        await appSession().run(askedAtOnce(OPEN_PICKER));
        await followRecreatedScreen(appSession(), async () => {
          await waitForThePicker(appSession());
          await setAppLanguages(RIGHT_TO_LEFT_LANGUAGE);
          await backOutOfThePicker(appSession());
        });

        await expectTheNextPickerToAnswer();
      } finally {
        await followRecreatedScreen(appSession(), () =>
          setAppLanguages(languages),
        );
      }
    },
  );

  test(
    "a picker closed together with its screen lets the next one open",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      await appSession().run(askedAtOnce(OPEN_PICKER));

      await waitForThePicker(appSession());
      await closeTheScreenForGood();
      await appSession().runMobileCommand("activateApp", {
        appId: ANDROID_TEST_APP_ID,
      });
      await followRestartedApp(appSession());
      await finishFirstLaunchIfShown(appSession());

      await expectTheNextPickerToAnswer();
    },
  );
});
