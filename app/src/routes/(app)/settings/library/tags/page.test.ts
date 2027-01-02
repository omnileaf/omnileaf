import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import type { ComponentProps } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import {
  blurredLayers,
  blurredShadowsAsTallAs,
} from "../../../../../../tests/components/blurred-shadows";
import { screenshotModeTurned } from "../../../../../../tests/components/screenshot-mode";
import WithAppContext from "../../../../../../tests/components/WithAppContext.svelte";

import Page from "./+page.svelte";

const PageWithAppContext = WithAppContext<ComponentProps<typeof Page>>;
const TAGS = 40;

function settled(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve);
  });
}

beforeEach(async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
  mockIPC(
    (command) => {
      if (command !== "library_tags") {
        throw new Error(`the test serves no command \`${command}\``);
      }
      return Array.from({ length: TAGS }, (_, index) => ({
        name: `Tag ${String(index + 1)}`,
        seriesCount: 1,
      }));
    },
    { shouldMockEvents: true },
  );
});

afterEach(async () => {
  cleanup();
  await settled();
  clearMocks();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

async function renderTags() {
  await render(PageWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: Page,
    pageProps: {},
  });
  const list = page.getByRole("list", { name: "Tags" });
  await expect.element(list).toBeVisible();
  return list;
}

test("paints no blurred shadow as tall as a long list of tags on linux", async () => {
  const list = await renderTags();

  expect(blurredShadowsAsTallAs(list.element())).toEqual([]);
});

test("gives the card its own shadow back once a search leaves a few tags", async () => {
  const list = await renderTags();

  await page.getByRole("searchbox").fill("Tag 40");

  await expect.element(list.getByRole("listitem")).toBeVisible();
  expect(blurredLayers(list.element())).toHaveLength(2);
});
