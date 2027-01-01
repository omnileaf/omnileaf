import { adbShell } from "./android-settings.ts";
import { scrollToAndTap, topOfTheNavigationBar } from "./scroll-to-row.ts";
import { type Locator, pollUntil, type Session, xpath } from "./webdriver.ts";

const PICKER_TIMEOUT_MS = 30_000;
const PICKER_SETTLES_MS = 5_000;
/** Longer than a picker takes to go, since a second Back would reach the app behind it. */
const BACK_ANSWERED_MS = 5_000;
/** Google's Android images carry the picker under a name of their own. */
const PICKERS: readonly unknown[] = [
  "com.android.documentsui",
  "com.google.android.documentsui",
];
/** Longer than the list of roots takes to go, since a second tap would reach the files behind it. */
const ROOT_ANSWERED_MS = 5_000;
const BACK_KEY = 4;

export function viewInPicker(id: string): string {
  return `//*[contains(@resource-id, 'documentsui:id/${id}')]`;
}

const LIST = xpath(viewInPicker("dir_list"));
/** Holds Save or Use this folder over the end of the list, in every picker but the Open one. */
const ANSWER_BAR = xpath(viewInPicker("container_save"));

const ROOTS = xpath(viewInPicker("roots_list"));
const SHOW_ROOTS = xpath("//*[@content-desc='Show roots']");
const DOCUMENTS_CRUMB = `${viewInPicker("breadcrumb_text")}[@text='Documents']`;
const SAVE = xpath(
  "//*[@resource-id='android:id/button1'][@text='SAVE' or @text='Save']",
);
const OVERWRITE = xpath("//*[@resource-id='android:id/button1'][@text='OK']");

function pickerRoot(name: string): Locator {
  return xpath(
    `${viewInPicker("roots_list")}//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

export function listedInPicker(name: string): Locator {
  return xpath(
    `${viewInPicker("dir_list")}//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

const DOCUMENTS = xpath(
  `${DOCUMENTS_CRUMB} | ${listedInPicker("Documents").value}`,
);

/** Opens a folder or picks a file from the list the picker shows. */
export async function tapInPicker(
  session: Session,
  name: string,
  listTimeoutMs?: number,
): Promise<void> {
  await session.waitFor(LIST, listTimeoutMs);
  await scrollToAndTap(session, listedInPicker(name), async () => {
    const bar = await session.findWithin(ANSWER_BAR, 0);
    return bar === undefined ? topOfTheNavigationBar() : (await bar.rect()).y;
  });
}

/** The system picker opens at the storage root, at the folder it was told to start in or wherever it was last left, lists media roots beside the storage root, which it names after the device's model, and shows no roots at all when it has only one to choose folders from. */
async function openSharedDocuments(session: Session): Promise<void> {
  const documents = await session.findWithin(DOCUMENTS, PICKER_SETTLES_MS);
  if (documents !== undefined) {
    await documents.click();
    return;
  }
  await openRootInPicker(
    session,
    await adbShell("getprop", "ro.product.model"),
  );
  await tapInPicker(session, "Documents");
}

/** Opens a root by its row, tapped again only while the list of roots stays in front, since the picker draws that list anew whenever storage changes and loses a tap under way. */
export async function openListedRoot(
  session: Session,
  root: Locator,
): Promise<void> {
  await (await session.waitFor(SHOW_ROOTS, PICKER_TIMEOUT_MS)).click();
  await session.waitFor(root);
  let tapAt = 0;
  await pollUntil(
    async () => {
      if ((await session.findWithin(ROOTS, 0)) === undefined) {
        return true;
      }
      if (performance.now() >= tapAt) {
        const row = await session.findWithin(root, 0);
        if (row !== undefined) {
          await row.clickUnlessStale();
          tapAt = performance.now() + ROOT_ANSWERED_MS;
        }
      }
      return undefined;
    },
    PICKER_TIMEOUT_MS,
    "the picker to open a root",
  );
}

export async function openRootInPicker(
  session: Session,
  root: string,
): Promise<void> {
  await openListedRoot(session, pickerRoot(root));
}

export async function openFolderInPicker(
  session: Session,
  folder: string,
): Promise<void> {
  await openSharedDocuments(session);
  await tapInPicker(session, folder);
}

/** Saves the document the Save picker names into a folder of the shared Documents folder, or into one inside it. */
export async function saveInPicker(
  session: Session,
  folder: string,
  ...inside: readonly string[]
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, folder);
    for (const name of inside) {
      await tapInPicker(session, name);
    }
    await (await session.waitFor(SAVE)).click();
  });
}

/** Saves the document the Save picker names at the top of one of its roots. */
export async function saveInRoot(
  session: Session,
  root: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openRootInPicker(session, root);
    await (await session.waitFor(SAVE)).click();
  });
}

/** Saves over a file already in a folder of the shared Documents folder, acting just before the picker's own Overwrite is accepted. */
export async function saveOverInPicker(
  session: Session,
  folder: string,
  file: string,
  beforeOverwriting: () => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, folder);
    await tapInPicker(session, file);
    await (await session.waitFor(SAVE)).click();
    const overwrite = await session.waitFor(OVERWRITE);
    await beforeOverwriting();
    await overwrite.click();
  });
}

/** Opens a file in a folder of the shared Documents folder through the Open picker. */
export async function openInPicker(
  session: Session,
  folder: string,
  file: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, folder);
    await tapInPicker(session, file);
  });
}

export async function isPickerInFront(session: Session): Promise<boolean> {
  return PICKERS.includes(
    await session.runMobileCommand("getCurrentPackage", {}),
  );
}

async function pressBack(session: Session): Promise<void> {
  await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
}

async function pressBackUntilThePickerCloses(session: Session): Promise<void> {
  let pressAt = 0;
  await pollUntil(
    async () => {
      if (!(await isPickerInFront(session))) {
        return true;
      }
      if (performance.now() >= pressAt) {
        await pressBack(session);
        pressAt = performance.now() + BACK_ANSWERED_MS;
      }
      return undefined;
    },
    PICKER_TIMEOUT_MS,
    "the picker to close",
  );
}

export async function closeThePickerIfOpen(session: Session): Promise<void> {
  await session.inNativeContext(() => pressBackUntilThePickerCloses(session));
}

async function pickerOpened(session: Session): Promise<void> {
  await pollUntil(
    async () => ((await isPickerInFront(session)) ? true : undefined),
    PICKER_TIMEOUT_MS,
    "the picker to open",
  );
}

export async function waitForThePicker(session: Session): Promise<void> {
  await session.inNativeContext(() => pickerOpened(session));
}

/** Leaves the picker with Back, pressed until it has gone, since the Save picker's first Back only hides the keyboard on its file name. */
export async function backOutOnTheNativeScreen(
  session: Session,
): Promise<void> {
  await pickerOpened(session);
  await pressBackUntilThePickerCloses(session);
}

export async function backOutOfThePicker(session: Session): Promise<void> {
  await session.inNativeContext(() => backOutOnTheNativeScreen(session));
}

/** Presses Back once if a picker is open now. */
export async function pressBackInAnOpenPicker(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    if (await isPickerInFront(session)) {
      await pressBack(session);
    }
  });
}
