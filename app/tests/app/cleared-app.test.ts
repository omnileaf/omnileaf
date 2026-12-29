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

const HEADING = "ACTIVITY MANAGER ACTIVITIES (dumpsys activity activities)";
const TIMED_OUT = "*** SERVICE 'activity' DUMP TIMEOUT (4000ms) EXPIRED ***";
const ANDROID_12_END = "  NumNonAppVisibleWindowByUid:[ 10095:1]";
const ANDROID_14_END = "  NumNonAppVisibleWindowUidMap:[ 10117:4]";
const WITHOUT_THE_APP = [HEADING, LAUNCHER, ANDROID_14_END].join("\n");
const WITH_THE_APP = [HEADING, LAUNCHER, APP, ANDROID_14_END].join("\n");

const STOP = "am force-stop app.omnileaf.e2e";
const LOOK = "dumpsys -t 4 activity activities";
const CLEAR = "pm clear app.omnileaf.e2e";

/** Answers the looks at the open screens with these lists in turn, the last one from then on. */
function phone(lists: readonly string[], cleared = "Success"): void {
  let looks = 0;
  adbShell.mockImplementation((...command: readonly string[]) => {
    const asked = command.join(" ");
    if (asked === CLEAR) return Promise.resolve(cleared);
    if (asked !== LOOK) return Promise.resolve("");
    looks += 1;
    return Promise.resolve(lists[Math.min(looks, lists.length) - 1] ?? "");
  });
}

function asked(): readonly string[] {
  return adbShell.mock.calls.map((command: readonly string[]) =>
    command.join(" "),
  );
}

beforeEach(() => {
  onPhysicalDevice.mockReturnValue(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

test("clears the stopped app only once Android has let go of its screen", async () => {
  phone([WITH_THE_APP, WITH_THE_APP, WITHOUT_THE_APP]);

  await clearTestApp();

  expect(asked()).toEqual([STOP, LOOK, LOOK, LOOK, CLEAR]);
});

test.for([
  ["timed out before it began", `\n${TIMED_OUT}\n\n${TIMED_OUT}`],
  [
    "timed out part of the way",
    [HEADING, LAUNCHER, "", TIMED_OUT, "", TIMED_OUT].join("\n"),
  ],
  ["came back cut short", [HEADING, LAUNCHER].join("\n")],
  ["came back empty", ""],
  ["found no one to ask", "Can't find service: activity"],
] as const)("asks again for a list that %s", async ([, cut]) => {
  phone([cut, WITH_THE_APP, cut, WITHOUT_THE_APP]);

  await clearTestApp();

  expect(asked()).toEqual([STOP, LOOK, LOOK, LOOK, LOOK, CLEAR]);
});

test("knows a whole list by its end on Android 12 too", async () => {
  phone([[HEADING, LAUNCHER, ANDROID_12_END].join("\n")]);

  await clearTestApp();

  expect(asked()).toEqual([STOP, LOOK, CLEAR]);
});

test.for([
  ["no whole list ever comes", TIMED_OUT, "no complete list"],
  ["Android never lets go of the screen", WITH_THE_APP, "let go"],
] as const)(
  "says so and clears nothing when %s",
  async ([, list, complaint]) => {
    vi.useFakeTimers();
    phone([list]);

    const clearing = expect(clearTestApp()).rejects.toThrow(complaint);
    await vi.runAllTimersAsync();
    await clearing;

    expect(asked()).not.toContain(CLEAR);
  },
);

test("fails when Android did not clear the app", async () => {
  phone([WITHOUT_THE_APP], "Failed");

  await expect(clearTestApp()).rejects.toThrow("Failed");
});

test("leaves the app on a phone alone", async () => {
  onPhysicalDevice.mockReturnValue(true);

  await expect(clearTestApp()).rejects.toThrow("emulator");
  expect(adbShell).not.toHaveBeenCalled();
});
