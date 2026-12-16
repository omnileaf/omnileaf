import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { crc32, deflateSync } from "node:zlib";

import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll } from "vitest";

import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import { addSampleLibraryFromFiles } from "./files-sample-library.ts";
import type { Session } from "./webdriver.ts";

/** Invented names no stand-in could produce, so finding one in a picture means a real name leaked. */
export const PRIVATE_NAMES = {
  folder: "Quillmarsh Private Shelf",
  series: "Marrow Island Chronicle",
  book: "The Saltglass Letter",
  writer: "Quinn Harrowgate",
} as const;

/** Every page is this colour, so a real cover or page anywhere in a picture shows up as these pixels. */
export const PAGE_COLOUR = [255, 0, 255] as const;

const PAGE_WIDTH = 400;
const PAGE_HEIGHT = 600;
const PAGES = 3;
const ADB_TIMEOUT_MS = 60_000;
const SETUP_TIMEOUT_MS = 180_000;

function chunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, check]);
}

function solidPage(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(PAGE_WIDTH, 0);
  header.writeUInt32BE(PAGE_HEIGHT, 4);
  header.writeUInt8(8, 8);
  header.writeUInt8(2, 9);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(
      Array.from({ length: PAGE_WIDTH }, () => [...PAGE_COLOUR]).flat(),
    ),
  ]);
  const pixels = Buffer.concat(Array.from({ length: PAGE_HEIGHT }, () => row));
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", new Uint8Array()),
  ]);
}

function book(): Uint8Array {
  const page = solidPage();
  const comicInfo = `<?xml version="1.0"?>
<ComicInfo>
  <Series>${PRIVATE_NAMES.series}</Series>
  <Title>${PRIVATE_NAMES.book}</Title>
  <Volume>1</Volume>
  <Writer>${PRIVATE_NAMES.writer}</Writer>
</ComicInfo>`;
  return zipSync({
    "ComicInfo.xml": strToU8(comicInfo),
    ...Object.fromEntries(
      Array.from({ length: PAGES }, (_, index) => [
        `${String(index + 1).padStart(3, "0")}.png`,
        page,
      ]),
    ),
  });
}

async function pushPrivateLibrary(fixture: DocumentsFixture): Promise<string> {
  const local = await mkdtemp(join(tmpdir(), "omnileaf-private-"));
  try {
    const series = join(local, PRIVATE_NAMES.folder, PRIVATE_NAMES.series);
    await mkdir(series, { recursive: true });
    await writeFile(join(series, `${PRIVATE_NAMES.series} v01.cbz`), book());
    await promisify(execFile)(
      "adb",
      ["push", join(local, PRIVATE_NAMES.folder), fixture.path],
      { timeout: ADB_TIMEOUT_MS },
    );
  } finally {
    await rm(local, { recursive: true, force: true });
  }
  return PRIVATE_NAMES.folder;
}

/** Adds a library of invented names and magenta pages for the whole file, and removes its files afterwards. */
export function usePrivateLibrary(appSession: () => Session): void {
  let documents: DocumentsFixture | undefined;
  let setup: Promise<void> | undefined;
  beforeAll(() => {
    setup = (async () => {
      documents = await createDocumentsFixture("Omnileaf E2E");
      const name = await pushPrivateLibrary(documents);
      const done = (): Promise<void> => Promise.resolve();
      await addSampleLibraryFromFiles(appSession(), {
        name,
        parent: documents.name,
        moveAway: done,
        empty: done,
        remove: done,
      });
    })();
    return setup;
  }, SETUP_TIMEOUT_MS);
  afterAll(async () => {
    await setup?.catch(() => undefined);
    await documents?.remove();
  });
}
