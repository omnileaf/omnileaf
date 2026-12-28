import { afterEach, beforeEach, expect, test, vi } from "vitest";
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

test("the handle closes an opted-in sheet when it already opens at its tallest height", async () => {
  await page.viewport(PHONE.width, 100);
  const onDismiss = vi.fn();
  await render(DrawerHarness, {
    readerStops: true,
    onDismiss,
  });

  await page.getByRole("button", { name: "Close", exact: true }).click();

  expect(onDismiss).toHaveBeenCalledOnce();
});

function twoFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

test("moves no focus when the sheet's own opening handler prevents it", async () => {
  await render(DrawerHarness, {
    action: "Select",
    onOpenAutoFocus: (event: Event) => {
      event.preventDefault();
    },
  });
  await expect
    .element(page.getByRole("dialog", { name: "Volume 3" }))
    .toBeVisible();

  await twoFrames();

  await expect
    .element(page.getByRole("button", { name: "Select" }))
    .not.toHaveFocus();
});

test("opens an Android phone's sheet on a crowded choice's visible fallback, not its hidden segments", async () => {
  await render(CrowdedChoiceSheetHarness);

  await expect
    .element(page.getByRole("button", { name: "Choose the order" }))
    .toHaveFocus();
});
