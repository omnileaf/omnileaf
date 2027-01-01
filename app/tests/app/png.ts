import { type ZlibOptions, crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
const BITS_A_CHANNEL = 8;
/** How PNG numbers the kinds of picture it holds. */
const COLOUR_TYPES = { rgb: 2, rgba: 6 } as const;

interface PngPicture {
  readonly width: number;
  readonly height: number;
  readonly colours: keyof typeof COLOUR_TYPES;
  /** The rows from the top, each after a byte of 0. */
  readonly rows: Buffer;
}

export function uint32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function chunk(name: string, body: Buffer): Buffer {
  const named = Buffer.concat([Buffer.from(name, "latin1"), body]);
  return Buffer.concat([uint32(body.length), named, uint32(crc32(named))]);
}

export function pngFile(
  { width, height, colours, rows }: PngPicture,
  compression: ZlibOptions = {},
): Buffer {
  const format = Buffer.from([BITS_A_CHANNEL, COLOUR_TYPES[colours], 0, 0, 0]);
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", Buffer.concat([uint32(width), uint32(height), format])),
    chunk("IDAT", deflateSync(rows, compression)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export interface PngPixels {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and alpha of each pixel, from the top left. */
  readonly pixels: Buffer;
}

function chunksOf(png: Buffer): { name: string; body: Buffer }[] {
  const chunks: { name: string; body: Buffer }[] = [];
  let at = SIGNATURE.length;
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const body = at + 8;
    chunks.push({
      name: png.toString("latin1", at + 4, body),
      body: png.subarray(body, body + length),
    });
    at = body + length + 4;
  }
  return chunks;
}

/** PNG's Paeth predictor: whichever of the three neighbours is nearest to left + above - corner. */
function nearest(left: number, above: number, corner: number): number {
  const guess = left + above - corner;
  const [fromLeft, fromAbove, fromCorner] = [left, above, corner].map((byte) =>
    Math.abs(guess - byte),
  ) as [number, number, number];
  if (fromLeft <= fromAbove && fromLeft <= fromCorner) {
    return left;
  }
  return fromAbove <= fromCorner ? above : corner;
}

const FILTERS: readonly ((
  left: number,
  above: number,
  corner: number,
) => number)[] = [
  () => 0,
  (left) => left,
  (_, above) => above,
  (left, above) => Math.floor((left + above) / 2),
  nearest,
];

function unfiltered(rows: Buffer, rowBytes: number, step: number): Buffer[] {
  const plain: Buffer[] = [];
  let previous = Buffer.alloc(rowBytes);
  for (let at = 0; at < rows.length; at += 1 + rowBytes) {
    const filter = FILTERS[rows.readUInt8(at)];
    if (filter === undefined) {
      throw new Error("the picture's rows are damaged");
    }
    const row = Buffer.from(rows.subarray(at + 1, at + 1 + rowBytes));
    for (const [index, byte] of row.entries()) {
      const left = index < step ? 0 : row.readUInt8(index - step);
      const corner = index < step ? 0 : previous.readUInt8(index - step);
      row[index] = byte + filter(left, previous.readUInt8(index), corner);
    }
    plain.push(row);
    previous = row;
  }
  return plain;
}

/** Reads a PNG of 8 bits a channel, as two writers can store the same pixels in different bytes. */
export function readPng(png: Buffer): PngPixels {
  if (!png.subarray(0, SIGNATURE.length).equals(SIGNATURE)) {
    throw new Error("this is no PNG");
  }
  const chunks = chunksOf(png);
  const header = chunks[0]?.body ?? Buffer.alloc(0);
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [bits, colourType, , , interlacing] = header.subarray(8);
  const isOpaque = colourType === COLOUR_TYPES.rgb;
  if (
    bits !== BITS_A_CHANNEL ||
    interlacing !== 0 ||
    !(isOpaque || colourType === COLOUR_TYPES.rgba)
  ) {
    throw new Error(
      `can't read a PNG of ${String(bits)} bits and colour type ${String(colourType)}`,
    );
  }
  const step = isOpaque ? 3 : 4;
  const data = chunks.filter(({ name }) => name === "IDAT");
  const rows = inflateSync(Buffer.concat(data.map(({ body }) => body)));
  const plain = Buffer.concat(unfiltered(rows, width * step, step));
  const pixels = Buffer.alloc(width * height * 4, 255);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    plain.copy(pixels, pixel * 4, pixel * step, (pixel + 1) * step);
  }
  return { width, height, pixels };
}
