import { createHash, randomUUID } from "node:crypto";
import { basename, dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, beforeAll, expect, onTestFinished, test } from "vitest";

import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbFile,
  adbShell,
} from "./android-settings.ts";
import { answerThePhonesPin, unlockTheApp, withAppLock } from "./app-lock.ts";
import { restartAppAsAndroidWould } from "./app-in-background.ts";
import { freezeState, isFrozen, wasReadLately } from "./app-freeze.ts";
import { describeOnEmulator, openLibraryPage } from "./app-session.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  backOutOfThePicker,
  listedInPicker,
  openFolderInPicker,
  saveInPicker,
  saveInRoot,
  saveOverInPicker,
} from "./documents-picker.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { openFromTheLauncher } from "./icon-action-intent.ts";
import { pushFlatPage, pushNoisyPage } from "./made-pages.ts";
import { isPageCovered, waitForAppFocus } from "./recents.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import {
  CLOUD,
  copyFrom,
  putInMood,
  removeFrom,
  showTheClouds,
} from "./test-cloud.ts";
import {
  type Locator,
  pollUntil,
  untilScriptAnswers,
  xpath,
} from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const SHARE_LIFETIME_S = 300;
const SYSTEM_TIMEOUT_MS = 30_000;
const BACK_KEY = 4;
const HOME_KEY = 3;
const PLAIN_PANEL = "Omnileaf panel.png";
const PANEL = "Sample Series 01 Volume 1 p1.png";
const SHARES = "cache/panel-share";
const SHARE_FOLDER =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const SHARE_SHEET =
  /mCurrentFocus=Window\{[^}]*(ResolverActivity|ChooserActivity)/u;

const OPEN_SHARE_SHEET =
  /Hist\s+#\d+: ActivityRecord\{[^}]*(ResolverActivity|ChooserActivity)/u;

const LARGE_SERIES = "Sample Series 90";
const LARGE_PANEL = `${LARGE_SERIES} Volume 1 p1.png`;
const LARGE_PAGE = { width: 2600, height: 3400 };
const HUGE_SERIES = "Sample Series 91";
/** More than the webview of a small phone draws at its own size. */
const HUGE_PAGE = { width: 5000, height: 7500 };
const CLOUD_SERIES = "Sample Series 92";
const CLOUD_PANEL = `${CLOUD_SERIES} Volume 1 p1.png`;
const CLOUD_PAGE = { width: 300, height: 450 };
/** Longer than the app takes to write down a name it is given. */
const NAME_NOTED_MS = 1_000;
const PNG_WIDTH_AT = 16;
/** How much of the page is chosen across when Save a panel opens. */
const CHOSEN_FIRST = 3 / 4;
const coverOf = (series: string): Locator =>
  xpath(`//ul[@aria-label='Series']//a[.//*[normalize-space()='${series}']]`);
const LARGE_COVER = coverOf(LARGE_SERIES);
const LIBRARY_PAGE = xpath("//main");
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const MORE = xpath("//button[starts-with(@aria-label, 'More for ')]");
const SHOW_CONTROLS = xpath("//button[@aria-label='Show the controls']");
const SAVE_A_PANEL = xpath(
  "//*[normalize-space()='Save a panel'][self::button or @role='menuitem']",
);
const READING_SETTINGS = xpath(
  "//button[@aria-label='Reading settings'][not(@disabled)]",
);
const ROTATE = xpath("//button[normalize-space()='Rotate']");
const REVIEW_CROP = xpath("//button[normalize-space()='Review crop']");
const SAVE = xpath(
  "//*[@role='dialog']//button[normalize-space()='Save image']",
);
const SHARE = xpath(
  "//*[@role='dialog']//button[normalize-space()='Share image']",
);
const CROPPING = xpath(
  "//*[@role='dialog']//h2[normalize-space()='Save a panel']",
);
const RECEIVING_PACKAGE = "com.android.messaging";
const RECEIVING_APP = xpath("//*[@text='Messaging']");
const SECOND_PACKAGE = "com.android.settings";
const SCREEN_OFF = /mWakefulness=(Asleep|Dozing)/u;
const PHONE_UNLOCKED = /deviceLocked=0/u;
const ONE_MINUTE_MS = 60_000;
const FREEZES_WITHIN_MS = 60_000;
const APP_STOPPED = /mResumed=false mStopped=true/u;
const SAVE_BUTTON = xpath(
  "//*[@resource-id='android:id/button1'][@text='SAVE' or @text='Save']",
);

