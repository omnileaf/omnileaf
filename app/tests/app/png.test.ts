import { deflateSync } from "node:zlib";

import { expect, test } from "vitest";

import { pngFile, readPng } from "./png.ts";

const LIME = [228, 249, 128];
const INK = [12, 13, 15];

test("reads back the pixels of a picture it wrote", () => {
  const rows = Buffer.from([
    ...[0, ...LIME, 255, ...INK, 255],
    ...[0, ...INK, 255, ...LIME, 128],
  ]);

  expect(
    readPng(pngFile({ width: 2, height: 2, colours: "rgba", rows })),
  ).toEqual({
    width: 2,
    height: 2,
    pixels: Buffer.from([
      ...[...LIME, 255, ...INK, 255],
      ...[...INK, 255, ...LIME, 128],
    ]),
  });
});

test("reads the same pixels whichever filters a writer chose for the rows", () => {
  const row = [10, 20, 30, 40, 50, 60];
  const last = [12, 20, 30, 41, 50, 60];
  const rows = Buffer.from([
    ...[0, ...row],
    ...[1, 10, 20, 30, 30, 30, 30],
    ...[2, 0, 0, 0, 0, 0, 0],
    ...[3, 5, 10, 15, 15, 15, 15],
    ...[4, 2, 0, 0, 1, 0, 0],
  ]);
  const opaque = (pixels: readonly number[]): number[] => [
    ...[...pixels.slice(0, 3), 255],
    ...[...pixels.slice(3), 255],
  ];

  expect(
    readPng(pngFile({ width: 2, height: 5, colours: "rgb", rows })).pixels,
  ).toEqual(Buffer.from([row, row, row, row, last].flatMap(opaque)));
});

test("reads a picture whose data is split over chunks, past chunks it doesn't know", () => {
  const rows = Buffer.from([0, ...LIME]);
  const whole = pngFile({ width: 1, height: 1, colours: "rgb", rows });
  const data = deflateSync(rows);
  const dataAt = whole.indexOf("IDAT") - 4;
  const part = (name: string, body: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    return Buffer.concat([length, Buffer.from(name), body, Buffer.alloc(4)]);
  };
  const split = Buffer.concat([
    whole.subarray(0, dataAt),
    part("sRGB", Buffer.from([0])),
    part("IDAT", data.subarray(0, 4)),
    part("IDAT", data.subarray(4)),
    part("IEND", Buffer.alloc(0)),
  ]);

  expect(readPng(split)).toEqual(readPng(whole));
});

test("refuses what is no PNG, and a kind of PNG it can't read", () => {
  const palette = pngFile({
    width: 1,
    height: 1,
    colours: "rgb",
    rows: Buffer.from([0, ...LIME]),
  });
  palette[25] = 3;

  expect(() => readPng(Buffer.from("cleared"))).toThrow("no PNG");
  expect(() => readPng(palette)).toThrow("colour type 3");
});
