import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { adbShell } from "./android-settings.ts";
import { cardVolumeIn, insertSdCard } from "./sd-card.ts";

const PAST_EVERY_WAIT_MS = 60_000;
const DISK = "disk:7,288";

vi.mock("./android-settings.ts", () => ({ adbShell: vi.fn() }));

const emulator = { disks: "", volumes: "" };
const changes: string[] = [];

beforeEach(() => {
  emulator.disks = "";
  emulator.volumes = "";
  changes.length = 0;
  vi.mocked(adbShell).mockImplementation((...command: readonly string[]) => {
    const asked = command.join(" ");
    if (asked === "sm list-disks") {
      return Promise.resolve(emulator.disks);
    }
    if (asked === "sm list-volumes public") {
      return Promise.resolve(emulator.volumes);
    }
    changes.push(asked);
    if (asked === "sm set-virtual-disk true") {
      emulator.disks = DISK;
    }
    if (asked === "sm set-virtual-disk false") {
      emulator.disks = "";
      emulator.volumes = "";
    }
    return Promise.resolve("");
  });
});

afterEach(() => {
  vi.useRealTimers();
});

test("reads a mounted card's volume from Android's listing", () => {
  expect(cardVolumeIn("public:7,289 mounted 6BE3-0AFC\n")).toEqual({
    id: "public:7,289",
    state: "mounted",
    uuid: "6BE3-0AFC",
  });
});

test("reads no volume while Android lists none", () => {
  expect(cardVolumeIn("")).toBeUndefined();
});

test("says how to take out a card left from an earlier run, and leaves it in", async () => {
  emulator.disks = DISK;

  await expect(insertSdCard()).rejects.toThrow(
    'the emulator already has a card, disk:7,288; take it out with "adb shell sm set-virtual-disk false"',
  );
  expect(changes).toEqual([]);
});

test("takes the card out and forgets it when it was formatted but not mounted in time", async () => {
  vi.useFakeTimers();
  emulator.volumes = "public:7,289 checking 6BE3-0AFC";

  const inserted = expect(insertSdCard()).rejects.toThrow(
    "the virtual SD card to be mounted",
  );
  await vi.advanceTimersByTimeAsync(PAST_EVERY_WAIT_MS);
  await inserted;

  expect(changes.slice(-2)).toEqual([
    "sm set-virtual-disk false",
    "sm forget 6BE3-0AFC",
  ]);
});

test("takes the card out and forgets it once a test is done with it, though it is unmounted by then", async () => {
  emulator.volumes = "public:7,289 mounted 6BE3-0AFC";
  const card = await insertSdCard();
  emulator.volumes = "public:7,289 unmounted null";

  await card.remove();

  expect(changes.slice(-2)).toEqual([
    "sm set-virtual-disk false",
    "sm forget 6BE3-0AFC",
  ]);
});
