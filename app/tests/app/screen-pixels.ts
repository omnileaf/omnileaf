import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { pngFile } from "./png.ts";

const ADB_TIMEOUT_MS = 30_000;
const RAW_SCREEN_LIMIT = 64 * 1024 * 1024;
const HEADER_BYTES = 16;
const PIXEL_BYTES = 4;

const run = promisify(execFile);

export interface Screen {
  readonly width: number;
  readonly height: number;
  readonly pixels: Buffer;
}

export interface Part {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export function readRawScreen(raw: Buffer): Screen {
  const width = raw.readUInt32LE(0);
  const height = raw.readUInt32LE(4);
  const pixels = raw.subarray(HEADER_BYTES);
  if (pixels.length !== width * height * PIXEL_BYTES) {
    throw new Error("the phone gave no whole picture of its screen");
  }
  return { width, height, pixels };
}

export async function screenNow(): Promise<Screen> {
  const { stdout } = await run("adb", ["exec-out", "screencap"], {
    timeout: ADB_TIMEOUT_MS,
    maxBuffer: RAW_SCREEN_LIMIT,
    encoding: "buffer",
  });
  return readRawScreen(stdout);
}

/** The share of a part of the screen, whose edges are given as shares of it, that its commonest colour fills. */
export function plainShare(
  { width, height, pixels }: Screen,
  { left, right, top, bottom }: Part,
): number {
  const counts = new Map<number, number>();
  let looked = 0;
  for (let y = Math.round(top * height); y < bottom * height; y += 1) {
    for (let x = Math.round(left * width); x < right * width; x += 1) {
      const colour = pixels.readUInt32LE((y * width + x) * PIXEL_BYTES);
      counts.set(colour, (counts.get(colour) ?? 0) + 1);
      looked += 1;
    }
  }
  return Math.max(...counts.values()) / looked;
}

export function pngOfScreen({ width, height, pixels }: Screen): Buffer {
  const rowBytes = width * PIXEL_BYTES;
  const rows = Buffer.concat(
    Array.from({ length: height }, (_, row) => [
      Buffer.from([0]),
      pixels.subarray(row * rowBytes, (row + 1) * rowBytes),
    ]).flat(),
  );
  return pngFile({ width, height, colours: "rgba", rows });
}
