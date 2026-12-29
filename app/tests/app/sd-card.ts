import { randomUUID } from "node:crypto";

import { adbShell } from "./android-settings.ts";
import type { DocumentsFixture } from "./documents-fixture.ts";
import { pollUntil } from "./webdriver.ts";

const CARD_TIMEOUT_MS = 30_000;
const MOUNTED = "mounted";
const NO_UUID = "null";
const REFUSED = "Operation not permitted";

interface CardVolume {
  readonly id: string;
  readonly state: string;
  readonly uuid: string;
}

export interface SdCard {
  createFolder(): Promise<DocumentsFixture>;
  takeOut(): Promise<void>;
  putBackIn(): Promise<void>;
  readonly remove: () => Promise<void>;
}

/** Android lists a volume as its id, its state and its file system's UUID, which reads `null` while it has none. */
export function cardVolumeIn(listing: string): CardVolume | undefined {
  const [id, state, uuid] = (listing.trim().split("\n")[0] ?? "").split(/\s+/);
  return id === undefined || state === undefined || uuid === undefined
    ? undefined
    : { id, state, uuid };
}

function documentsOn(uuid: string): string {
  return `/storage/${uuid}/Documents`;
}

async function listedVolume(): Promise<CardVolume | undefined> {
  return cardVolumeIn(await adbShell("sm", "list-volumes", "public"));
}

async function volumeWhen(
  isReached: (volume: CardVolume) => boolean,
  what: string,
): Promise<CardVolume> {
  return pollUntil(
    async () => {
      const volume = await listedVolume();
      return volume !== undefined && isReached(volume) ? volume : undefined;
    },
    CARD_TIMEOUT_MS,
    what,
  );
}

async function tookFile(folder: string, file: string): Promise<boolean> {
  try {
    await adbShell("mkdir", "-p", folder, "&&", "touch", file);
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes(REFUSED)) {
      return false;
    }
    throw error;
  }
}

/** Android calls a card mounted before its media provider has it, and until then the provider refuses new files on it. */
async function takingFiles({ uuid }: CardVolume): Promise<void> {
  const folder = documentsOn(uuid);
  const file = `${folder}/omnileaf-e2e-${randomUUID()}`;
  await pollUntil(
    async () => (await tookFile(folder, file)) || undefined,
    CARD_TIMEOUT_MS,
    "the SD card to take a new file",
  );
  await adbShell("rm", file);
}

async function insertedDisk(): Promise<string> {
  await adbShell("sm", "set-virtual-disk", "true");
  return pollUntil(
    async () => (await adbShell("sm", "list-disks")) || undefined,
    CARD_TIMEOUT_MS,
    "the virtual SD card to be listed",
  );
}

async function formattedCard(): Promise<CardVolume> {
  await adbShell("sm", "partition", await insertedDisk(), "public");
  const volume = await volumeWhen(
    ({ state, uuid }) => state === MOUNTED && uuid !== NO_UUID,
    "the virtual SD card to be mounted",
  );
  await takingFiles(volume);
  return volume;
}

/** Android keeps a record of every card it has formatted until it is told to forget it, and lists the card's UUID only while its disk is attached. */
async function removeCard(formatted?: CardVolume): Promise<void> {
  const listed = await listedVolume();
  await adbShell("sm", "set-virtual-disk", "false");
  const uuids = new Set([formatted?.uuid, listed?.uuid]);
  for (const uuid of uuids) {
    if (uuid !== undefined && uuid !== NO_UUID) {
      await adbShell("sm", "forget", uuid);
    }
  }
}

function cardOf(volume: CardVolume): SdCard {
  const { id, uuid } = volume;
  return {
    createFolder: async () => {
      const fixtureId = randomUUID();
      const name = `Omnileaf E2E ${fixtureId}`;
      const path = `${documentsOn(uuid)}/${name}`;
      await adbShell("mkdir", "-p", `'${path}'`);
      return {
        id: fixtureId,
        name,
        path,
        remove: async () => {
          await adbShell("rm", "-rf", `'${path}'`);
        },
      };
    },
    takeOut: async () => {
      await adbShell("sm", "unmount", id);
      await volumeWhen(
        ({ state }) => state !== MOUNTED,
        "the SD card to be out",
      );
    },
    putBackIn: async () => {
      await adbShell("sm", "mount", id);
      await volumeWhen(
        ({ state }) => state === MOUNTED,
        "the SD card to be in",
      );
      await takingFiles(volume);
    },
    remove: () => removeCard(volume),
  };
}

/** Taking the card out unmounts it and leaves its disk attached, since an emulator's virtual card comes back blank once its disk goes. */
export async function insertSdCard(): Promise<SdCard> {
  const attached = await adbShell("sm", "list-disks");
  if (attached !== "") {
    throw new Error(
      `the emulator already has a card, ${attached}; take it out with "adb shell sm set-virtual-disk false"`,
    );
  }
  try {
    return cardOf(await formattedCard());
  } catch (error) {
    await removeCard();
    throw error;
  }
}