const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;
const SHOWN_SERIES = "return location.pathname.split('/')[2];";
const IN_THE_READER = "return location.pathname.startsWith('/read/');";
const PAGE_DRAWN = `return [...document.querySelectorAll("main img[alt='Page 1']")].some((page) => page.complete && page.naturalWidth > 0);`;
const NO_DIALOG = "return document.querySelector('[role=dialog]') === null;";
const PREVIEWED_BYTES = `const image = document.querySelector("[role=dialog] img[alt='Selected panel']");
if (image === null || !image.complete || image.naturalWidth === 0) { throw new Error("the preview is not drawn"); }
return image.src.replace("data:image/png;base64,", "");`;
/** Keeps the previewed picture to hold the next one against. */
const KEEP_PREVIEW = `window.keptPreview = document.querySelector("[role=dialog] img[alt='Selected panel']").src;
return true;`;
const PAGE_TURNED = `return getComputedStyle(document.querySelector("[data-reader-preview] img[alt='Page 1']")).rotate === "90deg";`;
/** Draws the kept picture turned clockwise and counts the pixels of the previewed one that differ from it. */
const PIXELS_UNLIKE_KEPT_TURNED = `const shown = document.querySelector("[role=dialog] img[alt='Selected panel']");
const kept = new Image();
kept.src = window.keptPreview;
return kept.decode().then(() => {
  if (shown.naturalWidth !== kept.naturalHeight || shown.naturalHeight !== kept.naturalWidth) {
    return "a picture of another shape";
  }
  const pixels = (draw) => {
    const canvas = new OffscreenCanvas(shown.naturalWidth, shown.naturalHeight);
    const context = canvas.getContext("2d");
    draw(context);
    return new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
  };
  const wanted = pixels((context) => {
    context.setTransform(0, 1, -1, 0, kept.naturalHeight, 0);
    context.drawImage(kept, 0, 0);
  });
  const drawn = pixels((context) => context.drawImage(shown, 0, 0));
  return drawn.filter((pixel, index) => pixel !== wanted[index]).length;
});`;

const SAVED_NOTICE = `[...document.querySelectorAll("[data-sonner-toast]")].some((notice) => notice.textContent.includes("Image saved."))`;
const IS_SAVED = `return document.querySelector("[role=dialog]") === null && ${SAVED_NOTICE};`;
const IS_SETTLED = `return ${SAVED_NOTICE} || [...document.querySelectorAll("[role=dialog] [role=status]")].some((status) => status.textContent.trim() !== "");`;
/** The page is shown again as the picker closes, a moment before the write starts, so the first delays may be too short for this device. */
const MODE_DELAYS_MS = [100, 200, 300, 400, 600, 800];
const screenshotModeAfterReturning = (delayMs: number): string =>
  `document.addEventListener("visibilitychange", function turnOn() {
    if (document.visibilityState !== "visible") { return; }
    document.removeEventListener("visibilitychange", turnOn);
    setTimeout(() => { window.__TAURI_INTERNALS__.invoke("set_screenshot_mode", { on: true }); }, ${String(delayMs)});
  });
  return true;`;
/** Says so as soon as the file holds something, and gives up after a while within what one device command may take. */
const watchForBytesIn = (file: string): string =>
  `end=$(($(date +%s) + 15)); while [ $(date +%s) -lt $end ]; do [ -s '${file}' ] && echo written && break; done; true`;
const linkTo = (share: string, panel = PANEL): string =>
  `content://${ANDROID_TEST_APP_ID}.panelshares/panels/${share}/${encodeURIComponent(panel)}`;
const digest = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");
const newIn = (
  now: readonly string[],
  before: ReadonlySet<string>,
): readonly string[] => now.filter((share) => !before.has(share));
const EXPIRED = "The preview expired. Review the crop again.";
const DEAF_TO_THE_LOCK = `const dispatch = window.dispatchEvent.bind(window);
window.dispatchEvent = (event) => event.type === "omnileaf-panel-export-revoked" || dispatch(event);
return true;`;
const says = (words: string): string =>
  `return [...document.querySelectorAll("[role=dialog] [role=status]")].some((status) => status.textContent.trim() === ${JSON.stringify(words)});`;
const asksFor = (command: string, args: object): string =>
  `return window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then((answer) => JSON.stringify(answer ?? null));`;

