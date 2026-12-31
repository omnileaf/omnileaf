import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";
import Skeleton from "./skeleton.svelte";

const PLATFORMS: readonly Platform[] = [
  "linux",
  "android",
  "ios",
  "macos",
  "windows",
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 };

beforeEach(async () => {
  await page.viewport(TABLET.width, TABLET.height);
});

test("fills a loading placeholder on an iPhone with the grey of its plain buttons", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.platform = "ios";
  const screen = await render(Skeleton, { "data-testid": "placeholder" });

  expect(
    getComputedStyle(screen.getByTestId("placeholder").element())
      .backgroundColor,
  ).toBe(resolvedColour("--color-native-button-secondary", "backgroundColor"));
});

for (const platform of PLATFORMS) {
  for (const theme of ["light", "dark"] as const) {
    test(`fills a loading placeholder with the muted colour on ${platform} in the ${theme} theme`, async () => {
      document.documentElement.dataset.platform = platform;
      document.documentElement.dataset.theme = theme;
      const screen = await render(Skeleton, { "data-testid": "placeholder" });

      const placeholder = screen.getByTestId("placeholder").element();

      expect(getComputedStyle(placeholder).backgroundColor).toBe(
        resolvedColour("--muted", "backgroundColor"),
      );
    });
  }
}
