import type { Browser, BrowserContextOptions, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { openFakeApp, platformsShownBy, test } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

export interface Shown {
  readonly browser: Browser;
  readonly browserName: "chromium" | "firefox" | "webkit";
  readonly hasTouch: boolean;
}

export async function onEachPlatformOf(
  { browser, browserName, hasTouch }: Shown,
  platforms: readonly Platform[],
  check: (page: Page, platform: Platform) => Promise<void>,
  contextOptions: BrowserContextOptions = {},
): Promise<void> {
  const matching = platformsShownBy({ browserName, hasTouch }).filter(
    (platform) => platforms.includes(platform),
  );
  test.skip(
    matching.length === 0,
    `requires a WebView for ${platforms.join(", ")}`,
  );
  for (const platform of matching) {
    await test.step(`on ${platform}`, async () => {
      const context = await browser.newContext(contextOptions);
      try {
        const page = await openFakeApp(context, sampleLibraryOn(platform));
        await serveSampleArt(page);
        await check(page, platform);
      } finally {
        await context.close();
      }
    });
  }
}
