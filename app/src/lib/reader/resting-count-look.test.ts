import { afterEach, expect, test } from "vitest";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { contrastOverLayers } from "../../../tests/components/composited-contrast";
import {
  opaqueChannels,
  ratioOf,
} from "../../../tests/components/contrast-ratio";

import {
  type CountedView,
  restingCountLook,
  zoomPillLook,
} from "./resting-count-look.ts";

const BODY_TEXT_CONTRAST = 4.5;
const ELEVATION_TWO =
  /rgba\(0, 0, 0, 0\.3\) 0px 1px 2px 0px, rgba\(0, 0, 0, 0\.15\) 0px 2px 6px 2px$/u;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

function drawnPill(
  platform: Platform,
  width: "compact" | "medium" | "expanded",
  view: CountedView,
  theme: "light" | "dark",
): CSSStyleDeclaration {
  followCorePlatform(platform);
  document.documentElement.dataset.theme = theme;
  const pill = document.createElement("span");
  pill.className = restingCountLook(platform, width, view).pill;
  pill.textContent = "15 / 192";
  document.body.append(pill);
  return getComputedStyle(pill);
}

test.each(["light", "dark"] as const)(
  "raises an Android phone's paged count to elevation 2 and keeps its words legible on its own fill, %s",
  (theme) => {
    const pill = drawnPill("android", "compact", "pages", theme);

    expect(pill.boxShadow).toMatch(ELEVATION_TWO);
    expect(
      ratioOf(
        opaqueChannels([pill.color]),
        opaqueChannels([pill.backgroundColor]),
      ),
    ).toBeGreaterThanOrEqual(BODY_TEXT_CONTRAST);
  },
);

test.each<[string, Platform, "compact" | "medium" | "expanded", CountedView]>([
  ["an Android phone's long strip", "android", "compact", "strip"],
  ["an Android tablet", "android", "medium", "pages"],
  ["an iPhone", "ios", "compact", "pages"],
  ["Windows", "windows", "expanded", "pages"],
  ["a Mac", "macos", "expanded", "pages"],
])(
  "keeps Android's elevation 2 off the resting count on %s",
  (_, platform, width, view) => {
    expect(drawnPill(platform, width, view, "light").boxShadow).not.toMatch(
      ELEVATION_TWO,
    );
  },
);

test.each<[string, Platform, "compact" | "medium" | "expanded"]>([
  ["an Android tablet", "android", "medium"],
  ["Windows", "windows", "expanded"],
  ["a Mac", "macos", "expanded"],
])(
  "keeps the zoom pill 20 tall with 8 px corners and no shadow on %s",
  (_, platform, width) => {
    followCorePlatform(platform);
    const pill = document.createElement("span");
    pill.className = zoomPillLook(platform, width);
    pill.textContent = "200% · Double-tap to fit";
    document.body.append(pill);
    pill.style.display = "inline-block";

    const style = getComputedStyle(pill);

    expect(pill.getBoundingClientRect().height).toBe(20);
    expect(style.borderTopLeftRadius).toBe("8px");
    expect(style.boxShadow).toBe("none");
  },
);

test.each([
  ["light", "white"],
  ["light", "black"],
  ["dark", "white"],
  ["dark", "black"],
] as const)(
  "draws the iPhone's zoom pill as a round capsule legible in %s controls over a %s page",
  (theme, page) => {
    followCorePlatform("ios");
    document.documentElement.dataset.theme = theme;
    const pill = document.createElement("span");
    pill.className = zoomPillLook("ios", "compact");
    pill.textContent = "200% · Double-tap to fit";
    pill.style.display = "inline-block";
    document.body.append(pill);
    const style = getComputedStyle(pill);

    expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(
      pill.getBoundingClientRect().height / 2,
    );
    expect(
      contrastOverLayers(style.color, [style.backgroundColor], page),
    ).toBeGreaterThanOrEqual(BODY_TEXT_CONTRAST);
  },
);
