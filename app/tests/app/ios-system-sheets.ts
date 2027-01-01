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

/** The system's own, since XCTest also lists the buttons of the web page behind a system screen, and calls them visible. */
const native = (types: readonly string[], what: string): string =>
  `//*[${types.map((type) => `self::XCUIElementType${type}`).join(" or ")}][${what}][not(ancestor::XCUIElementTypeWebView)]`;
const nativeButton = (what: string): string => native(["Button"], what);

const FILES_BAR = native(
  ["NavigationBar"],
  "@name='FullDocumentManagerViewControllerNavigationBar'",
);
const SAVE_BUTTON = nativeButton("@name='Save'");
const CANCEL_BUTTON = nativeButton("@name='Cancel'");
const SAVE_IN_FILES = xpath(`${SAVE_BUTTON}[@enabled='true']`);
const CANCEL_SAVE = xpath(CANCEL_BUTTON);
const FILES = xpath([FILES_BAR, SAVE_BUTTON, CANCEL_BUTTON].join(" | "));
const BACK_IN_FILES = xpath(`(${FILES_BAR}//XCUIElementTypeButton)[1]`);
const ON_MY_DEVICE = xpath(
  native(["Cell", "Button"], "@label='On My iPhone' or @label='On My iPad'"),
);
const CLOSE_SHARE_SHEET = xpath(
  nativeButton("@name='Close' or @name='header.closeButton'"),
);
const SHARE_SHEET = xpath(
  `//*[@name='ActivityListView'] | ${nativeButton("@name='header.closeButton'")}`,
);
const COPY = xpath(native(["Cell", "Button"], "@name='Copy' or @label='Copy'"));

/** Files starts where it was last left, and offers Save only once a place that takes files is open. */
async function placeToSave(session: Session): Promise<WebElement | undefined> {
  const save = await session.findWithin(SAVE_IN_FILES, SETTLES_MS);
  if (save !== undefined) {
    return save;
  }
  const onMyDevice = await session.findWithin(ON_MY_DEVICE, 0);
  await (onMyDevice ?? (await session.findWithin(BACK_IN_FILES, 0)))?.click();
  return undefined;
}

/** Files shows Cancel only outside a folder, so each look goes back one step. */
async function placeToCancel(
  session: Session,
): Promise<WebElement | undefined> {
  const cancel = await session.findWithin(CANCEL_SAVE, SETTLES_MS);
  if (cancel === undefined) {
    await (await session.findWithin(BACK_IN_FILES, 0))?.click();
  }
  return cancel;
}

/** The sheet opens half as high as the screen, which can leave Copy below its edge. */
async function copyInShareSheet(
  session: Session,
): Promise<WebElement | undefined> {
  const copy = await session.findWithin(COPY, SETTLES_MS);
  if (copy === undefined) {
    await session.runMobileCommand("swipe", { direction: "up" });
  }
  return copy;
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
    await gone(session, FILES);
  });
}

async function cancelFiles(session: Session): Promise<void> {
  const cancel = await session.pollOnPage(
    () => placeToCancel(session),
    PICKER_TIMEOUT_MS,
    "Cancel in Files",
  );
  await cancel.click();
  await gone(session, FILES);
}

async function closeShares(session: Session): Promise<void> {
  await (await session.waitFor(CLOSE_SHARE_SHEET, PICKER_TIMEOUT_MS)).click();
  await gone(session, SHARE_SHEET);
}

export async function cancelInFiles(session: Session): Promise<void> {
  await session.inNativeContext(() => cancelFiles(session));
}

export async function filesAsksForAPlace(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(FILES, PICKER_APPEARS_TIMEOUT_MS);
  });
}

async function isShown(session: Session, screen: Locator): Promise<boolean> {
  return session.inNativeContext(
    async () => (await session.findWithin(screen, 0)) !== undefined,
  );
}

export async function isFilesShown(session: Session): Promise<boolean> {
  return isShown(session, FILES);
}

export async function isShareSheetShown(session: Session): Promise<boolean> {
  return isShown(session, SHARE_SHEET);
}

export async function shareSheetOpens(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(SHARE_SHEET, PICKER_APPEARS_TIMEOUT_MS);
  });
}

export async function closeShareSheet(session: Session): Promise<void> {
  await session.inNativeContext(() => closeShares(session));
}

export async function copyFromShareSheet(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    const copy = await session.pollOnPage(
      () => copyInShareSheet(session),
      PICKER_TIMEOUT_MS,
      "Copy in the share sheet",
    );
    await copy.click();
    await gone(session, SHARE_SHEET);
  });
}

/** Closes what a failed test left open, which would cover the app in the next one. */
export async function closeAnySystemSheet(
  session: Session,
  timeoutMs: number,
): Promise<void> {
  const either = xpath(`${FILES.value} | ${SHARE_SHEET.value}`);
  await session.inNativeContext(async () => {
    if ((await session.findWithin(either, timeoutMs)) === undefined) {
      return;
    }
    const isSharing = await session.findWithin(SHARE_SHEET, 0);
    await (isSharing === undefined
      ? cancelFiles(session)
      : closeShares(session));
  });
}
