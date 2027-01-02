import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import {
  blurredLayers,
  blurredShadowsAsTallAs,
} from "../../../tests/components/blurred-shadows";

import LicenceGroupList from "./LicenceGroupList.svelte";

const PACKAGES = 40;

beforeEach(async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function renderGroup(): Promise<Element> {
  const screen = await render(LicenceGroupList, {
    group: {
      name: "MIT",
      packages: Array.from({ length: PACKAGES }, (_, index) => ({
        key: `rust/sample-${String(index)}@1.0.0`,
        name: `sample-${String(index)}`,
        version: "1.0.0",
        licence: "MIT",
        texts: [],
      })),
    },
    look: "pane",
  });
  return screen.getByRole("region", { name: "MIT" }).element();
}

test("paints no blurred shadow as tall as a licence's packages once all of them show", async () => {
  const group = await renderGroup();

  await page
    .getByRole("button", { name: `Show all ${String(PACKAGES)}` })
    .click();

  await expect.element(page.getByRole("link").nth(PACKAGES - 1)).toBeVisible();
  expect(blurredShadowsAsTallAs(group)).toEqual([]);
});

test("keeps the card's own shadow while a licence shows its first few packages", async () => {
  expect(blurredLayers(await renderGroup())).toHaveLength(2);
});
