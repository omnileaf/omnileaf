import { randomUUID } from "node:crypto";

import { adbShell } from "./android-settings.ts";
import type { DocumentsFixture } from "./documents-fixture.ts";
import { pollUntil } from "./webdriver.ts";

const CARD_TIMEOUT_MS = 30_000;
const MOUNTED = "mounted";

interface CardVolume {
  readonly id: string;
  readonly state: string;
  readonly uuid: string;
}

export interface SdCard {
  createFolder(): Promise<DocumentsFixture>;
  takeOut(): Promise<void>;
  putBackIn(): Promise<void>;
}

/** Android lists a volume as its id, its state and its file system's UUID, which reads `null` while it has none. */
export function cardVolumeIn(listing: string): CardVolume | undefined {
  const [id, state, uuid] = (listing.trim().split("\n")[0] ?? "").split(/\s+/);
  return id === undefined || state === undefined || uuid === undefined
    ? undefined
    : { id, state, uuid };
}

async function volumeWhen(
  isReached: (volume: CardVolume) => boolean,
  what: string,
): Promise<CardVolume> {
  return pollUntil(
    async () => {
      const volume = cardVolumeIn(
        await adbShell("sm", "list-volumes", "public"),
      );
      return volume !== undefined && isReached(volume) ? volume : undefined;
    },
    CARD_TIMEOUT_MS,
    what,
  );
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
  return volumeWhen(
    ({ state, uuid }) => state === MOUNTED && uuid !== "null",
    "the virtual SD card to be mounted",
  );
}

/** Android keeps a record of every card it has formatted until it is told to forget it. */
async function removeCard(volume: CardVolume | undefined): Promise<void> {
  await adbShell("sm", "set-virtual-disk", "false");
  if (volume !== undefined) {
    await adbShell("sm", "forget", volume.uuid);
  }
}

function cardOf({ id, uuid }: CardVolume): SdCard {
  return {
    createFolder: async () => {
      const fixtureId = randomUUID();
      const name = `Omnileaf E2E ${fixtureId}`;
      const path = `/storage/${uuid}/Documents/${name}`;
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
    },
  };
}

/** Taking the card out unmounts it and leaves its disk attached, since an emulator's virtual card comes back blank once its disk goes. */
export async function withSdCard(
  use: (card: SdCard) => Promise<void>,
): Promise<void> {
  const attached = await adbShell("sm", "list-disks");
  if (attached !== "") {
    throw new Error(`the emulator already has a card, ${attached}`);
  }
  let volume: CardVolume | undefined;
  try {
    volume = await formattedCard();
    await use(cardOf(volume));
  } finally {
    await removeCard(volume);
  }
}
