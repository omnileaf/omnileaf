import type { Page } from "@playwright/test";

import { fakeProtocolRoute } from "./fake-backend.ts";

export const THUMBNAIL_SIZE = { width: 320, height: 480 };
const THUMBNAIL_QUALITY = 0.8;
const SHAPES = 260;

export interface CoverPicture {
  readonly contentType: string;
  readonly body: Buffer;
}

/** Draws a cover of the kind, width and quality the engine makes its thumbnails in. */
export async function drawnThumbnail(page: Page): Promise<CoverPicture> {
  const bytes = await page.evaluate(
    async ({ width, height, quality, shapes }) => {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (context === null) {
        throw new Error("no 2d canvas to draw a cover");
      }
      const spread = (step: number, share: number): number =>
        (step * share) % 1;
      context.fillStyle = "#7fcb9d";
      context.fillRect(0, 0, width, height);
      for (let step = 1; step <= shapes; step += 1) {
        context.fillStyle = `hsl(${String(spread(step, 0.618) * 360)} 70% ${String(20 + spread(step, 0.324) * 60)}%)`;
        context.beginPath();
        context.arc(
          spread(step, 0.755) * width,
          spread(step, 0.57) * height,
          4 + spread(step, 0.414) * 56,
          0,
          Math.PI * 2,
        );
        context.fill();
      }
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      return [...new Uint8Array(await blob.arrayBuffer())];
    },
    { ...THUMBNAIL_SIZE, quality: THUMBNAIL_QUALITY, shapes: SHAPES },
  );
  return { contentType: "image/jpeg", body: Buffer.from(bytes) };
}

/** Answers every cover with the headers the app sends and leaves the browser's cache on, which a Playwright route turns off: Chromium 161 then no longer holds a picture it has just shown. */
export async function serveCovers(
  page: Page,
  { contentType, body }: CoverPicture,
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const answer = {
    responseCode: 200,
    responseHeaders: [
      { name: "Content-Type", value: contentType },
      { name: "Cache-Control", value: "public, max-age=31536000, immutable" },
      { name: "X-Content-Type-Options", value: "nosniff" },
    ],
    body: body.toString("base64"),
  };
  session.on("Fetch.requestPaused", ({ requestId }) => {
    void session.send("Fetch.fulfillRequest", { requestId, ...answer });
  });
  await session.send("Fetch.enable", {
    patterns: [{ urlPattern: fakeProtocolRoute("omni") }],
  });
}
