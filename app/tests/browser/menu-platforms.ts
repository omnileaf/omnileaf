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
  for (const platform of platformsShownBy({ browserName, hasTouch })) {
    if (!platforms.includes(platform)) {
      continue;
    }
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
