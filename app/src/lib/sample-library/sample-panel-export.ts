import type { PageDimensions, PanelPreviewRequest } from "#lib/ipc/bindings.ts";
import type { Wire } from "#lib/ipc/fake-backend.ts";
import { sampleArt } from "./sample-art.ts";

const MAX_PIXELS = 8 * 1024 * 1024;

export async function samplePanelPng(
  request: Wire<PanelPreviewRequest>,
  page: PageDimensions,
): Promise<string | null> {
  const { x, y, width, height, pageWidth, pageHeight } = request;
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
  canvas.width = width;
  canvas.height = height;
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
  context.drawImage(image, -x, -y);
  return canvas.toDataURL("image/png").split(",")[1] ?? null;
}
