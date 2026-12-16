const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;
const LONGEST_EDGE = 1024;
const MARKER_BAND = 8;
const SCALE = LONGEST_EDGE / PHONE_HEIGHT;
const BLENDED_ROW = 1;
const CROPPED_BAND = Math.ceil(MARKER_BAND * SCALE) + BLENDED_ROW;

/** A 390 × 844 phone's screen as Android hands the capture over: its long edge brought to 1024 pixels, less the capture frame's two marker bands. */
export const STAND_IN_SCREENSHOT = {
  width: Math.round(PHONE_WIDTH * SCALE),
  height: LONGEST_EDGE - 2 * CROPPED_BAND,
} as const;

const PALETTE = [
  [0xf6, 0xf8, 0xf5],
  [0xe8, 0xec, 0xe8],
  [0xd5, 0xda, 0xd6],
  [0xb8, 0xbf, 0xba],
  [0x8f, 0x97, 0x92],
  [0x32, 0x6a, 0x4d],
] as const;
const PAGE = 0;
const BAR = 1;
const COVER = 2;
const TEXT = 3;
const ICON = 4;
const ACCENT = 5;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const COLUMNS = 3;
const ROWS = 3;
const TABS = 4;
const GUTTER = 16;
const COVER_RATIO = 1.5;
const TOP_BAR = 64;
const TAB_STRIP = 48;
const NAV_BAR = 80;
const ICON_SIZE = 24;
const TITLE_LINE = 10;
const COUNT_LINE = 8;
const LINE_GAP = 8;

/** Fills a box given in the phone's own points, as the capture scales the whole screen. */
function paint(pixels: Uint8Array, box: Box, colour: number): void {
  const { width, height } = STAND_IN_SCREENSHOT;
  const left = Math.max(0, Math.round(box.x * SCALE));
  const right = Math.min(width, Math.round((box.x + box.width) * SCALE));
  const bottom = Math.min(height, Math.round((box.y + box.height) * SCALE));
  for (let y = Math.max(0, Math.round(box.y * SCALE)); y < bottom; y += 1) {
    pixels.fill(colour, y * width + left, y * width + right);
  }
}

/** The Library as Screenshot mode draws it, in blocks: blank covers and names as plain bars, so the stand-in holds nothing a library could. */
function drawnLibrary(): Uint8Array {
  const { width, height } = STAND_IN_SCREENSHOT;
  const pixels = new Uint8Array(width * height).fill(PAGE);
  paint(pixels, { x: 0, y: 0, width: PHONE_WIDTH, height: TOP_BAR }, BAR);
  paint(pixels, { x: GUTTER, y: 24, width: 96, height: 16 }, TEXT);
  paint(pixels, { x: GUTTER, y: TOP_BAR + 12, width: 64, height: 24 }, ACCENT);
  const coverWidth = (PHONE_WIDTH - GUTTER * (COLUMNS + 1)) / COLUMNS;
  const coverHeight = coverWidth * COVER_RATIO;
  const rowHeight = coverHeight + LINE_GAP * 3 + TITLE_LINE + COUNT_LINE;
  const top = TOP_BAR + TAB_STRIP + GUTTER;
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      const x = GUTTER + column * (coverWidth + GUTTER);
      const y = top + row * (rowHeight + GUTTER);
      const titleY = y + coverHeight + LINE_GAP;
      paint(pixels, { x, y, width: coverWidth, height: coverHeight }, COVER);
      paint(
        pixels,
        { x, y: titleY, width: coverWidth * 0.8, height: TITLE_LINE },
        TEXT,
      );
      paint(
        pixels,
        {
          x,
          y: titleY + TITLE_LINE + LINE_GAP,
          width: coverWidth / 2,
          height: COUNT_LINE,
        },
        ICON,
      );
    }
  }
  const navTop = PHONE_HEIGHT - NAV_BAR;
  paint(pixels, { x: 0, y: navTop, width: PHONE_WIDTH, height: NAV_BAR }, BAR);
  for (let tab = 0; tab < TABS; tab += 1) {
    const centre = (PHONE_WIDTH / TABS) * (tab + 0.5);
    paint(
      pixels,
      {
        x: centre - ICON_SIZE / 2,
        y: navTop + GUTTER,
        width: ICON_SIZE,
        height: ICON_SIZE,
      },
      tab === 0 ? ACCENT : ICON,
    );
  }
  return pixels;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return crc >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
  return out;
}

async function deflated(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const INDEXED_COLOUR = 3;
const BIT_DEPTH = 8;
const NO_FILTER = 0;

async function png(pixels: Uint8Array): Promise<Uint8Array> {
  const { width, height } = STAND_IN_SCREENSHOT;
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([BIT_DEPTH, INDEXED_COLOUR], 8);
  const rows = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    rows[y * (width + 1)] = NO_FILTER;
    rows.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
    chunk("PLTE", Uint8Array.from(PALETTE.flat())),
    chunk("IDAT", await deflated(rows)),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const BASE64_RUN = 0x8000;

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += BASE64_RUN) {
    text += String.fromCharCode(...bytes.subarray(at, at + BASE64_RUN));
  }
  return btoa(text);
}

let drawn: Promise<string> | undefined;

/** The PNG, base64 as Android's capture answers it, of a stand-in Library drawn by the sample rather than taken from any screen. */
export function standInScreenshot(): Promise<string> {
  drawn ??= png(drawnLibrary()).then(base64);
  return drawn;
}
