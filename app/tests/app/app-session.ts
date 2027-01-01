import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
} from "vitest";

import type { DeviceKind } from "./android-device.ts";
import type { AppUnderTest } from "./app-under-test.ts";
import {
  type FinishedTest,
  hasFailed,
  saveFailedScreen,
  savingFailedScreen,
} from "./failed-screen.ts";
import { finishFirstLaunchIfShown } from "./first-launch.ts";
import { takeFirstLook } from "./first-look.ts";
import { keepTaps } from "./last-taps.ts";
import { pageTitle, TITLE_WHOLE_AT_TOP } from "./page-title.ts";
import { scrollPage } from "./scroll-page.ts";
import { followSimulatorWindow } from "./simulator-window.ts";
import {
  type Capabilities,
  delay,
  ELEMENT_TIMEOUT_MS,
  type Locator,
  POLL_INTERVAL_MS,
  Session,
  untilScriptAnswers,
  xpath,
} from "./webdriver.ts";

const MAIN_NAVIGATION = "//nav[@aria-label='Main']";

export function mainNavigationLink(name: string): Locator {
  return xpath(`${MAIN_NAVIGATION}//a[normalize-space()='${name}']`);
}

export function settingsRow(label: string): Locator {
  return xpath(
    `//main//a[not(ancestor::nav)][starts-with(normalize-space(), '${label}')]`,
  );
}

export async function clickWhenShown(
  session: Session,
  target: Locator,
): Promise<void> {
  await (await session.waitFor(target)).click();
}

/** Scrolls a row to the middle of its page before it clicks it, since the least scroll that shows a row leaves it at the foot, where a notice lies. */
export async function clickRowOfPage(
  session: Session,
  row: Locator,
): Promise<void> {
  await session.waitFor(row);
  await scrollPage(session, {
    element: `document.evaluate(${JSON.stringify(row.value)}, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE).singleNodeValue`,
    block: "center",
    what: `${row.value} in the middle of its page`,
  });
  await clickWhenShown(session, row);
}

export async function shownPage(
  session: Session,
  title: string,
  timeoutMs = ELEMENT_TIMEOUT_MS,
): Promise<string> {
  const shown = await session.waitFor(pageTitle(title), timeoutMs);
  await session.waitUntil(
    TITLE_WHOLE_AT_TOP,
    `the title "${title}" whole at the top of its page`,
  );
  return shown.text();
}

export async function openSettingsPage(
  session: Session,
  row: string,
): Promise<void> {
  await clickWhenShown(session, SETTINGS_LINK);
  await clickRowOfPage(session, settingsRow(row));
  await shownPage(session, row);
}

export async function expectStillOn(
  session: Session,
  windowsBefore: readonly string[],
  page: string,
): Promise<void> {
  expect(await session.windows()).toEqual(windowsBefore);
  expect(await shownPage(session, page)).toBe(page);
}

const LIBRARY_LINK = mainNavigationLink("Library");
const BACK_LINK = xpath("//a[@data-back-link]");
const SETTINGS_LINK = mainNavigationLink("Settings");
const LIBRARY_SETTINGS_LINK = xpath("//main//a[@href='/settings/library']");
export const ADD_FOLDER_BUTTON = xpath(
  "//button[normalize-space()='Add a folder']",
);
export const FINISHED_SCAN_REPORT = xpath(
  "//*[@data-sonner-toast or @data-info-bar]//p[starts-with(normalize-space(), 'Added ')]",
);
const LIBRARY_PATH = "/";
export const SHOWN_PATH = "return location.pathname;";

async function stepTowardsTheLibrary(session: Session): Promise<void> {
  const back = await session.findWithin(BACK_LINK, 0);
  if (back === undefined) {
    await (await session.waitFor(LIBRARY_LINK)).click();
  } else {
    await back.clickUnlessStale();
  }
}

