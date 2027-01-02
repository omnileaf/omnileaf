import type { Page } from "@playwright/test";

const AFTER_START_OF_IMAGE = 2;
const TURNED_A_QUARTER = 6;

/** An EXIF segment holding nothing but how the picture is turned. */
function turnMark(orientation: number): Buffer {
  const tiff = Buffer.from([
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08,
    0x00,
    0x01,
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    orientation,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ]);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0x00, 0x00]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** A JPEG stored lying on its side whose file says to turn it, so that it is drawn upright at `upright`. */
export async function turnedJpeg(
  page: Page,
  upright: { readonly width: number; readonly height: number },
): Promise<Buffer> {
  const encoded = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = height;
    canvas.height = width;
    const pen = canvas.getContext("2d");
    if (pen === null) {
      throw new Error("no canvas to draw on");
    }
    pen.fillStyle = "#d9d4c8";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg").split(",")[1] ?? "";
  }, upright);
  const jpeg = Buffer.from(encoded, "base64");
  return Buffer.concat([
    jpeg.subarray(0, AFTER_START_OF_IMAGE),
    turnMark(TURNED_A_QUARTER),
    jpeg.subarray(AFTER_START_OF_IMAGE),
  ]);
}
