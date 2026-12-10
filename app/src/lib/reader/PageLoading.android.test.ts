import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { contrastOverLayers } from "../../../tests/components/composited-contrast";

import PageLoading from "./PageLoading.svelte";
import {
  READER_BACKGROUNDS,
  type ReaderBackground,
} from "./reader-settings.svelte.ts";

const PHONE = { width: 390, height: 844 };
const LABEL = "Loading page 1";
const TEXT_CONTRAST = 4.5;
const INDICATOR_CONTRAST = 3;
const GROUND_CLASSES = {
  black: "bg-reader-black",
  grey: "bg-reader-grey",
  white: "bg-reader-white",
} as const satisfies Record<ReaderBackground, string>;
const APP_THEMES = ["light", "dark"] as const;
const CONTROLS = ["dark", "matchApp"] as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function showBookLoading(
  background: ReaderBackground,
  appTheme: (typeof APP_THEMES)[number],
  controls: (typeof CONTROLS)[number],
) {
  followCorePlatform("android");
  document.documentElement.dataset.theme = appTheme;
  await page.viewport(PHONE.width, PHONE.height);
  const reader = document.createElement("main");
  if (controls === "dark") {
    reader.dataset.theme = "dark";
  }
  reader.className = `text-on-reader ${GROUND_CLASSES[background]}`;
  document.body.append(reader);
  const screen = await render(PageLoading, {
    target: reader,
    props: { label: LABEL, surface: background },
  });
  return { screen, ground: getComputedStyle(reader).backgroundColor };
}

for (const background of READER_BACKGROUNDS) {
  for (const appTheme of APP_THEMES) {
    for (const controls of CONTROLS) {
      test(`keeps a loading book readable on the ${background} reader background with the app ${appTheme} and the controls ${controls}`, async () => {
        const { screen, ground } = await showBookLoading(
          background,
          appTheme,
          controls,
        );

        const label = screen.getByText(LABEL).element();
        const indicator = screen.container.querySelector(
          "[data-slot=loading-indicator]",
        );
        if (indicator === null) {
          throw new Error("the loading book drew no loading indicator");
        }

        expect(
          contrastOverLayers(getComputedStyle(label).color, [], ground),
        ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        expect(
          contrastOverLayers(getComputedStyle(indicator).color, [], ground),
        ).toBeGreaterThanOrEqual(INDICATOR_CONTRAST);
      });
    }
  }
}
