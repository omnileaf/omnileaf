import { describe, expect, test } from "vitest";

import { plainShare, readRawScreen } from "./screen-pixels.ts";

const WHITE = 0xffffffff;
const GREEN = 0xff00ff00;

function rawScreen(
  width: number,
  height: number,
  colours: readonly number[],
): Buffer {
  const raw = Buffer.alloc(16 + colours.length * 4);
  raw.writeUInt32LE(width, 0);
  raw.writeUInt32LE(height, 4);
  for (const [index, colour] of colours.entries()) {
    raw.writeUInt32LE(colour, 16 + index * 4);
  }
  return raw;
}

describe("a picture of the screen", () => {
  const halves = readRawScreen(
    rawScreen(4, 2, [WHITE, WHITE, GREEN, WHITE, WHITE, WHITE, WHITE, GREEN]),
  );

  test("is plain where one colour fills it", () => {
    expect(plainShare(halves, { left: 0, right: 0.5, top: 0, bottom: 1 })).toBe(
      1,
    );
  });

  test("tells how much its commonest colour fills", () => {
    expect(plainShare(halves, { left: 0, right: 1, top: 0, bottom: 1 })).toBe(
      0.75,
    );
  });

  test("is refused when it is cut short", () => {
    expect(() => readRawScreen(rawScreen(4, 2, [WHITE]))).toThrow(
      "no whole picture",
    );
  });
});
