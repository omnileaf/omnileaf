import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { adbShell } from "./android-settings.ts";
import { cardVolumeIn, insertSdCard } from "./sd-card.ts";

const PAST_EVERY_WAIT_MS = 60_000;
const A_WHILE_MS = 5_000;
const DISK = "disk:7,288";
const CARD_MOUNTED = "public:7,289 mounted 6BE3-0AFC";
const TOUCH =
  /^mkdir -p (?<folder>\/storage\/6BE3-0AFC\/Documents) && touch (?<file>\k<folder>\/\S+)$/;
const NOT_YET = "Operation not permitted";
const READ_ONLY = "Read-only file system";

vi.mock("./android-settings.ts", () => ({ adbShell: vi.fn() }));

const emulator = { disks: "", volumes: "", newFiles: "", removals: "" };
const files = new Set<string>();
const changes: string[] = [];

beforeEach(() => {
  emulator.disks = "";
  emulator.volumes = "";
  emulator.newFiles = "";
  emulator.removals = "";
  files.clear();
  changes.length = 0;
  vi.mocked(adbShell).mockImplementation((...command: readonly string[]) => {
    const asked = command.join(" ");
    if (asked === "sm list-disks") {
      return Promise.resolve(emulator.disks);
    }
    if (asked === "sm list-volumes public") {
      return Promise.resolve(emulator.volumes);
    }
    const touched = TOUCH.exec(asked)?.groups?.["file"];
    if (touched !== undefined) {
      if (emulator.newFiles !== "") {
        return Promise.reject(new Error(`touch: ${emulator.newFiles}`));
      }
      files.add(touched);
      return Promise.resolve("");
    }
    if (command[0] === "rm") {
      if (emulator.removals !== "") {
        return Promise.reject(new Error(`rm: ${emulator.removals}`));
      }
      files.delete(command[1] ?? "");
      return Promise.resolve("");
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
  emulator.volumes = CARD_MOUNTED;
  const card = await insertSdCard();
  emulator.volumes = "public:7,289 unmounted null";

  await card.remove();

  expect(changes.slice(-2)).toEqual([
    "sm set-virtual-disk false",
    "sm forget 6BE3-0AFC",
  ]);
});

test("hands a card over only once it takes new files, though it is mounted before, and leaves none on it", async () => {
  vi.useFakeTimers();
  emulator.volumes = CARD_MOUNTED;
  emulator.newFiles = NOT_YET;
  const handedOver = vi.fn();

  const inserted = insertSdCard().then(handedOver);
  await vi.advanceTimersByTimeAsync(A_WHILE_MS);
  expect(handedOver).not.toHaveBeenCalled();

  emulator.newFiles = "";
  await vi.advanceTimersByTimeAsync(A_WHILE_MS);
  await inserted;
  expect(handedOver).toHaveBeenCalledOnce();
  expect(files).toEqual(new Set());
});

test("puts a card back in only once it takes new files again, and leaves none on it", async () => {
  vi.useFakeTimers();
  emulator.volumes = CARD_MOUNTED;
  const card = await insertSdCard();
  emulator.newFiles = NOT_YET;
  const backIn = vi.fn();

  const putBack = card.putBackIn().then(backIn);
  await vi.advanceTimersByTimeAsync(A_WHILE_MS);
  expect(backIn).not.toHaveBeenCalled();

  emulator.newFiles = "";
  await vi.advanceTimersByTimeAsync(A_WHILE_MS);
  await putBack;
  expect(backIn).toHaveBeenCalledOnce();
  expect(files).toEqual(new Set());
});

test("says at once why a card won't take a file, when it isn't that Android has yet to be ready", async () => {
  emulator.volumes = CARD_MOUNTED;
  emulator.newFiles = READ_ONLY;

  await expect(insertSdCard()).rejects.toThrow(READ_ONLY);
});

test("fails when its own file can't be taken off the card again", async () => {
  emulator.volumes = CARD_MOUNTED;
  emulator.removals = READ_ONLY;

  await expect(insertSdCard()).rejects.toThrow(READ_ONLY);
});
