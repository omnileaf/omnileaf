import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { clearTestApp } from "./cleared-app.ts";

const { adbShell, onPhysicalDevice } = vi.hoisted(() => ({
  adbShell: vi.fn<(...command: readonly string[]) => Promise<string>>(),
  onPhysicalDevice: vi.fn<() => boolean>(),
}));

vi.mock("./android-settings.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./android-settings.ts")>()),
  adbShell,
}));

vi.mock("./app-session.ts", () => ({ onPhysicalDevice }));

const LAUNCHER =
  "  * Hist  #0: ActivityRecord{5a1 u0 com.example.launcher/.Home t2}";
const APP =
  "  * Hist  #0: ActivityRecord{9c3 u0 app.omnileaf.e2e/app.omnileaf.MainActivity t30 f}}";

const STOP = "am force-stop app.omnileaf.e2e";
const LOOK = "dumpsys activity activities";
const CLEAR = "pm clear app.omnileaf.e2e";

/** Answers as a phone that still holds the app's screen for as many looks as given. */
function phone(looksHeld: number, cleared = "Success"): void {
  let looks = 0;
  adbShell.mockImplementation((...command: readonly string[]) => {
    const asked = command.join(" ");
    if (asked === CLEAR) return Promise.resolve(cleared);
    if (asked !== LOOK) return Promise.resolve("");
    looks += 1;
    return Promise.resolve(
      looks > looksHeld ? LAUNCHER : `${LAUNCHER}\n${APP}`,
    );
  });
}

beforeEach(() => {
  onPhysicalDevice.mockReturnValue(false);
});

afterEach(() => {
  vi.resetAllMocks();
});

test("clears the stopped app only once Android has let go of its screen", async () => {
  phone(2);

  await clearTestApp();

  expect(
    adbShell.mock.calls.map((command: readonly string[]) => command.join(" ")),
  ).toEqual([STOP, LOOK, LOOK, LOOK, CLEAR]);
});

test("fails when Android did not clear the app", async () => {
  phone(0, "Failed");

  await expect(clearTestApp()).rejects.toThrow("Failed");
});

test("leaves the app on a phone alone", async () => {
  onPhysicalDevice.mockReturnValue(true);

  await expect(clearTestApp()).rejects.toThrow("emulator");
  expect(adbShell).not.toHaveBeenCalled();
});
