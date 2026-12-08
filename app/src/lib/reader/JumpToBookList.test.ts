import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import JumpToBookListHarness from "./JumpToBookListHarness.svelte";

const PHONE = { width: 400, height: 800 };

const ListWithAppContext = WithAppContext<{ platform: Platform }>;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test.each(["android", "ios", "windows", "macos", "linux"] as const)(
  "says the current book's page once on %s",
  async (platform) => {
    followCorePlatform(platform);
    await page.viewport(PHONE.width, PHONE.height);
    const screen = await render(ListWithAppContext, {
      screenshotMode: screenshotModeTurned("off"),
      page: JumpToBookListHarness,
      pageProps: { platform },
    });

    await expect
      .element(screen.getByRole("link", { name: /^Volume 2\b/ }))
      .toHaveAccessibleName("Volume 2 Reading Page 14 of 188");
  },
);
