import { adbShell } from "./android-settings.ts";
import { type Locator, type Session, xpath } from "./webdriver.ts";

export const PICKER_TIMEOUT_MS = 30_000;
const PICKER_SETTLES_MS = 5_000;

const SHOW_ROOTS = xpath("//*[@content-desc='Show roots']");
const DOCUMENTS_CRUMB = xpath(
  "//*[@resource-id='com.android.documentsui:id/breadcrumb_text'][@text='Documents']",
);

function pickerRoot(name: string): Locator {
  return xpath(
    `//*[@resource-id='com.android.documentsui:id/roots_list']//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

export function listedInPicker(name: string): Locator {
  return xpath(
    `//*[@resource-id='com.android.documentsui:id/dir_list']//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

/** The system picker opens at the storage root or wherever it was last left, and lists media roots beside the storage root, which it names after the device model. */
async function openSharedDocuments(session: Session): Promise<void> {
  const listed = await session.findWithin(
    listedInPicker("Documents"),
    PICKER_SETTLES_MS,
  );
  const crumb = listed ?? (await session.findWithin(DOCUMENTS_CRUMB, 0));
  if (crumb !== undefined) {
    await crumb.click();
    return;
  }
  const storage = await adbShell("getprop", "ro.product.model");
  await (await session.waitFor(SHOW_ROOTS, PICKER_TIMEOUT_MS)).click();
  await (await session.waitFor(pickerRoot(storage))).click();
  await (await session.waitFor(listedInPicker("Documents"))).click();
}

export async function openFolderInPicker(
  session: Session,
  folders: readonly string[],
): Promise<void> {
  await openSharedDocuments(session);
  for (const folder of folders) {
    await (await session.waitFor(listedInPicker(folder))).click();
  }
}
