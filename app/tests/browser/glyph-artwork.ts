import type { BrowserContext, Page } from "@playwright/test";

interface AnsweredText {
  headers: () => Record<string, string>;
  text: () => Promise<string>;
}

/** The glyphs on a page whose mask holds no artwork, by their icon name. */
export function glyphsWithoutArtwork(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("[data-icon]")]
      .filter((glyph) => !getComputedStyle(glyph).maskImage.startsWith("url("))
      .map((glyph) => glyph.getAttribute("data-icon") ?? ""),
  );
}

const ANDROID_GLYPH_RULE = /data-platform=\\?"android\\?"\] \[data-icon=/u;

/** Whether a response carries Android's glyph artwork, whose script has no name of its own to match. */
export async function carriesAndroidArtwork(
  response: AnsweredText,
): Promise<boolean> {
  const type = response.headers()["content-type"] ?? "";
  if (!/javascript|css/u.test(type)) return false;
  return ANDROID_GLYPH_RULE.test(await response.text());
}

/** The responses a page received that carry Android's glyph artwork, once the page is quiet. */
export function artworkResponses(page: Page): () => Promise<string[]> {
  const found: Promise<string | undefined>[] = [];
  page.on("response", (response) => {
    found.push(
      carriesAndroidArtwork(response).then(
        (carries) => (carries ? response.url() : undefined),
        () => undefined,
      ),
    );
  });
  return async () =>
    (await Promise.all(found)).filter((url) => url !== undefined);
}

/** Answers the script carrying Android's glyph artwork with an empty one, so a page draws without it. */
export async function withoutAndroidArtwork(
  context: BrowserContext,
): Promise<void> {
  await context.route(/\.js(?:\?|$)/u, async (route) => {
    const response = await route.fetch();
    if (ANDROID_GLYPH_RULE.test(await response.text())) {
      await route.fulfill({
        status: 200,
        contentType: "text/javascript",
        body: 'export default "";',
      });
      return;
    }
    await route.fulfill({ response });
  });
}
