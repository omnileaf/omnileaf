import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { type Contrast, followContrast } from "#lib/page/display-modes.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  opaqueChannels,
  ratioOf,
} from "../../../tests/components/contrast-ratio";
import DeleteCategoryDialog from "./DeleteCategoryDialog.svelte";

const PHONE = { width: 414, height: 896 } as const;
const TABLET = { width: 900, height: 1200 } as const;
const MARK_RATIO = 3;
const BIN_SIZE = 24;

afterEach(async () => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  followContrast(undefined);
  document.body.replaceChildren();
  await page.viewport(PHONE.width, PHONE.height);
});

async function binOn(
  platform: Platform,
  size: { width: number; height: number },
): Promise<{ bin: Element; dialog: HTMLElement }> {
  followCorePlatform(platform);
  await page.viewport(size.width, size.height);
  await render(DeleteCategoryDialog, {
    props: {
      category: { id: "plan-to-read", name: "Plan to read", seriesCount: 2 },
      isBusy: false,
      onDelete: () => undefined,
      onCancel: () => undefined,
      onCloseAutoFocus: () => undefined,
    },
  });
  const ask = page.getByRole("alertdialog", { name: "Delete Plan to read?" });
  await expect.element(ask).toBeVisible();
  const dialog = ask.element() as HTMLElement;
  const bin = dialog.querySelector("svg, [data-icon]");
  if (bin === null) {
    throw new Error("the dialog draws no bin");
  }
  return { bin, dialog };
}

const SECONDARY = {
  "light/standard": "rgb(78, 100, 86)",
  "dark/standard": "rgb(180, 204, 187)",
  "light/medium": "rgb(51, 71, 59)",
  "dark/medium": "rgb(180, 204, 187)",
  "light/high": "rgb(20, 40, 29)",
  "dark/high": "rgb(211, 235, 218)",
} as const;

test.each(Object.entries(SECONDARY))(
  "draws the Delete dialog's bin in Material's secondary colour, at least 3 to 1 on the dialog, on an Android phone (%s)",
  async (mode, colour) => {
    const [theme, contrast] = mode.split("/") as [string, string];
    document.documentElement.dataset.theme = theme;
    followContrast(
      contrast === "standard" ? undefined : (contrast as Contrast),
    );
    const { bin, dialog } = await binOn("android", PHONE);
    const ink = getComputedStyle(bin).color;

    expect(ink).toBe(colour);
    expect(
      ratioOf(
        opaqueChannels([ink]),
        opaqueChannels([getComputedStyle(dialog).backgroundColor]),
      ),
    ).toBeGreaterThanOrEqual(MARK_RATIO);
  },
);

test("draws the Delete dialog's bin as large and in the same colour on an Android tablet as on a phone", async () => {
  const { bin } = await binOn("android", TABLET);

  expect(getComputedStyle(bin).color).toBe(SECONDARY["light/standard"]);
  expect(bin.getBoundingClientRect().width).toBe(BIN_SIZE);
});

test.each([
  ["Linux", "linux", TABLET, "oklch(0.577 0.245 27.325)"],
  ["an iPhone", "ios", PHONE, "oklch(0.577 0.245 27.325)"],
] as const)(
  "keeps the Delete dialog's bin colour on %s",
  async (_, platform, size, colour) => {
    const { bin } = await binOn(platform, size);

    expect(getComputedStyle(bin).color).toBe(colour);
  },
);
