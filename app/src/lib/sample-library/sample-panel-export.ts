import { assertNever } from "#lib/assert-never.ts";
import type { PageDimensions, PanelPreviewRequest } from "#lib/ipc/bindings.ts";
import type { Wire } from "#lib/ipc/fake-backend.ts";
import { sampleArt } from "./sample-art.ts";

const MAX_PIXELS = 8 * 1024 * 1024;

/** Puts the crop's upper-left corner, as the reader has turned the page, at the corner of its picture. */
function placedAs({
  x,
  y,
  width,
  height,
  turn,
}: Wire<PanelPreviewRequest>): DOMMatrix {
  switch (turn) {
    case "upright":
      return new DOMMatrix([1, 0, 0, 1, -x, -y]);
    case "quarter":
      return new DOMMatrix([0, 1, -1, 0, y + height, -x]);
    case "half":
      return new DOMMatrix([-1, 0, 0, -1, x + width, y + height]);
    case "threeQuarters":
      return new DOMMatrix([0, -1, 1, 0, -y, x + width]);
    default:
      return assertNever(turn);
  }
}

export async function samplePanelPng(
  request: Wire<PanelPreviewRequest>,
  page: PageDimensions,
): Promise<string | null> {
  const { x, y, width, height, pageWidth, pageHeight, turn } = request;
  if (
    ![x, y, width, height].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    width < 1 ||
    height < 1 ||
    width * height > MAX_PIXELS ||
    pageWidth !== page.width ||
    pageHeight !== page.height ||
    x + width > pageWidth ||
    y + height > pageHeight
  ) {
    return null;
  }
  const art = sampleArt(request.path);
  if (art === undefined || typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  const isSideways = turn === "quarter" || turn === "threeQuarters";
  canvas.width = isSideways ? height : width;
  canvas.height = isSideways ? width : height;
  const context = canvas.getContext("2d");
  if (context === null) {
    return null;
  }
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(art)}`;
  try {
    await image.decode();
  } catch {
    return null;
  }
  context.setTransform(placedAs(request));
  context.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1] ?? null;
}
