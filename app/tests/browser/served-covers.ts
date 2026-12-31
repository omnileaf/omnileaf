import type { Page } from "@playwright/test";

import { fakeProtocolPath, fakeProtocolRoute } from "./fake-backend.ts";

export const COVER_WIDTH = 320;
const COVER = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(COVER_WIDTH)}" height="480"><rect width="${String(COVER_WIDTH)}" height="480" fill="#7fcb9d"/></svg>`;

/** Answers every cover with the headers the app sends and leaves the browser's cache on, which a Playwright route turns off: Chromium 161 then no longer holds a picture it has just shown. */
export async function serveCovers(
  page: Page,
  artOf: (
    path: string,
  ) => string | undefined | Promise<string | undefined> = () => COVER,
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const answer = {
    responseCode: 200,
    responseHeaders: [
      { name: "Content-Type", value: "image/svg+xml" },
      { name: "Cache-Control", value: "public, max-age=31536000, immutable" },
      { name: "X-Content-Type-Options", value: "nosniff" },
    ],
  };
  const fulfill = async (requestId: string, url: string): Promise<void> => {
    const art = await artOf(fakeProtocolPath(url, "omni"));
    await session.send("Fetch.fulfillRequest", {
      requestId,
      ...(art === undefined
        ? { responseCode: 404 }
        : { ...answer, body: Buffer.from(art).toString("base64") }),
    });
  };
  session.on("Fetch.requestPaused", ({ requestId, request }) => {
    void fulfill(requestId, request.url);
  });
  await session.send("Fetch.enable", {
    patterns: [{ urlPattern: fakeProtocolRoute("omni") }],
  });
}
