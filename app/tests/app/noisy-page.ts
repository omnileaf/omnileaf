import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
