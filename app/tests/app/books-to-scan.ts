import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { crc32, deflateSync } from "node:zlib";

import { strToU8, zipSync } from "fflate";

import type { DocumentsFixture } from "./documents-fixture.ts";
import type { Session } from "./webdriver.ts";

const ADB_TIMEOUT_MS = 60_000;
const SCANNED_SERIES = 30;
const BOOKS_PER_SERIES = 10;
export const BOOKS_TO_SCAN = SCANNED_SERIES * BOOKS_PER_SERIES;
const PAGE_SIDE = 64;
const READ_SCANS = `return window.__TAURI_INTERNALS__.invoke("library_folder_scans").then((scans) => JSON.stringify(scans));`;

const run = promisify(execFile);

function chunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, check]);
}

/** Draws two greys side by side, one for the series and one for the volume, so no two books are the same. */
function page(series: number, volume: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(PAGE_SIDE, 0);
  header.writeUInt32BE(PAGE_SIDE, 4);
  header.writeUInt8(8, 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.alloc(PAGE_SIDE / 2, series),
    Buffer.alloc(PAGE_SIDE / 2, volume),
  ]);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk(
      "IDAT",
      deflateSync(Buffer.concat(Array.from({ length: PAGE_SIDE }, () => row))),
    ),
    chunk("IEND", new Uint8Array()),
  ]);
}

function book(series: number, volume: number): Uint8Array {
  return zipSync({
    "ComicInfo.xml": strToU8(
      `<?xml version="1.0"?><ComicInfo><Series>Scanned Series ${String(series)}</Series><Volume>${String(volume)}</Volume></ComicInfo>`,
    ),
    "001.png": page(series, volume),
  });
}

/** What the library's folder scans are doing, as the interface reads them. */
export async function folderScans(session: Session): Promise<string> {
  return String(await session.run(READ_SCANS));
}

/** Pushes a folder of a few hundred small books, so a scan of it lasts while something else happens beside it. */
export async function pushBooksToScan(
  fixture: DocumentsFixture,
): Promise<string> {
  const name = "Books to scan";
  const local = await mkdtemp(join(tmpdir(), "omnileaf-scan-"));
  try {
    for (let series = 1; series <= SCANNED_SERIES; series += 1) {
      const folder = join(local, name, `Scanned Series ${String(series)}`);
      await mkdir(folder, { recursive: true });
      for (let volume = 1; volume <= BOOKS_PER_SERIES; volume += 1) {
        await writeFile(
          join(
            folder,
            `Scanned Series ${String(series)} v${String(volume)}.cbz`,
          ),
          book(series, volume),
        );
      }
    }
    await run("adb", ["push", join(local, name), fixture.path], {
      timeout: ADB_TIMEOUT_MS,
    });
  } finally {
    await rm(local, { recursive: true, force: true });
  }
  return name;
}
