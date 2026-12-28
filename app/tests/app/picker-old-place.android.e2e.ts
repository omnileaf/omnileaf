import { randomUUID } from "node:crypto";

import { expect, test } from "vitest";

import { adbShell } from "./android-settings.ts";
import { describeOnEmulator, openLibraryPage } from "./app-session.ts";
import { backOutOfThePicker, listedInPicker } from "./documents-picker.ts";
import type { Session } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const PICKER_LISTS_TIMEOUT_MS = 30_000;
const SHARED_STORAGE = "/sdcard";

interface LinkedBefore {
  readonly name: string;
  readonly place: string;
}

/** Left to run on, since the command answers only once its picker is closed. */
function linking(linkedBefore: LinkedBefore): string {
  return `window.__TAURI_INTERNALS__.invoke("add_library_folder", ${JSON.stringify({ kept: "never", linkedBefore })});
    return true;`;
}

describeOnEmulator("the picker Link opens", (appSession) => {
  async function opensIn(
    session: Session,
    linkedBefore: LinkedBefore,
    listed: string,
  ): Promise<void> {
    await openLibraryPage(session);
    await session.run(linking(linkedBefore));
    try {
      const shown = await session.inNativeContext(() =>
        session.findWithin(listedInPicker(listed), PICKER_LISTS_TIMEOUT_MS),
      );
      expect(shown, `${listed} listed in the picker`).toBeDefined();
    } finally {
      await backOutOfThePicker(session);
    }
  }

  test(
    "starts in the folder that was linked, or the nearest one above it that is still there",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      const id = randomUUID().slice(0, 8);
      const top = `Shelf ${id}`;
      const below = `Attic ${id}`;
      const inTop = `Top ${id}`;
      const inBelow = `Below ${id}`;
      const path = `${SHARED_STORAGE}/${top}`;
      await adbShell("mkdir", "-p", `'${path}/${inTop}'`);
      await adbShell("mkdir", "-p", `'${path}/${below}/${inBelow}'`);
      try {
        await opensIn(
          session,
          { name: top, place: "Internal shared storage" },
          inTop,
        );
        await opensIn(
          session,
          { name: below, place: `Internal storage › ${top}` },
          inBelow,
        );
        await opensIn(
          session,
          { name: "Gone", place: `Internal storage › ${top} › Also gone` },
          inTop,
        );
      } finally {
        await adbShell("rm", "-rf", `'${path}'`);
      }
    },
  );
});
