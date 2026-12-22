import {
  type Locator,
  type Session,
  type WebElement,
  xpath,
} from "./webdriver.ts";

/** The Files picker runs in its own process, which a CI Simulator can take most of a minute to start the first time a picker is shown. */
export const PICKER_APPEARS_TIMEOUT_MS = 60_000;
export const PICKER_TIMEOUT_MS = 20_000;
export const LEFT_OPEN_TIMEOUT_MS = 1_000;
const LISTING_SETTLES_MS = 3_000;

export const RECENT_TAB = xpath(
  "//XCUIElementTypeButton[@name='Recent' or @name='Recents']",
);
const CANCEL_BUTTON = xpath("//XCUIElementTypeButton[@name='Cancel']");
const BROWSE_TAB = xpath("//XCUIElementTypeButton[@name='Browse']");
const ON_MY_DEVICE = xpath(
  "//*[self::XCUIElementTypeCell or self::XCUIElementTypeButton][@label='On My iPhone' or @label='On My iPad']",
);
const OPEN_BUTTON = xpath("//XCUIElementTypeButton[@name='Open']");

function folderCell(name: string): Locator {
  return xpath(`//XCUIElementTypeCell[starts-with(@name, '${name},')]`);
}

/** The picker can ignore a tap on Browse while it is still opening, and can list On My iPhone before the File Provider has indexed a new folder, so each look starts from Browse again. */
async function folderInOnMyDevice(
  session: Session,
  folder: Locator,
): Promise<WebElement | undefined> {
  await (await session.waitFor(BROWSE_TAB, PICKER_TIMEOUT_MS)).click();
  const onMyDevice = await session.findWithin(ON_MY_DEVICE, LISTING_SETTLES_MS);
  if (onMyDevice === undefined) {
    return undefined;
  }
  await onMyDevice.click();
  return session.findWithin(folder, LISTING_SETTLES_MS);
}

export async function pickFolderInOnMyDevice(
  session: Session,
  name: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(BROWSE_TAB, PICKER_APPEARS_TIMEOUT_MS);
    const folder = await session.pollOnPage(
      () => folderInOnMyDevice(session, folderCell(name)),
      PICKER_APPEARS_TIMEOUT_MS,
      `${name} in On My iPhone`,
    );
    await folder.click();
    await (await session.waitFor(OPEN_BUTTON, PICKER_TIMEOUT_MS)).click();
  });
}

export async function cancelPicker(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await (await session.waitFor(RECENT_TAB, PICKER_TIMEOUT_MS)).click();
    await (await session.waitFor(CANCEL_BUTTON, PICKER_TIMEOUT_MS)).click();
  });
}

interface FinishedTest {
  readonly result?: { readonly state?: string } | undefined;
}

export async function closeAnyPicker(
  session: Session,
  timeoutMs: number,
): Promise<void> {
  await session.inNativeContext(async () => {
    const recentTab = await session.findWithin(RECENT_TAB, timeoutMs);
    if (recentTab === undefined) {
      return;
    }
    await recentTab.click();
    await (await session.waitFor(CANCEL_BUTTON, PICKER_TIMEOUT_MS)).click();
  });
}

export async function closePickerLeftBy(
  session: Session,
  test: FinishedTest,
): Promise<void> {
  await closeAnyPicker(
    session,
    test.result?.state === "fail"
      ? PICKER_APPEARS_TIMEOUT_MS
      : LEFT_OPEN_TIMEOUT_MS,
  );
}