describeOnEmulator("saving and sharing a panel", (appSession) => {
  const folders: DocumentsFixture[] = [];

  let library = "";

  useSampleLibraryFromFiles(appSession, (folder) => {
    library = folder;
    return pushNoisyPage(
      `${library}/${LARGE_SERIES}/${LARGE_SERIES} v01`,
      LARGE_PAGE,
    );
  });

  beforeAll(async () => {
    await appSession().run(SKIP_READER_GUIDES);
  });

  /** Opens the first book of a series, and answers with that series. */
  async function read(cover: typeof FIRST_SERIES_COVER): Promise<string> {
    await (await appSession().waitFor(cover)).click();
    const book = await appSession().waitFor(FIRST_BOOK);
    const series = String(await appSession().run(SHOWN_SERIES));
    await book.click();
    await appSession().waitUntil(IN_THE_READER, "the reader");
    await appSession().waitUntil(PAGE_DRAWN, "the first page drawn");
    return series;
  }

  async function leaveTheReader(): Promise<void> {
    await call("set_screenshot_mode", { on: false });
    await pollUntil(
      async () => {
        const isReading = await untilScriptAnswers(() =>
          appSession().run(IN_THE_READER),
        );
        if (isReading === true) {
          await pressKey(BACK_KEY);
        }
        return isReading === false ? true : undefined;
      },
      SYSTEM_TIMEOUT_MS,
      "out of the reader",
    );
  }

  afterEach(async () => {
    try {
      for (const folder of [...folders]) {
        await folder.remove();
        folders.splice(folders.indexOf(folder), 1);
      }
    } finally {
      await leaveTheReader();
    }
  });

  async function newFolder(): Promise<DocumentsFixture> {
    const folder = await createDocumentsFixture("Omnileaf E2E");
    folders.push(folder);
    return folder;
  }

  async function pressKey(keycode: number): Promise<void> {
    await appSession().runMobileCommand("pressKey", { keycode });
  }

  async function call(command: string, args: object): Promise<unknown> {
    return JSON.parse(String(await appSession().run(asksFor(command, args))));
  }

  async function addedByAScan(): Promise<number> {
    const folders = (await call("rescan_library_folders", {})) as {
      outcome: { added: number };
    }[];
    return folders.reduce((sum, { outcome }) => sum + outcome.added, 0);
  }

  async function openReview(cover = FIRST_SERIES_COVER): Promise<void> {
    await read(cover);
    await reviewAPanel();
  }

  async function reviewAPanel(): Promise<void> {
    const reveal = await appSession().findWithin(SHOW_CONTROLS, 0);
    await reveal?.click();
    await press(MORE);
    await press(SAVE_A_PANEL);
    await press(REVIEW_CROP);
    await appSession().waitFor(SAVE, SYSTEM_TIMEOUT_MS);
  }

  async function previewed(): Promise<Buffer> {
    return Buffer.from(
      String(await appSession().run(PREVIEWED_BYTES)),
      "base64",
    );
  }

  async function press(button: typeof SAVE): Promise<void> {
    await (await appSession().waitFor(button)).click();
  }

  async function filesIn(folder: DocumentsFixture): Promise<string[]> {
    const names = await adbShell(`ls -A '${folder.path}'`);
    return names === "" ? [] : names.split(/\r?\n/u);
  }

  async function inTheApp(command: string): Promise<string> {
    return adbShell(`run-as ${ANDROID_TEST_APP_ID} sh -c "${command}"`);
  }

  async function shares(): Promise<string[]> {
    const names = await inTheApp(`ls ${SHARES} 2>/dev/null || true`);
    return names === "" ? [] : names.split(/\r?\n/u);
  }

  async function sharedDigest(share: string): Promise<string> {
    const answer = await inTheApp(`sha256sum '${SHARES}/${share}/${PANEL}'`);
    return answer.split(" ")[0] ?? "";
  }

  async function shareSheetOpens(): Promise<void> {
    await pollUntil(
      async () =>
        SHARE_SHEET.test(await adbShell("dumpsys", "window", "displays"))
          ? true
          : undefined,
      SYSTEM_TIMEOUT_MS,
      "the share sheet",
    );
  }

  /** Looks for the sheet in every task, since a sheet that is still open has no focus while the phone wakes. */
  async function shareSheetCloses(): Promise<void> {
    await pollUntil(
      async () =>
        OPEN_SHARE_SHEET.test(
          await adbShell("dumpsys", "activity", "activities"),
        )
          ? undefined
          : true,
      SYSTEM_TIMEOUT_MS,
      "the share sheet closed",
    );
  }

  /** Presses Share and answers with the share it made, once its sheet is open. */
  async function openShareSheet(): Promise<string> {
    const sharedBefore = new Set(await shares());
    await press(SHARE);
    await shareSheetOpens();
    const [share = ""] = newIn(await shares(), sharedBefore);
    return share;
  }

  async function shareIsGone(share: string): Promise<void> {
    await pollUntil(
      async () => ((await shares()).includes(share) ? undefined : true),
      SYSTEM_TIMEOUT_MS,
      "the share removed",
    );
  }

  test(
    "saves exactly the previewed bytes where the picker says, and nothing else",
    async () => {
      const folder = await newFolder();
      await openReview();
      const shown = await previewed();
      const sharedBefore = new Set(await shares());

      await press(SAVE);
      await saveInPicker(appSession(), folder.name);
      await appSession().waitUntil(IS_SAVED, "the crop saved");

      expect(await filesIn(folder)).toEqual([PANEL]);
      expect(await adbFile(`${folder.path}/${PANEL}`)).toEqual(shown);
      expect(newIn(await shares(), sharedBefore)).toEqual([]);
      expect(await appSession().run(IN_THE_READER)).toBe(true);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "saves a panel at the page's own size where the webview draws a page smaller",
    async () => {
      const folder = await newFolder();
      const series = `${library}/${HUGE_SERIES}`;
      try {
        await pushFlatPage(`${series}/${HUGE_SERIES} v01`, HUGE_PAGE);
        await call("rescan_library_folders", {});
        await openLibraryPage(appSession());
        await openReview(coverOf(HUGE_SERIES));

        await press(SAVE);
        await saveInPicker(appSession(), folder.name);
        await appSession().waitUntil(IS_SAVED, "the crop saved");

        const saved = await adbFile(
          `${folder.path}/${HUGE_SERIES} Volume 1 p1.png`,
        );
        expect(saved.readUInt32BE(PNG_WIDTH_AT) / HUGE_PAGE.width).toBeCloseTo(
          CHOSEN_FIRST,
          2,
        );
      } finally {
        await leaveTheReader();
        await adbShell(`rm -rf '${series}'`);
        await call("rescan_library_folders", {});
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "adds no book to the Library for panels saved into its folder",
    async () => {
      const saved = [PANEL, `Second ${PANEL}`].map(
        (name) => `${library}/${name}`,
      );
      const [first = "", second = ""] = saved;
      try {
        await openReview();
        await press(SAVE);
        await saveInPicker(
          appSession(),
          basename(dirname(library)),
          basename(library),
        );
        await appSession().waitUntil(IS_SAVED, "the crop saved");
        expect(await adbShell(`ls '${first}'`)).toBe(first);
        expect(await addedByAScan()).toBe(0);

        await adbShell(`cp '${first}' '${second}'`);

        expect(await addedByAScan()).toBe(1);
      } finally {
        await adbShell(`rm -f '${first}' '${second}'`);
        await call("rescan_library_folders", {});
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "adds no book to the Library for a panel whose name comes after it is saved",
    async () => {
      const series = `${library}/${CLOUD_SERIES}`;
      const copied = `${library}/${CLOUD_PANEL}`;
      await showTheClouds(true);
      try {
        await pushNoisyPage(`${series}/${CLOUD_SERIES} v01`, CLOUD_PAGE);
        expect(await addedByAScan()).toBe(1);
        await openLibraryPage(appSession());
        await openReview(coverOf(CLOUD_SERIES));
        await putInMood(CLOUD, "NAMES_LATE");
        await press(SAVE);
        await saveInRoot(appSession(), CLOUD.name);
        await appSession().waitUntil(IS_SAVED, "the crop saved");
        await delay(NAME_NOTED_MS);
        await copyFrom(CLOUD, CLOUD_PANEL, copied);

        expect(await addedByAScan()).toBe(0);
      } finally {
        await putInMood(CLOUD, "ANSWERS");
        await removeFrom(CLOUD, CLOUD_PANEL);
        await showTheClouds(false);
        await leaveTheReader();
        await adbShell(`rm -rf '${series}' '${copied}'`);
        await call("rescan_library_folders", {});
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "starts the picker in Pictures, wherever it was left",
    async () => {
      const elsewhere = await newFolder();
      const place = `/sdcard/Pictures/Omnileaf E2E ${randomUUID().slice(0, 8)}`;
      await adbShell("mkdir", "-p", `'${place}'`);
      try {
        await openReview();
        await press(SAVE);
        await saveInPicker(appSession(), elsewhere.name);
        await appSession().waitUntil(IS_SAVED, "the crop saved");
        await leaveTheReader();
        await openLibraryPage(appSession());
        await openReview();

        await press(SAVE);

        const shown = await appSession().inNativeContext(() =>
          appSession().findWithin(
            listedInPicker(basename(place)),
            SYSTEM_TIMEOUT_MS,
          ),
        );
        expect(shown, "the folder in Pictures listed").toBeDefined();
      } finally {
        await backOutOfThePicker(appSession());
        await adbShell("rmdir", `'${place}'`);
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "saves exactly the previewed bytes of a page the reader has turned",
    async () => {
      const folder = await newFolder();
      await openReview();
      const upright = await previewed();
      await appSession().run(KEEP_PREVIEW);
      await pressKey(BACK_KEY);
      await appSession().waitFor(CROPPING);
      await pressKey(BACK_KEY);
      await appSession().waitUntil(NO_DIALOG, "the crop closed");
      await press(READING_SETTINGS);
      await press(ROTATE);
      await appSession().waitUntil(PAGE_TURNED, "the page turned");
      await pressKey(BACK_KEY);
      await appSession().waitUntil(NO_DIALOG, "Reading settings closed");
      await reviewAPanel();
      const shown = await previewed();

      expect(await appSession().run(PIXELS_UNLIKE_KEPT_TURNED)).toBe(0);
      expect(shown).not.toEqual(upright);
      await press(SAVE);
      await saveInPicker(appSession(), folder.name);
      await appSession().waitUntil(IS_SAVED, "the crop saved");

      expect(await filesIn(folder)).toEqual([PANEL]);
      expect(await adbFile(`${folder.path}/${PANEL}`)).toEqual(shown);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "returns to the crop when the picker is left",
    async () => {
      await openReview();

      await press(SAVE);
      await backOutOfThePicker(appSession());

      const cropping = await appSession().waitFor(CROPPING);
      expect(await cropping.text()).toBe("Save a panel");
    },
    TEST_TIMEOUT_MS,
  );

  async function putFile(
    folder: DocumentsFixture,
    bytes: number,
  ): Promise<void> {
    await adbShell(
      `head -c ${String(bytes)} /dev/urandom > '${folder.path}/${PANEL}'`,
    );
  }

  for (const [size, difference] of [
    ["smaller", -1_000],
    ["larger", 1_000],
  ] as const) {
    test(
      `replaces a ${size} file the reader chooses in the picker`,
      async () => {
        const folder = await newFolder();
        await openReview();
        const shown = await previewed();
        await putFile(folder, shown.length + difference);

        await press(SAVE);
        await saveOverInPicker(appSession(), folder.name, PANEL);
        await appSession().waitUntil(IS_SAVED, "the crop saved");

        expect(await filesIn(folder)).toEqual([PANEL]);
        expect(await adbFile(`${folder.path}/${PANEL}`)).toEqual(shown);
      },
      TEST_TIMEOUT_MS,
    );
  }

  test(
    "keeps the file the reader chose once Screenshot mode turns on behind the picker",
    async () => {
      const folder = await newFolder();
      await putFile(folder, 1_000);
      const other = await adbFile(`${folder.path}/${PANEL}`);
      await openReview();

      await press(SAVE);
      await call("set_screenshot_mode", { on: true });
      await saveOverInPicker(appSession(), folder.name, PANEL);

      await appSession().waitUntil(says(EXPIRED), "the crop taken back");
      expect(await filesIn(folder)).toEqual([PANEL]);
      expect(await adbFile(`${folder.path}/${PANEL}`)).toEqual(other);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "writes nothing once Screenshot mode turns on behind the picker",
    async () => {
      const folder = await newFolder();
      await openReview();
      await press(SAVE);
      await call("set_screenshot_mode", { on: true });

      await saveInPicker(appSession(), folder.name);

      await appSession().waitUntil(says(EXPIRED), "the crop taken back");
      expect(await filesIn(folder)).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "stops and deletes a file it is already writing once Screenshot mode turns on",
    async () => {
      let outcome = "";
      for (const delayMs of MODE_DELAYS_MS) {
        const folder = await newFolder();
        const file = `${folder.path}/${LARGE_PANEL}`;
        await openReview(LARGE_COVER);
        await appSession().run(screenshotModeAfterReturning(delayMs));
        await press(SAVE);
        const written = await appSession().inNativeContext(async () => {
          await openFolderInPicker(appSession(), folder.name);
          const save = await appSession().waitFor(SAVE_BUTTON);
          const seen = adbShell(watchForBytesIn(file));
          await save.click();
          return seen;
        });
        await appSession().waitUntil(IS_SETTLED, "the save ended");

        const wasStopped = (await appSession().run(says(EXPIRED))) === true;
        outcome = `${wasStopped ? "stopped" : "not stopped"}, ${written || "never written"}`;
        expect(await filesIn(folder)).toEqual(wasStopped ? [] : [LARGE_PANEL]);
        if (outcome !== "stopped, never written") {
          break;
        }
        await leaveTheReader();
        await openLibraryPage(appSession());
      }

      expect(outcome).toBe("stopped, written");
    },
    2 * TEST_TIMEOUT_MS,
  );

  test(
    "gives each share a link of its own that no other share can reach",
    async () => {
      await openReview();
      const first = await previewed();
      await press(SHARE);
      await shareSheetOpens();
      const [firstShare = ""] = await shares();
      await pressKey(BACK_KEY);
      await appSession().waitFor(CROPPING);
      await (
        await appSession().waitFor(
          xpath("//button[@aria-label='Top left corner']"),
        )
      ).click();
      await appSession().run(
        `document.querySelector("[aria-label='Top left corner']").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true, cancelable: true })); return true;`,
      );
      await press(REVIEW_CROP);
      await appSession().waitFor(SHARE);
      const second = await previewed();
      await press(SHARE);
      await shareSheetOpens();

      const open = await shares();

      expect(open).toHaveLength(2);
      expect(open.every((share) => SHARE_FOLDER.test(share))).toBe(true);
      const secondShare = open.find((share) => share !== firstShare) ?? "";
      expect(second).not.toEqual(first);
      expect(await sharedDigest(firstShare)).toBe(digest(first));
      expect(await sharedDigest(secondShare)).toBe(digest(second));
      const link = linkTo(firstShare);
      await expect(
        adbShell(`content read --uri '${link}' 2>&1`),
      ).resolves.toMatch(/Permission Denial|SecurityException/u);
      await pressKey(BACK_KEY);
      await appSession().waitFor(CROPPING);
    },
    TEST_TIMEOUT_MS,
  );

  async function listedSeries(): Promise<string[]> {
    const listing = await call("library_listing", {});
    const page = (await call("library_series", { after: null, listing })) as {
      series: { title: string }[];
    };
    return page.series.map((series) => series.title);
  }

  test(
    "lists no shared panel in the library once its folders are checked again",
    async () => {
      const before = await listedSeries();
      await openReview();
      const share = await openShareSheet();
      await pressKey(BACK_KEY);
      await appSession().waitFor(CROPPING);
      await leaveTheReader();
      expect(await shares()).toContain(share);

      await call("rescan_library_folders", {});

      expect(await listedSeries()).toEqual(before);
      expect(before).not.toContain("panel-share");
      await openLibraryPage(appSession());
      const library = await appSession().waitFor(LIBRARY_PAGE);
      expect(await library.text()).not.toContain("panel-share");
      expect(await shares()).toContain(share);
    },
    TEST_TIMEOUT_MS,
  );

  /** Reads a link as an app that was given it, which only the system's own root user can stand in for. */
  async function readLink(share: string, panel = PANEL): Promise<string> {
    const answer = await adbShell(
      `su 0 content read --uri '${linkTo(share, panel)}' 2>&1 | sha256sum`,
    );
    return answer.split(" ")[0] ?? "";
  }

  /** Dates a share as old as its lifetime, on the clock that counts from the phone's start. */
  async function endTheTimeOf(share: string): Promise<void> {
    const started = await pollUntil(
      async () => {
        const upFor = Number.parseFloat(await adbShell("cat", "/proc/uptime"));
        return upFor > SHARE_LIFETIME_S
          ? Math.floor(upFor - SHARE_LIFETIME_S)
          : undefined;
      },
      SHARE_LIFETIME_S * 1000,
      "the phone to be on for as long as a share lasts",
    );
    await inTheApp(`touch -d @${String(started)} '${SHARES}/${share}'`);
  }

  test(
    "refuses a share's link once its time is up, before and after the app is back",
    async () => {
      await openReview();
      const shown = await previewed();
      const share = await openShareSheet();
      expect(await readLink(share)).toBe(digest(shown));

      await endTheTimeOf(share);

      expect(await readLink(share)).not.toBe(digest(shown));
      expect(await sharedDigest(share)).toBe(digest(shown));
      await pressKey(BACK_KEY);
      await shareIsGone(share);
      await appSession().waitFor(CROPPING);
    },
    2 * TEST_TIMEOUT_MS,
  );

  async function appStops(): Promise<void> {
    await pollUntil(
      async () =>
        APP_STOPPED.test(
          await adbShell("dumpsys", "activity", ANDROID_TEST_APP_ID),
        )
          ? true
          : undefined,
      SYSTEM_TIMEOUT_MS,
      "the app stopped",
    );
  }

  /** Leaves the app and comes back to it locked, then unlocks it. */
  async function lockAndUnlock(): Promise<void> {
    await pressKey(HOME_KEY);
    await appStops();
    await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
    await unlockTheApp(appSession());
  }

  function whileLockedAtOnce(use: () => Promise<void>): Promise<void> {
    return withAppLock(appSession(), "immediately", use);
  }

  async function turnTheScreenOff(): Promise<void> {
    await adbShell("input", "keyevent", "SLEEP");
    await pollUntil(
      async () =>
        SCREEN_OFF.test(await adbShell("dumpsys", "power")) ? true : undefined,
      SYSTEM_TIMEOUT_MS,
      "the screen off",
    );
  }

  /** Unlike Home and Recents, this leaves a share sheet open when it sits in the app's own task. */
  async function turnTheScreenOffAndOn(): Promise<void> {
    await turnTheScreenOff();
    await appStops();
    await unlockThePhone();
  }

  async function unlockThePhone(): Promise<void> {
    await adbShell("input", "keyevent", "WAKEUP");
    await answerThePhonesPin(appSession());
    await pollUntil(
      async () =>
        PHONE_UNLOCKED.test(await adbShell("dumpsys", "trust"))
          ? true
          : undefined,
      SYSTEM_TIMEOUT_MS,
      "the phone unlocked",
    );
  }

  function appProcesses(): Promise<string> {
    return adbShell("dumpsys", "activity", "processes", ANDROID_TEST_APP_ID);
  }

  /** Keeps the session off the app's page, which answers nothing while the app is frozen, until the app is back and asks for the PIN. */
  async function awayFromThePage(steps: () => Promise<void>): Promise<void> {
    const comeBack = async (): Promise<void> => {
      await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
      await unlockTheApp(appSession());
    };
    await appSession().inNativeContext(async () => {
      try {
        await steps();
      } catch (error) {
        await comeBack().catch(() => undefined);
        throw error;
      }
      await comeBack();
    });
  }

  /** Android freezes an app 10 seconds after a second one took its place, unless another one read from it lately, and thaws it as the screen goes off if it was the last one used. */
  async function putThePhoneDownWhileFrozen(): Promise<void> {
    await adbShell("am", "start", "-W", "-a", "android.settings.SETTINGS");
    await comesToTheFront(SECOND_PACKAGE);
    let processes = "";
    await pollUntil(
      async () => {
        processes = await appProcesses();
        return wasReadLately(processes) ? undefined : true;
      },
      SYSTEM_TIMEOUT_MS,
      "the app free to be frozen",
      () => freezeState(processes),
    );
    await pressKey(HOME_KEY);
    await pollUntil(
      async () => {
        await appSession().stayOpen();
        processes = await appProcesses();
        return isFrozen(processes) ? true : undefined;
      },
      FREEZES_WITHIN_MS,
      "the app frozen",
      () => freezeState(processes),
    );
    await turnTheScreenOff();
  }

  /** The app hears of a screen going off a moment after it does. */
  async function linkEnds(share: string, shown: string): Promise<void> {
    await pollUntil(
      async () => ((await readLink(share)) === shown ? undefined : true),
      SYSTEM_TIMEOUT_MS,
      "the link refused",
    );
  }

  async function comesToTheFront(app: string): Promise<void> {
    const focused = new RegExp(
      String.raw`mFocusedApp=ActivityRecord\{[^}]*${RegExp.escape(app)}/`,
      "u",
    );
    await pollUntil(
      async () =>
        focused.test(await adbShell("dumpsys", "window", "displays"))
          ? true
          : undefined,
      SYSTEM_TIMEOUT_MS,
      `${app} in front`,
    );
  }

  test(
    "leaves no share sheet open and no share to read once the app locks",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        expect(await readLink(share)).toBe(shown);

        await turnTheScreenOffAndOn();

        await shareSheetCloses();
        await unlockTheApp(appSession());
        expect(await readLink(share)).not.toBe(shown);
        expect(await shares()).not.toContain(share);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "lets the chosen app read a share for as long as the app is not locked",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await chooseTheReceivingApp();
        await pressKey(HOME_KEY);
        await appStops();
        expect(await readLink(share)).toBe(shown);
        await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
        await appSession().waitFor(CROPPING);
        expect(await readLink(share)).toBe(shown);

        await pressKey(HOME_KEY);
        await appStops();

        expect(await readLink(share)).not.toBe(shown);
        await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
        await unlockTheApp(appSession());
        expect(await shares()).not.toContain(share);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "asks for the PIN and ends the share once the share sheet is left for the home screen with no app chosen",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        expect(await readLink(share)).toBe(shown);

        await pressKey(HOME_KEY);
        await appStops();
        await openFromTheLauncher();

        await unlockTheApp(appSession());
        expect(await readLink(share)).not.toBe(shown);
        expect(await shares()).not.toContain(share);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "ends a share once the screen goes off after the app was left for the chosen one",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await chooseTheReceivingApp();
        await pressKey(HOME_KEY);
        await appStops();
        expect(await readLink(share)).toBe(shown);

        await turnTheScreenOffAndOn();

        await linkEnds(share, shown);
        await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
        await unlockTheApp(appSession());
        expect(await shares()).not.toContain(share);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "refuses a share's link while the phone is locked, and opens it again once unlocked within the chosen delay",
    () =>
      withAppLock(appSession(), "fiveMinutes", async () => {
        await openReview();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await chooseTheReceivingApp();
        await turnTheScreenOff();
        await appStops();

        const whileDark = await readLink(share);
        await adbShell("input", "keyevent", "WAKEUP");
        const whileLocked = await readLink(share);
        await unlockThePhone();

        expect([whileDark, whileLocked]).not.toContain(shown);
        expect(await readLink(share)).toBe(shown);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "counts the time away from when the app was left once it hears only later that the phone was put down",
    () =>
      withAppLock(appSession(), "oneMinute", async () => {
        await openReview();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await chooseTheReceivingApp();
        await awayFromThePage(async () => {
          await putThePhoneDownWhileFrozen();
          await delay(ONE_MINUTE_MS / 2);
          await appSession().stayOpen();
          await delay(ONE_MINUTE_MS / 2);
          expect(isFrozen(await appProcesses())).toBe(true);
          await unlockThePhone();

          await linkEnds(share, shown);
        });
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "asks for the PIN once the app hears on its return that the phone was put down",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();
        const share = await openShareSheet();
        await chooseTheReceivingApp();
        await awayFromThePage(async () => {
          await putThePhoneDownWhileFrozen();
          expect(isFrozen(await appProcesses())).toBe(true);
          await unlockThePhone();
        });
        expect(await shares()).not.toContain(share);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "lets the chosen app read a share after the phone is unlocked again within the chosen delay",
    () =>
      withAppLock(appSession(), "fiveMinutes", async () => {
        await openReview();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await chooseTheReceivingApp();
        await pressKey(HOME_KEY);
        await appStops();

        await turnTheScreenOffAndOn();

        expect(await readLink(share)).toBe(shown);
        await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
        await appSession().waitFor(CROPPING);
        expect(await readLink(share)).toBe(shown);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "covers the page behind the share sheet while app lock is on, until the sheet closes",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();
        await openShareSheet();
        expect(await isPageCovered()).toBe(true);

        await pressKey(BACK_KEY);
        await shareSheetCloses();
        await waitForAppFocus(true);

        expect(await isPageCovered()).toBe(false);
        await appSession().waitFor(CROPPING);
      }),
    TEST_TIMEOUT_MS,
  );

  async function markAsAdult(
    series: string,
    isMarkedAdult: boolean,
  ): Promise<void> {
    const unchanged = { title: null, people: null, tags: null, summary: null };
    await call("edit_series_details", {
      series,
      edits: { ...unchanged, isMarkedAdult },
    });
  }

  /** Reads the first book while the library blurs 18+ series, and leaves its series unmarked. */
  async function whileBlurringAdultSeries(
    use: (series: string) => Promise<void>,
  ): Promise<void> {
    const before = (await call("library_adult_content", {})) as object;
    await call("set_library_adult_content", {
      content: { ...before, treatment: "blur" },
    });
    const series = await read(FIRST_SERIES_COVER);
    try {
      await use(series);
    } finally {
      await markAsAdult(series, false);
      await call("set_library_adult_content", { content: before });
    }
  }

  async function chooseTheReceivingApp(): Promise<void> {
    onTestFinished(async () => {
      await adbShell("am", "force-stop", RECEIVING_PACKAGE);
    });
    await appSession().inNativeContext(async () => {
      await (await appSession().waitFor(RECEIVING_APP)).click();
    });
    await comesToTheFront(RECEIVING_PACKAGE);
  }

  test(
    "saves and shares a panel of a book already blurred as 18+",
    () =>
      whileBlurringAdultSeries(async (series) => {
        const folder = await newFolder();
        await markAsAdult(series, true);
        await reviewAPanel();
        const saved = await previewed();

        await press(SAVE);
        await saveInPicker(appSession(), folder.name);
        await appSession().waitUntil(IS_SAVED, "the crop saved");
        expect(await filesIn(folder)).toEqual([PLAIN_PANEL]);
        expect(await adbFile(`${folder.path}/${PLAIN_PANEL}`)).toEqual(saved);
        await reviewAPanel();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await chooseTheReceivingApp();

        expect(await readLink(share, PLAIN_PANEL)).toBe(shown);
        await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
        await appSession().waitFor(CROPPING);
        expect(await readLink(share, PLAIN_PANEL)).toBe(shown);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "ends a share once its book becomes blurred as 18+",
    () =>
      whileBlurringAdultSeries(async (series) => {
        await reviewAPanel();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        expect(await readLink(share)).toBe(shown);

        await markAsAdult(series, true);

        await shareIsGone(share);
        expect(await readLink(share)).not.toBe(shown);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "ends a share from before Android ended the app once its book becomes blurred as 18+, and not before",
    () =>
      whileBlurringAdultSeries(async (series) => {
        await reviewAPanel();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await chooseTheReceivingApp();
        await restartAppAsAndroidWould(appSession());
        await markAsAdult(series, false);
        expect(await readLink(share)).toBe(shown);

        await markAsAdult(series, true);

        await shareIsGone(share);
        expect(await readLink(share)).not.toBe(shown);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "ends a share from a blurred book once the library leaves the book out",
    () =>
      whileBlurringAdultSeries(async (series) => {
        await markAsAdult(series, true);
        await reviewAPanel();
        const shown = digest(await previewed());
        const share = await openShareSheet();
        await markAsAdult(series, true);
        expect(await readLink(share, PLAIN_PANEL)).toBe(shown);
        const blurred = (await call("library_adult_content", {})) as object;

        await call("set_library_adult_content", {
          content: { ...blurred, treatment: "hide" },
        });

        await shareIsGone(share);
        expect(await readLink(share, PLAIN_PANEL)).not.toBe(shown);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "ends a share once Screenshot mode turns on",
    async () => {
      await openReview();
      const shown = digest(await previewed());
      const share = await openShareSheet();
      expect(await readLink(share)).toBe(shown);

      await call("set_screenshot_mode", { on: true });

      await shareIsGone(share);
      expect(await readLink(share)).not.toBe(shown);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "clears the preview from the page when the lock covers the app",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();

        await lockAndUnlock();

        await appSession().waitUntil(NO_DIALOG, "the preview gone");
        expect(await appSession().run(IN_THE_READER)).toBe(true);
      }),
    TEST_TIMEOUT_MS,
  );

  test(
    "takes the preview back in the core when the lock covers the app, whatever the page does",
    () =>
      whileLockedAtOnce(async () => {
        await openReview();
        await appSession().run(DEAF_TO_THE_LOCK);
        const sharedBefore = new Set(await shares());

        await lockAndUnlock();
        await press(SHARE);

        await appSession().waitUntil(says(EXPIRED), "the crop taken back");
        expect(newIn(await shares(), sharedBefore)).toEqual([]);
      }),
    TEST_TIMEOUT_MS,
  );
});
