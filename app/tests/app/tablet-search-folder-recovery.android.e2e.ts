import { expect, test } from "vitest";

import { MEDIUM_QUERY } from "#lib/page/breakpoints.ts";

import { ANDROID_TEST_APP_ID } from "./android-settings.ts";
import { describeOnEmulator } from "./app-session.ts";
import {
  addSampleLibraryFromFiles,
  cancelFilesPicker,
  pickSampleLibrary,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import {
  ELEMENT_TIMEOUT_MS,
  type KeySource,
  type Session,
  xpath,
} from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;
const REFRESH_TIMEOUT_MS = 60_000;
const STAYS_IN_BACKGROUND = -1;
const IN_FOREGROUND = 4;
const IN_BACKGROUND = 3;

const QUERY = "series 01";
const TITLE = "Sample Series 01";
const SEARCH_FIELD = 'input[type="search"][aria-label="Search your library"]';
const RESULTS = 'ul[aria-label="Series found"]';
const DISCONNECTED_RESULT = `${RESULTS} button[aria-label^="${TITLE}"][aria-label$="Not connected"]`;
const FIND_FOLDER = `${RESULTS} button[aria-label="Find the folder for ${TITLE}"]`;
const CONNECTED_RESULT = `${RESULTS} a[aria-label^="${TITLE}"]`;
const SERIES_HEADING = xpath(`//main//h1[normalize-space()='${TITLE}']`);

const ARROW_DOWN = "\uE015";
const CONTROL = "\uE009";
const TAB = "\uE004";
const ENTER = "\uE007";
const SPACE = "\uE00D";

async function pressKeys(
  session: Session,
  keys: readonly string[],
  modifier?: string,
): Promise<void> {
  const presses: KeySource["actions"] = keys.flatMap((value) => [
    { type: "keyDown", value },
    { type: "keyUp", value },
  ]);
  const actions: KeySource["actions"] =
    modifier === undefined
      ? presses
      : [
          { type: "keyDown", value: modifier },
          ...presses,
          { type: "keyUp", value: modifier },
        ];
  await session.perform([{ type: "key", id: "keyboard", actions }]);
}

async function waitForFocus(
  session: Session,
  selector: string,
  timeoutMs = ELEMENT_TIMEOUT_MS,
): Promise<void> {
  await session.waitUntil(
    `return document.hasFocus() && document.activeElement.matches(${JSON.stringify(selector)});`,
    `keyboard focus on ${selector}`,
    timeoutMs,
  );
}

async function waitForAppState(session: Session, state: number): Promise<void> {
  await expect
    .poll(
      () =>
        session.runMobileCommand("queryAppState", {
          appId: ANDROID_TEST_APP_ID,
        }),
      { timeout: REFRESH_TIMEOUT_MS },
    )
    .toBe(state);
}

async function leaveAndReturn(session: Session): Promise<void> {
  await session.runMobileCommand("backgroundApp", {
    seconds: STAYS_IN_BACKGROUND,
  });
  await waitForAppState(session, IN_BACKGROUND);
  await session.runMobileCommand("activateApp", { appId: ANDROID_TEST_APP_ID });
  await waitForAppState(session, IN_FOREGROUND);
}

/** The search page shows no notice of a missing folder, so this asks for its series the way the Library page's Show them anyway does. */
async function showDisconnectedFixture(
  session: Session,
  name: string,
): Promise<void> {
  await session.waitUntil(
    `return window.__TAURI_INTERNALS__.invoke("missing_library_folders").then(async (folders) => {
      const missing = folders.find(({ folder }) => folder.name === ${JSON.stringify(name)});
      if (missing === undefined) return false;
      await window.__TAURI_INTERNALS__.invoke("show_missing_library_folder", {
        id: missing.folder.id,
        isShown: true,
      });
      return true;
    });`,
    `the disconnected library fixture ${name} to be shown`,
    REFRESH_TIMEOUT_MS,
  );
}

describeOnEmulator("Android tablet search folder recovery", (appSession) => {
  test(
    "keeps keyboard navigation working after cancelling Files and finding the folder",
    { timeout: TEST_TIMEOUT_MS },
    async (context) => {
      const session = appSession();
      const usesTabletSearch = await session.run(
        `return matchMedia(${JSON.stringify(MEDIUM_QUERY)}).matches;`,
      );
      if (process.env.OMNILEAF_REQUIRE_TABLET_LAYOUT !== "1") {
        context.skip(
          usesTabletSearch === false,
          "the WebView uses phone search",
        );
      }
      expect(usesTabletSearch).toBe(true);

      await withSampleLibraryOnDevice(async (sample) => {
        await addSampleLibraryFromFiles(session, sample);
        await pressKeys(session, ["f"], CONTROL);
        await waitForFocus(session, SEARCH_FIELD);
        await pressKeys(session, Array.from(QUERY));
        await session.waitFor({
          using: "css selector",
          value: CONNECTED_RESULT,
        });

        const moved = await sample.moveAway();
        await leaveAndReturn(session);
        await showDisconnectedFixture(session, sample.name);
        await session.waitFor(
          { using: "css selector", value: DISCONNECTED_RESULT },
          REFRESH_TIMEOUT_MS,
        );
        await waitForFocus(session, SEARCH_FIELD);

        await pressKeys(session, [ARROW_DOWN]);
        await waitForFocus(session, DISCONNECTED_RESULT);
        await pressKeys(session, [TAB]);
        await waitForFocus(session, FIND_FOLDER);

        await pressKeys(session, [SPACE]);
        await cancelFilesPicker(session);
        await waitForAppState(session, IN_FOREGROUND);
        await waitForFocus(session, FIND_FOLDER);

        await pressKeys(session, [SPACE]);
        await pickSampleLibrary(session, moved);
        await session.waitFor(
          { using: "css selector", value: CONNECTED_RESULT },
          REFRESH_TIMEOUT_MS,
        );
        await waitForFocus(session, SEARCH_FIELD);
        expect(await session.run(`return document.activeElement.value;`)).toBe(
          QUERY,
        );

        await pressKeys(session, [ARROW_DOWN]);
        await waitForFocus(session, CONNECTED_RESULT);
        await pressKeys(session, [ENTER]);
        await session.waitFor(SERIES_HEADING);
      });
    },
  );
});
