import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import FolderCard from "./FolderCard.svelte";
import ManyFoldersToast from "./ManyFoldersToast.svelte";
import { manyFoldersCardOf } from "./missing-folder-card.ts";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

for (const platform of ["android", "ios"] satisfies Platform[]) {
  test(`counts many missing folders in one card that opens Needs attention on ${platform}`, async () => {
    followCorePlatform(platform);
    await page.viewport(412, 915);
    const show = vi.fn();
    const dismiss = vi.fn();

    await render(FolderCard, {
      props: { content: manyFoldersCardOf(1456, show), onDismiss: dismiss },
    });
    await page.getByRole("button", { name: "See which" }).click();
    await page.getByRole("button", { name: "Dismiss" }).click();

    await expect
      .element(page.getByText("1,456 folders need attention"))
      .toBeVisible();
    expect(show).toHaveBeenCalledOnce();
    expect(dismiss).toHaveBeenCalledOnce();
  });
}

for (const platform of ["android", "macos", "windows"] satisfies Platform[]) {
  test(`counts many missing folders in one notice that opens Needs attention on ${platform}`, async () => {
    followCorePlatform(platform);
    await page.viewport(1280, 800);
    const show = vi.fn();
    const dismiss = vi.fn();

    await render(ManyFoldersToast, {
      props: { count: 456, onShow: show, onDismiss: dismiss },
    });
    await page.getByRole("button", { name: "See which" }).click();
    await page.getByRole("button", { name: "Dismiss" }).click();

    await expect
      .element(page.getByText("456 folders need attention"))
      .toBeVisible();
    expect(show).toHaveBeenCalledOnce();
    expect(dismiss).toHaveBeenCalledOnce();
  });
}
