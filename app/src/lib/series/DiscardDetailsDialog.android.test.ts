import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import DiscardDetailsDialog from "./DiscardDetailsDialog.svelte";
import type { EditedSeries } from "./edited-series.ts";

const PHONE = { width: 400, height: 800 } as const;
const TABLET = { width: 900, height: 1200 } as const;
const TYPED_TITLE = "The Harbour Gate";
const SERIES: EditedSeries = {
  id: "0190a3e4-0000-8000-8000-0000000000a1" as EditedSeries["id"],
  title: "Sample Series 04",
  cover: { kind: "none" },
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

async function titleAndNoteOn(
  platform: Platform,
  size: { readonly width: number; readonly height: number },
) {
  await page.viewport(size.width, size.height);
  followCorePlatform(platform);
  await render(DiscardDetailsDialog, {
    isOpen: true,
    series: SERIES,
    title: TYPED_TITLE,
    changed: ["title"],
    coverUrl: () => "",
    onDiscard: () => undefined,
    onKeepEditing: () => undefined,
  });
  const dialog = page.getByRole("alertdialog");
  await expect.element(dialog).toBeVisible();
  const colourOf = (element: Element) => getComputedStyle(element).color;
  return {
    title: colourOf(dialog.getByText(TYPED_TITLE).element()),
    heading: colourOf(dialog.getByRole("heading").element()),
    note: colourOf(
      dialog
        .getByText("The details stay as they were", { exact: false })
        .element(),
    ),
  };
}

test("names the series in ink in the discard dialog on an Android phone", async () => {
  const shown = await titleAndNoteOn("android", PHONE);

  expect(shown.title).toBe(shown.heading);
  expect(shown.title).not.toBe(shown.note);
});

for (const [platform, size] of [
  ["android", TABLET],
  ["linux", TABLET],
] as const) {
  test(`keeps the series name in ink on ${platform} at ${String(size.width)} px`, async () => {
    const shown = await titleAndNoteOn(platform, size);

    expect(shown.title).toBe(shown.heading);
  });
}
