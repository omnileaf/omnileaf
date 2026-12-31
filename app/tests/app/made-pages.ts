import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";

import { adbShell } from "./android-settings.ts";
import { pngFile, uint32 } from "./png.ts";

const RGB_BYTES = 3;
const DIGEST_BYTES = 32;
const PUSH_TIMEOUT_MS = 60_000;

const run = promisify(execFile);

/** The same noise each time, which no encoder can make small. */
function noise(length: number): Buffer {
  const blocks = Array.from(
    { length: Math.ceil(length / DIGEST_BYTES) },
    (_, block) => createHash("sha256").update(uint32(block)).digest(),
  );
  return Buffer.concat(blocks, length);
}

function noisyPng(width: number, height: number): Buffer {
  const rows = noise((width * RGB_BYTES + 1) * height);
  for (let row = 0; row < height; row += 1) {
    rows[row * (width * RGB_BYTES + 1)] = 0;
  }
  return pngFile({ width, height, colours: "rgb", rows }, { level: 0 });
}

function segment(marker: number, body: readonly number[]): Buffer {
  return Buffer.from([0xff, marker, 0, body.length + 2, ...body]);
}

/** A grey JPEG of one colour, whose every block is the same two bits, a large page in a small file. */
function flatJpeg(width: number, height: number): Buffer {
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8);
  const oneCode = [1, ...Array<number>(15).fill(0), 0];
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xdb, [0, ...Array<number>(64).fill(1)]),
    segment(0xc0, [
      8,
      height >> 8,
      height & 0xff,
      width >> 8,
      width & 0xff,
      1,
      1,
      0x11,
      0,
    ]),
    segment(0xc4, [0x00, ...oneCode]),
    segment(0xc4, [0x10, ...oneCode]),
    segment(0xda, [1, 1, 0, 0, 63, 0]),
    Buffer.alloc(Math.ceil(blocks / 4)),
    Buffer.from([0xff, 0xd9]),
  ]);
}

interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** Puts a page that takes long to write into a folder on the device. */
export async function pushNoisyPage(
  folder: string,
  { width, height }: PageSize,
): Promise<void> {
  await pushPage(`${folder}/001.png`, noisyPng(width, height));
}

/** Puts a page of many pixels and few bytes into a folder on the device. */
export async function pushFlatPage(
  folder: string,
  { width, height }: PageSize,
): Promise<void> {
  await pushPage(`${folder}/001.jpg`, flatJpeg(width, height));
}

async function pushPage(place: string, page: Buffer): Promise<void> {
  const local = await mkdtemp(join(tmpdir(), "omnileaf-made-page-"));
  try {
    const file = join(local, basename(place));
    await writeFile(file, page);
    await adbShell(`mkdir -p '${dirname(place)}'`);
    await run("adb", ["push", file, place], { timeout: PUSH_TIMEOUT_MS });
  } finally {
    await rm(local, { recursive: true, force: true });
  }
}
