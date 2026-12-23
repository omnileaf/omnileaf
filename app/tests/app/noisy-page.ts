import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { crc32, deflateSync } from "node:zlib";

import { adbShell } from "./android-settings.ts";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
const EIGHT_BIT_RGB = Buffer.from([8, 2, 0, 0, 0]);
const RGB_BYTES = 3;
const DIGEST_BYTES = 32;
const PUSH_TIMEOUT_MS = 60_000;

const run = promisify(execFile);

function uint32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function chunk(name: string, body: Buffer): Buffer {
  const named = Buffer.concat([Buffer.from(name, "latin1"), body]);
  return Buffer.concat([uint32(body.length), named, uint32(crc32(named))]);
}

/** The same noise each time, which no encoder can make small. */
function noise(length: number): Buffer {
  const blocks = Array.from(
    { length: Math.ceil(length / DIGEST_BYTES) },
    (_, block) => createHash("sha256").update(uint32(block)).digest(),
  );
  return Buffer.concat(blocks, length);
}

function noisyPng(width: number, height: number): Buffer {
  const pixels = noise((width * RGB_BYTES + 1) * height);
  for (let row = 0; row < height; row += 1) {
    pixels[row * (width * RGB_BYTES + 1)] = 0;
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk(
      "IHDR",
      Buffer.concat([uint32(width), uint32(height), EIGHT_BIT_RGB]),
    ),
    chunk("IDAT", deflateSync(pixels, { level: 0 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Puts a page that takes long to write into a folder on the device. */
export async function pushNoisyPage(
  folder: string,
  { width, height }: { readonly width: number; readonly height: number },
): Promise<void> {
  const local = await mkdtemp(join(tmpdir(), "omnileaf-noisy-page-"));
  try {
    const file = join(local, "001.png");
    await writeFile(file, noisyPng(width, height));
    await adbShell(`mkdir -p '${folder}'`);
    await run("adb", ["push", file, `${folder}/001.png`], {
      timeout: PUSH_TIMEOUT_MS,
    });
  } finally {
    await rm(local, { recursive: true, force: true });
  }
}
