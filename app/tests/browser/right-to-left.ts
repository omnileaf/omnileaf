import type { Page } from "@playwright/test";

/** No language the app ships reads right to left yet, so the browser is told that this one does. */
export async function readRightToLeft(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const direction = { direction: "rtl" };
    Object.defineProperties(Intl.Locale.prototype, {
      getTextInfo: { configurable: true, value: () => direction },
      textInfo: { configurable: true, get: () => direction },
    });
  });
}
