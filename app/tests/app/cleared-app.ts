import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
import { onPhysicalDevice } from "./app-session.ts";
import { NotReadyError, pollUntil } from "./webdriver.ts";

const LET_GO_TIMEOUT_MS = 10_000;
/** Android's own limit of 10 s for one list would leave no time to ask again. */
const ONE_LIST_LIMIT_S = "4";
/** How the last line of the list begins on every Android the specs run on. */
const END_OF_THE_LIST = "NumNonAppVisibleWindow";

/** The screens Android holds, or nothing when its list was cut short, which Android calls a success too. */
async function openScreens(): Promise<readonly string[] | undefined> {
  const listed = await adbShell(
    "dumpsys",
    "-t",
    ONE_LIST_LIMIT_S,
    "activity",
    "activities",
  );
  const lines = listed.split("\n").map((line) => line.trim());
  return lines.some((line) => line.startsWith(END_OF_THE_LIST))
    ? lines.filter((line) => line.includes("Hist"))
    : undefined;
}

/** Android may hold a screen of the app for a while after the app was stopped. */
async function waitUntilTheScreenIsGone(): Promise<void> {
  let screens: readonly string[] | undefined;
  try {
    await pollUntil(
      async () => {
        screens = await openScreens();
        return screens?.some((screen) =>
          screen.includes(`${ANDROID_TEST_APP_ID}/`),
        ) === false
          ? true
          : undefined;
      },
      LET_GO_TIMEOUT_MS,
      "Android to let go of the stopped app's screen",
    );
  } catch (error) {
    if (error instanceof NotReadyError && screens === undefined) {
      throw new NotReadyError(
        `Android gave no complete list of its open screens within ${String(LET_GO_TIMEOUT_MS)} ms`,
        { cause: error },
      );
    }
    throw error;
  }
}

/** Clearing an app while Android holds a screen of it makes Android kill, a second later, whatever then runs under the app's name, a newly started app included. */
export async function clearTestApp(): Promise<void> {
  if (onPhysicalDevice()) {
    throw new Error("only the test app on an emulator may be cleared");
  }
  await adbShell("am", "force-stop", ANDROID_TEST_APP_ID);
  await waitUntilTheScreenIsGone();
  const answer = await adbShell("pm", "clear", ANDROID_TEST_APP_ID);
  if (answer !== "Success") {
    throw new Error(`clearing the test app answered "${answer}"`);
  }
}
