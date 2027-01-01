import {
  PICKER_APPEARS_TIMEOUT_MS,
  PICKER_TIMEOUT_MS,
} from "./files-picker.ts";
import {
  type Locator,
  pollUntil,
  type Session,
  type WebElement,
  xpath,
} from "./webdriver.ts";

const SETTLES_MS = 3_000;

export const SAVE_IN_FILES = xpath(
  "//XCUIElementTypeButton[@name='Save'][@enabled='true']",
);
const CANCEL_SAVE = xpath("//XCUIElementTypeButton[@name='Cancel']");
const BROWSE = xpath("//XCUIElementTypeButton[@name='Browse']");
const ON_MY_DEVICE = xpath(
  "//*[self::XCUIElementTypeCell or self::XCUIElementTypeButton][@label='On My iPhone' or @label='On My iPad']",
);
const CLOSE_SHARE_SHEET = xpath(
  "//XCUIElementTypeButton[@name='Close' or @name='header.closeButton']",
);
export const SHARE_SHEET = xpath(
  "//*[@name='ActivityListView'] | //XCUIElementTypeButton[@name='header.closeButton']",
);

/** Files starts where it was last left, and offers Save only once a place that takes files is open. */
async function placeToSave(session: Session): Promise<WebElement | undefined> {
  const save = await session.findWithin(SAVE_IN_FILES, SETTLES_MS);
  if (save !== undefined) {
    return save;
  }
  const onMyDevice = await session.findWithin(ON_MY_DEVICE, 0);
  await (onMyDevice ?? (await session.findWithin(BROWSE, 0)))?.click();
  return undefined;
}

async function gone(session: Session, screen: Locator): Promise<void> {
  await pollUntil(
    async () =>
      (await session.findWithin(screen, 0)) === undefined ? true : undefined,
    PICKER_TIMEOUT_MS,
    "the app behind the system's screen",
  );
}

export async function saveInFiles(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    const save = await session.pollOnPage(
      () => placeToSave(session),
      PICKER_APPEARS_TIMEOUT_MS,
      "a place to save in",
    );
    await save.click();
    await gone(session, SAVE_IN_FILES);
  });
}

export async function cancelInFiles(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    const cancel = await session.waitFor(
      CANCEL_SAVE,
      PICKER_APPEARS_TIMEOUT_MS,
    );
    await cancel.click();
    await gone(session, CANCEL_SAVE);
  });
}

export async function filesAsksForAPlace(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(CANCEL_SAVE, PICKER_APPEARS_TIMEOUT_MS);
  });
}

export async function filesCloses(session: Session): Promise<void> {
  await session.inNativeContext(() => gone(session, CANCEL_SAVE));
}

export async function shareSheetOpens(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(SHARE_SHEET, PICKER_APPEARS_TIMEOUT_MS);
  });
}

export async function shareSheetCloses(session: Session): Promise<void> {
  await session.inNativeContext(() => gone(session, SHARE_SHEET));
}

export async function closeShareSheet(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await (await session.waitFor(CLOSE_SHARE_SHEET, PICKER_TIMEOUT_MS)).click();
    await gone(session, SHARE_SHEET);
  });
}
