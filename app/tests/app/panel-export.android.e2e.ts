import { createHash } from "node:crypto";

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
} from "vitest";

import {
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
  adbFile,
  adbShell,
} from "./android-settings.ts";
import { describeOnEmulator } from "./app-session.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import {
  backOutOfThePicker,
  listedInPicker,
  openFolderInPicker,
  saveInPicker,
} from "./documents-picker.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import { pollUntil, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const PROMPT_OPENS_MS = 5_000;
const BACK_KEY = 4;
const HOME_KEY = 3;
const PIN = "1234";
const PANEL = "Omnileaf panel.png";
const SHARES = "cache/panel-share";
const SHARE_FOLDER =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const SHARE_SHEET =
  /mCurrentFocus=Window\{[^}]*(ResolverActivity|ChooserActivity)/u;

const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const MORE = xpath("//button[starts-with(@aria-label, 'More for ')]");
const SHOW_CONTROLS = xpath("//button[@aria-label='Show the controls']");
const SAVE_A_PANEL = xpath(
  "//*[normalize-space()='Save a panel'][self::button or @role='menuitem']",
);
const REVIEW_CROP = xpath("//button[normalize-space()='Review crop']");
const SAVE = xpath("//*[@role='dialog']//button[normalize-space()='Save']");
const SHARE = xpath("//*[@role='dialog']//button[normalize-space()='Share']");
const CROPPING = xpath(
  "//*[@role='dialog']//h2[normalize-space()='Save a panel']",
);
const DONE = xpath("//button[normalize-space()='Done']");
const PIN_ENTRY = xpath(
  "//*[@resource-id='com.android.systemui:id/lockPassword' or @resource-id='com.android.systemui:id/key_enter']",
);
const UNLOCK = xpath("//android.widget.Button[@text='Unlock']");
const APP_STOPPED = /mResumed=false mStopped=true/u;
const OVERWRITE = xpath("//*[@resource-id='android:id/button1'][@text='OK']");
const SAVE_BUTTON = xpath(
  "//*[@resource-id='android:id/button1'][@text='SAVE' or @text='Save']",
);

const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;
const IN_THE_READER = "return location.pathname.startsWith('/read/');";
const PAGE_DRAWN = `return [...document.querySelectorAll("main img[alt='Page 1']")].some((page) => page.complete && page.naturalWidth > 0);`;
const NO_DIALOG = "return document.querySelector('[role=dialog]') === null;";
const PREVIEWED_BYTES = `const image = document.querySelector("[role=dialog] img[alt='Selected panel']");
if (image === null || !image.complete || image.naturalWidth === 0) { throw new Error("the preview is not drawn"); }
return image.src.replace("data:image/png;base64,", "");`;

const digest = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");
const says = (words: string): string =>
  `return [...document.querySelectorAll("[role=dialog] [role=status]")].some((status) => status.textContent.trim() === ${JSON.stringify(words)});`;
const asksFor = (command: string, args: object): string =>
  `return window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then((answer) => JSON.stringify(answer ?? null));`;

