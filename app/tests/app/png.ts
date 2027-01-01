import { type ZlibOptions, crc32, deflateSync } from "node:zlib";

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
