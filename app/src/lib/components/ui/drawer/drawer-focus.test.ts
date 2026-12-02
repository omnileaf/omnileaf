import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import CrowdedChoiceSheetHarness from "./CrowdedChoiceSheetHarness.svelte";
import DrawerHarness from "./DrawerHarness.svelte";

const PHONE = { width: 390, height: 844 };

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("opens an Android phone's sheet on its first control, not its handle", async () => {
  await render(DrawerHarness, { action: "Select" });

  await expect
    .element(page.getByRole("button", { name: "Select" }))
    .toHaveFocus();
});

test("opens an Android phone's sheet with no control on the sheet itself", async () => {
  await render(DrawerHarness);

  await expect
    .element(page.getByRole("dialog", { name: "Volume 3" }))
    .toHaveFocus();
});

test("leaves the focus where the sheet's own opening handler put it", async () => {
  await render(DrawerHarness, {
    action: "Select",
    onOpenAutoFocus: (event: Event) => {
      event.preventDefault();
      page.getByRole("dialog", { name: "Volume 3" }).element().focus();
    },
  });

  await expect
    .element(page.getByRole("dialog", { name: "Volume 3" }))
    .toHaveFocus();
});

test("opens an Android phone's sheet on a crowded choice's visible fallback, not its hidden segments", async () => {
  await render(CrowdedChoiceSheetHarness);

  await expect
    .element(page.getByRole("button", { name: "Choose the order" }))
    .toHaveFocus();
});