describeOnEmulator("saving and sharing a panel", (appSession) => {
  const folders: DocumentsFixture[] = [];

  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    await appSession().run(SKIP_READER_GUIDES);
  });

  beforeEach(async () => {
    await (await appSession().waitFor(FIRST_SERIES_COVER)).click();
    await (await appSession().waitFor(FIRST_BOOK)).click();
    await appSession().waitUntil(IN_THE_READER, "the reader");
    await appSession().waitUntil(PAGE_DRAWN, "the first page drawn");
  });

  afterEach(async () => {
    await call("set_screenshot_mode", { on: false });
    await pollUntil(
      async () => {
        if ((await appSession().run(IN_THE_READER)) !== true) {
          return true;
        }
        await pressKey(BACK_KEY);
        return undefined;
      },
      SYSTEM_TIMEOUT_MS,
      "out of the reader",
    );
  });

  afterAll(async () => {
    for (const folder of folders) {
      await folder.remove();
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

  async function reviewACrop(): Promise<Buffer> {
    const reveal = await appSession().findWithin(SHOW_CONTROLS, 0);
    await reveal?.click();
    await (await appSession().waitFor(MORE)).click();
    await (await appSession().waitFor(SAVE_A_PANEL)).click();
    await (await appSession().waitFor(REVIEW_CROP)).click();
    await appSession().waitFor(SAVE);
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

  test(
    "saves exactly the previewed bytes where the picker says, and nothing else",
    async () => {
      const folder = await newFolder();
      const previewed = await reviewACrop();

      await press(SAVE);
      await saveInPicker(appSession(), folder.name);
      await appSession().waitUntil(says("Image saved."), "the crop saved");

      expect(await filesIn(folder)).toEqual([PANEL]);
      expect(await adbFile(`${folder.path}/${PANEL}`)).toEqual(previewed);
      expect(await shares()).toEqual([]);
      await press(DONE);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "returns to the crop when the picker is left",
    async () => {
      await reviewACrop();

      await press(SAVE);
      await backOutOfThePicker(appSession());

      const cropping = await appSession().waitFor(CROPPING);
      expect(await cropping.text()).toBe("Save a panel");
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "leaves a file the reader taps in the picker as it is",
    async () => {
      const folder = await newFolder();
      await adbShell(`echo another file > '${folder.path}/${PANEL}'`);
      const other = await adbFile(`${folder.path}/${PANEL}`);
      await reviewACrop();

      await press(SAVE);
      await appSession().inNativeContext(async () => {
        await openFolderInPicker(appSession(), folder.name);
        await (await appSession().waitFor(listedInPicker(PANEL))).click();
        await (await appSession().waitFor(SAVE_BUTTON)).click();
        await (await appSession().waitFor(OVERWRITE)).click();
      });

      await appSession().waitUntil(
        says("A file with that name is already there. Choose another name."),
        "the taken name told",
      );
      expect(await filesIn(folder)).toEqual([PANEL]);
      expect(await adbFile(`${folder.path}/${PANEL}`)).toEqual(other);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "writes nothing once Screenshot mode turns on behind the picker",
    async () => {
      const folder = await newFolder();
      await reviewACrop();
      await press(SAVE);
      await call("set_screenshot_mode", { on: true });

      await saveInPicker(appSession(), folder.name);

      await appSession().waitUntil(
        says("The preview expired. Review the crop again."),
        "the crop taken back",
      );
      expect(await filesIn(folder)).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "gives each share a link of its own that no other share can reach",
    async () => {
      const first = await reviewACrop();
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
      const second = Buffer.from(
        String(await appSession().run(PREVIEWED_BYTES)),
        "base64",
      );
      await press(SHARE);
      await shareSheetOpens();

      const open = await shares();

      expect(open).toHaveLength(2);
      expect(open.every((share) => SHARE_FOLDER.test(share))).toBe(true);
      const secondShare = open.find((share) => share !== firstShare) ?? "";
      expect(second).not.toEqual(first);
      expect(await sharedDigest(firstShare)).toBe(digest(first));
      expect(await sharedDigest(secondShare)).toBe(digest(second));
      const link = `content://${ANDROID_TEST_APP_ID}.fileprovider/my_cache_images/panel-share/${firstShare}/${encodeURIComponent(PANEL)}`;
      await expect(
        adbShell(`content read --uri '${link}' 2>&1`),
      ).resolves.toMatch(/Permission Denial|SecurityException/u);
      await pressKey(BACK_KEY);
      await appSession().waitFor(CROPPING);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "takes the preview back when the lock covers the app",
    async () => {
      const answerThePin = async (): Promise<void> => {
        await appSession().inNativeContext(() =>
          appSession().waitFor(PIN_ENTRY, SYSTEM_TIMEOUT_MS),
        );
        await adbShell("input", "text", PIN);
        await adbShell("input", "keyevent", "ENTER");
      };
      const hadNoLockScreen =
        (await adbShell("locksettings", "get-disabled")) === "true";
      await adbShell("locksettings", "set-pin", PIN);
      try {
        await appSession().run(
          `void window.__TAURI_INTERNALS__.invoke("turn_app_lock_on", { promptTitle: "Lock" }); return true;`,
        );
        await answerThePin();
        await pollUntil(
          async () =>
            ((await call("app_lock", {})) as { isOn: boolean }).isOn
              ? true
              : undefined,
          SYSTEM_TIMEOUT_MS,
          "app lock on",
        );
        await call("choose_lock_after", { lockAfter: "immediately" });
        await reviewACrop();

        await pressKey(HOME_KEY);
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
        await adbShell("am", "start", "-W", "-n", ANDROID_TEST_MAIN_COMPONENT);
        await appSession().waitUntil(NO_DIALOG, "the preview gone");
        await appSession().inNativeContext(async () => {
          const unlock = await appSession().findWithin(UNLOCK, PROMPT_OPENS_MS);
          await unlock?.click();
        });
        await answerThePin();

        expect(await appSession().run(IN_THE_READER)).toBe(true);
      } finally {
        await call("turn_app_lock_off", {});
        await adbShell("locksettings", "clear", "--old", PIN);
        if (hadNoLockScreen) {
          await adbShell("locksettings", "set-disabled", "true");
        }
      }
    },
    TEST_TIMEOUT_MS,
  );
});