/** Counts its limit from the last page not shown before on the way, so a slow device has time for every step while a stuck page, or two that lead to each other, still runs out. */
export async function openLibraryPage(session: Session): Promise<void> {
  const passed = new Set<unknown>();
  let reached: unknown = "the start";
  let cameNearerAt = performance.now();
  for (;;) {
    const path = await untilScriptAnswers(() => session.run(SHOWN_PATH));
    if (path === LIBRARY_PATH) {
      return;
    }
    reached = path ?? reached;
    if (path !== undefined && !passed.has(path)) {
      passed.add(path);
      cameNearerAt = performance.now();
    } else if (performance.now() - cameNearerAt > ELEMENT_TIMEOUT_MS) {
      throw new Error(
        `the library page was not ready within ${String(ELEMENT_TIMEOUT_MS)} ms of reaching ${String(reached)}`,
      );
    }
    if (path !== undefined) {
      await stepTowardsTheLibrary(session);
    }
    await delay(POLL_INTERVAL_MS);
  }
}

async function sessionCapabilities(app: AppUnderTest): Promise<Capabilities> {
  if (app.simulatorWindowApp === undefined) {
    return app.capabilities;
  }
  return followSimulatorWindow(app.capabilities, app.simulatorWindowApp);
}

export async function openLibrarySettings(session: Session): Promise<void> {
  await openLibraryPage(session);
  await clickWhenShown(session, SETTINGS_LINK);
  await clickWhenShown(session, LIBRARY_SETTINGS_LINK);
}

export async function addSampleLibrary(session: Session): Promise<void> {
  await openLibrarySettings(session);
  await (await session.waitFor(ADD_FOLDER_BUTTON)).click();
  await session.waitFor(FINISHED_SCAN_REPORT);
  await openLibraryPage(session);
}

export function hasNativeScreen(app: AppUnderTest): boolean {
  return app.capabilities.platformName !== undefined;
}

type LeaveTest = (session: Session, test: FinishedTest) => Promise<void>;

/** Vitest runs a spec's own `afterEach` before the one here, so a spec that changes the screen after a test passes that step in, to run once a failed screen is saved. */
export function useAppSession(leaveTest?: LeaveTest): () => Session {
  let session: Session | undefined;

  beforeAll(async () => {
    const app = inject("appUnderTest");
    const started = await Session.start(
      new URL(app.server),
      await sessionCapabilities(app),
    );
    session = started;
    const finishFirstLaunch = async () => {
      await started.waitForAppPage();
      await finishFirstLaunchIfShown(started);
    };
    await (hasNativeScreen(app)
      ? savingFailedScreen(
          started,
          { name: "setup", file: { name: expect.getState().testPath ?? "" } },
          finishFirstLaunch,
          androidDeviceKind(),
        )
      : finishFirstLaunch());
  });

  beforeEach(async () => {
    await openLibraryPage(appSession());
    await keepTaps(appSession());
  });

  afterEach(async ({ task }) => {
    if (hasFailed(task)) {
      await takeFirstLook(task);
    }
    if (hasFailed(task) && hasNativeScreen(inject("appUnderTest"))) {
      await saveFailedScreen(appSession(), task, androidDeviceKind());
    }
    await leaveTest?.(appSession(), task);
  });

  afterAll(async () => {
    await session?.end();
  });

  function appSession(): Session {
    if (session === undefined) {
      throw new Error("the WebDriver session did not start");
    }
    return session;
  }

  return appSession;
}

function androidDeviceKind(): DeviceKind | undefined {
  return inject("androidDeviceKind");
}

export function onPhysicalDevice(): boolean {
  return androidDeviceKind() === "physical";
}

export function describeOnEmulator(
  name: string,
  body: (appSession: () => Session) => void,
  leaveTest?: LeaveTest,
): void {
  describe.skipIf(onPhysicalDevice())(name, () => {
    body(useAppSession(leaveTest));
  });
}
