import { readdir, readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";

import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { callCommand } from "./app-command.ts";
import { openLibraryPage, useAppSession } from "./app-session.ts";
import { type FinishedTest, hasFailed } from "./failed-screen.ts";
import { LEFT_OPEN_TIMEOUT_MS, warmUpFilesPicker } from "./files-picker.ts";
import { tapWithFinger, tapWithFingerIfShown } from "./ios-finger-tap.ts";
import {
  appContainer,
  clearClipboard,
  copiedPng,
  copyNewBookInto,
  onMyDeviceFolder,
  onMyIphoneOmnileaf,
  relaunchOnSimulator,
} from "./ios-app-data.ts";
import {
  cancelInFiles,
  closeAnySystemSheet,
  closeShareSheet,
  copyFromShareSheet,
  filesAsksForAPlace,
  isFilesShown,
  isShareSheetShown,
  saveInFiles,
  shareSheetOpens,
} from "./ios-system-sheets.ts";
import { readPng } from "./png.ts";
import {
  type Locator,
  pollUntil,
  type Session,
  untilScriptAnswers,
  xpath,
} from "./webdriver.ts";

const SCAN_TIMEOUT_MS = 60_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const MENU_OPENS_TIMEOUT_MS = 2_000;
const TEST_TIMEOUT_MS = 220_000;

const SERIES = "Panel Series";
const PANEL = `${SERIES} Chapter 1 p1.png`;
const PNG = /\.png$/u;

const SERIES_TITLE = xpath(`//main//*[normalize-space()='${SERIES}']`);
const FIRST_BOOK = xpath("//ul[@aria-label='Books']//a");
const MORE = `document.querySelector("button[aria-label^='More for ']")`;
const SHOW_CONTROLS = `document.querySelector("button[aria-label='Show the controls']")`;
const HIDE_CONTROLS = xpath("//button[@aria-label='Hide the controls']");
const SAVE_A_PANEL = `[...document.querySelectorAll("[role=menuitem]")].find((item) => item.textContent.trim() === "Save a panel")`;
const MENU = xpath("//*[@role='menu']");
const inDialog = (name: string): Locator =>
  xpath(`//*[@role='dialog']//button[normalize-space()='${name}']`);
const REVIEW_CROP = inDialog("Review crop");
const SAVE = inDialog("Save image");
const SHARE = inDialog("Share image");

const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;
const LEAVE_THE_READER = `const isReading = location.pathname.startsWith("/read/");
if (isReading) { history.back(); }
return !isReading;`;
const ON_A_SERIES_PAGE = "return location.pathname.startsWith('/series/');";
const PAGE_DRAWN = `return [...document.querySelectorAll("main img[alt='Page 1']")].some((page) => page.complete && page.naturalWidth > 0);`;
const PREVIEWED_BYTES = `const image = document.querySelector("[role=dialog] img[alt='Selected panel']");
if (image === null || !image.complete || image.naturalWidth === 0) { throw new Error("the preview is not drawn"); }
return image.src.replace("data:image/png;base64,", "");`;
const IS_SAVED = `return document.querySelector("[role=dialog]") === null && [...document.querySelectorAll("[data-sonner-toast]")].some((notice) => notice.textContent.includes("Image saved."));`;
const SAYS = `return [...document.querySelectorAll("[role=dialog] [role=status]")].map((status) => status.textContent.trim()).join("");`;
const EXPIRED = "The preview expired. Review the crop again.";

async function setScreenshotMode(
  session: Session,
  isOn: boolean,
): Promise<void> {
  await callCommand(session, "set_screenshot_mode", { on: isOn });
}

/** Only a hand-over that is still under way answers busy. */
async function nothingIsHandedOver(
  session: Session,
): Promise<true | undefined> {
  const outcome = await callCommand<string>(session, "share_panel_export", {
    token: "",
  });
  return outcome === "busy" ? undefined : true;
}

async function goBackOutOfTheReader(session: Session): Promise<void> {
  await pollUntil(
    async () => {
      const hasLeft = await untilScriptAnswers(() =>
        session.run(LEAVE_THE_READER),
      );
      return hasLeft === true ? true : undefined;
    },
    SYSTEM_TIMEOUT_MS,
    "out of the reader",
  );
}

async function endTheHandOver(session: Session): Promise<void> {
  await closeAnySystemSheet(session, LEFT_OPEN_TIMEOUT_MS);
  await session.pollOnPage(
    () => nothingIsHandedOver(session),
    SYSTEM_TIMEOUT_MS,
    "the end of the hand-over",
  );
}

/** A failed test can leave the app crashed, so it starts again for the next one, and every later spec starts from the library, so the reader is left whatever fails before. */
async function leaveTheReader(
  session: Session,
  test: FinishedTest,
): Promise<void> {
  try {
    await (hasFailed(test)
      ? session.relaunchApp(relaunchOnSimulator)
      : endTheHandOver(session));
  } finally {
    try {
      await setScreenshotMode(session, false);
    } finally {
      await goBackOutOfTheReader(session);
    }
  }
}

const appSession = useAppSession(leaveTheReader);

beforeAll(async () => {
  const home = await onMyIphoneOmnileaf();
  await rm(join(home, SERIES), { recursive: true, force: true });
  await copyNewBookInto(home, SERIES);
  await appSession().relaunchApp(relaunchOnSimulator);
  await appSession().run(SKIP_READER_GUIDES);
  await warmUpFilesPicker(appSession());
});

afterAll(async () => {
  await rm(join(await onMyIphoneOmnileaf(), SERIES), {
    recursive: true,
    force: true,
  });
});

async function press(button: Locator): Promise<void> {
  await (await appSession().waitFor(button)).click();
}

/** The reader hides its controls by itself a few seconds after they show, so each look shows them again before it taps More. */
async function openMore(): Promise<void> {
  await appSession().pollOnPage(
    async () => {
      if (await tapWithFingerIfShown(appSession(), SHOW_CONTROLS)) {
        await appSession().findWithin(HIDE_CONTROLS, MENU_OPENS_TIMEOUT_MS);
      }
      await tapWithFingerIfShown(appSession(), MORE);
      return appSession().findWithin(MENU, MENU_OPENS_TIMEOUT_MS);
    },
    SYSTEM_TIMEOUT_MS,
    "the reader's menu open",
  );
}

beforeEach(async () => {
  await openLibraryPage(appSession());
  await (await appSession().waitFor(SERIES_TITLE, SCAN_TIMEOUT_MS)).click();
  await appSession().waitUntil(ON_A_SERIES_PAGE, "the series page");
  await press(FIRST_BOOK);
  await appSession().waitUntil(PAGE_DRAWN, "the first page drawn");
  await openMore();
  await tapWithFinger(appSession(), SAVE_A_PANEL, "Save a panel in More");
  await press(REVIEW_CROP);
  await appSession().waitFor(SAVE, SYSTEM_TIMEOUT_MS);
});

async function previewedPng(): Promise<Buffer> {
  return Buffer.from(String(await appSession().run(PREVIEWED_BYTES)), "base64");
}

async function picturesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && PNG.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
}

