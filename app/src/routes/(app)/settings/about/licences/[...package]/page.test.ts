import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import {
  blurredLayers,
  blurredShadowsAsTallAs,
} from "../../../../../../../tests/components/blurred-shadows";

import Page from "./+page.svelte";

const APP_DATA = {
  appInfo: {
    version: "1.2.3",
    platform: "linux" as const,
    sourceCode: "repo.example.org/omnileaf",
    isDevelopmentBuild: false,
    windowBackdrop: "none" as const,
    checksForUpdates: false,
  },
  isFirstLaunch: false,
  libraryProblem: null,
  homeArrival: null,
  pageToRestore: undefined,
};

beforeEach(async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

async function licenceOf(lines: number): Promise<Element> {
  const text = Array.from(
    { length: lines },
    (_, index) => `Line ${String(index + 1)}`,
  ).join("\n");
  await render(Page, {
    params: { package: "rust/sample@1.0.0" },
    data: {
      ...APP_DATA,
      licensed: {
        key: "rust/sample@1.0.0",
        name: "sample",
        version: "1.0.0",
        licence: "MIT",
        texts: [{ licence: "MIT", text }],
      },
    },
  });
  const shown = page.getByText(/^Line 1\b/u);
  await expect.element(shown).toBeInTheDocument();
  return shown.element();
}

test("paints no blurred shadow as tall as a long licence on linux", async () => {
  expect(blurredShadowsAsTallAs(await licenceOf(200))).toEqual([]);
});

test("keeps the card's own shadow under a licence of a few lines", async () => {
  expect(blurredLayers(await licenceOf(3))).toHaveLength(2);
});
