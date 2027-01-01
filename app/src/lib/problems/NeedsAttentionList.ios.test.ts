import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { compositedContrast } from "../../../tests/components/contrast-ratio";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import NeedsAttentionList from "./NeedsAttentionList.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const ORANGE = "rgb(255, 146, 48)";
const MIN_MARK_CONTRAST = 3;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function warningIconOn(
  platform: Platform,
  theme: "light" | "dark",
  viewport: typeof PHONE,
): Promise<Element> {
  await page.viewport(viewport.width, viewport.height);
  document.documentElement.dataset.theme = theme;
  followCorePlatform(platform);
  const screen = await render(NeedsAttentionList, {
    props: {
      problems: [{ kind: "lowSpace", freeBytes: 2_000_000_000 }],
      context: { usesStandIns: false, device: "computer" },
      onFix: () => undefined,
    },
  });
  const icon = screen.container.querySelector("[data-slot=item-media]");
  if (icon === null) {
    throw new Error("the problem drew no icon");
  }
  return icon;
}

test.each([
  ["an iPhone", PHONE],
  ["an iPad", TABLET],
])("warns in orange on %s in the dark theme", async (_, viewport) => {
  const icon = await warningIconOn("ios", "dark", viewport);

  expect(getComputedStyle(icon).color).toBe(ORANGE);
  expect(
    compositedContrast(icon, [
      resolvedColour("--native-color-group", "backgroundColor"),
    ]),
  ).toBeGreaterThanOrEqual(MIN_MARK_CONTRAST);
});

test.each([
  ["an iPhone", PHONE],
  ["an iPad", TABLET],
])(
  "keeps the warning's dark brown on %s in the light theme",
  async (_, viewport) => {
    const icon = await warningIconOn("ios", "light", viewport);

    expect(getComputedStyle(icon).color).toBe(
      resolvedColour("--color-on-warning", "color"),
    );
  },
);

test.each<[string, Platform, typeof PHONE, string]>([
  ["an Android tablet", "android", TABLET, "--color-muted"],
  ["an Android phone", "android", PHONE, "--color-muted"],
])(
  "keeps the icon's colour on %s in the dark theme",
  async (_, os, viewport, colour) => {
    const icon = await warningIconOn(os, "dark", viewport);

    expect(getComputedStyle(icon).color).toBe(resolvedColour(colour, "color"));
  },
);