async function handedOver(): Promise<string[]> {
  const caches = join(await appContainer(), "Library", "Caches");
  const pictures = await picturesIn(caches);
  return pictures.filter((picture) => picture.includes("/panels/"));
}

async function savedPanels(): Promise<string[]> {
  const places = [await onMyDeviceFolder(), await onMyIphoneOmnileaf()];
  const pictures = await Promise.all(places.map(picturesIn));
  return pictures.flat().filter((picture) => basename(picture) === PANEL);
}

async function expectNothingLeftHandedOver(): Promise<void> {
  await expect
    .poll(handedOver, {
      timeout: SYSTEM_TIMEOUT_MS,
      message: "the picture that was handed over",
    })
    .toEqual([]);
}

async function expectBackInTheCrop(saying = ""): Promise<void> {
  await appSession().waitFor(REVIEW_CROP, SYSTEM_TIMEOUT_MS);
  await expect
    .poll(() => untilScriptAnswers(() => appSession().run(SAYS)), {
      timeout: SYSTEM_TIMEOUT_MS,
      message: "what the crop says",
    })
    .toBe(saying);
}

test(
  "saves exactly the previewed bytes where Files says, and keeps no copy",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    for (const older of await savedPanels()) {
      await rm(older);
    }
    const shown = await previewedPng();

    await press(SAVE);
    await saveInFiles(appSession());
    await appSession().waitUntil(IS_SAVED, "the crop saved", SYSTEM_TIMEOUT_MS);

    const [saved = "", ...others] = await savedPanels();
    expect(others).toEqual([]);
    expect(await readFile(saved)).toEqual(shown);
    await expectNothingLeftHandedOver();
    await rm(saved);
  },
);

test(
  "goes back to the crop when Files is cancelled, and leaves no file",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const savedBefore = await savedPanels();

    await press(SAVE);
    await filesAsksForAPlace(appSession());
    expect((await handedOver()).map((file) => basename(file))).toEqual([PANEL]);
    await cancelInFiles(appSession());

    await expectBackInTheCrop();
    await expectNothingLeftHandedOver();
    expect(await savedPanels()).toEqual(savedBefore);
  },
);

test(
  "goes back to the crop when the share sheet is closed, and leaves no file",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await press(SHARE);
    await shareSheetOpens(appSession());
    expect((await handedOver()).map((file) => basename(file))).toEqual([PANEL]);
    await closeShareSheet(appSession());

    await expectBackInTheCrop();
    await expectNothingLeftHandedOver();
  },
);

test(
  "copies the previewed picture, which outlives the file it handed over",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await clearClipboard();
    const shown = await previewedPng();

    await press(SHARE);
    await shareSheetOpens(appSession());
    await copyFromShareSheet(appSession());

    await expectBackInTheCrop();
    await expectNothingLeftHandedOver();
    expect(readPng(await copiedPng())).toEqual(readPng(shown));
  },
);

test(
  "closes the share sheet once Screenshot mode turns on, and leaves no file",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    await press(SHARE);
    await shareSheetOpens(appSession());

    await setScreenshotMode(appSession(), true);

    await expect
      .poll(() => isShareSheetShown(appSession()), {
        timeout: SYSTEM_TIMEOUT_MS,
      })
      .toBe(false);
    await expectBackInTheCrop(EXPIRED);
    await expectNothingLeftHandedOver();
  },
);

test(
  "closes Files once Screenshot mode turns on, and leaves no file",
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const savedBefore = await savedPanels();
    await press(SAVE);
    await filesAsksForAPlace(appSession());

    await setScreenshotMode(appSession(), true);

    await expect
      .poll(() => isFilesShown(appSession()), { timeout: SYSTEM_TIMEOUT_MS })
      .toBe(false);
    await expectBackInTheCrop(EXPIRED);
    await expectNothingLeftHandedOver();
    expect(await savedPanels()).toEqual(savedBefore);
  },
);
