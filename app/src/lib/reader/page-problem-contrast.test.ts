import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { contrastOverLayers } from "../../../tests/components/composited-contrast";

import { PAGE_CELLS, READER_GROUNDS } from "./page-surface.ts";
import PageProblem from "./PageProblem.svelte";
import {
  READER_BACKGROUNDS,
  type ReaderBackground,
} from "./reader-settings.svelte.ts";

const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const DEVICES: readonly (readonly [string, Platform, typeof WIDE])[] = [
  ["Linux", "linux", WIDE],
  ["macOS", "macos", WIDE],
  ["Windows", "windows", WIDE],
  ["an Android tablet", "android", WIDE],
  ["an iPad", "ios", WIDE],
  ["an Android phone", "android", PHONE],
  ["an iPhone", "ios", PHONE],
];
const THEMES = [
  { app: "light", controls: "matchApp" },
  { app: "light", controls: "dark" },
  { app: "dark", controls: "matchApp" },
] as const;
const PAGE = 14;
const TEXT_CONTRAST = 4.5;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

function groundsOf(background: ReaderBackground) {
  return [
    { ground: READER_GROUNDS[background], surface: background },
    PAGE_CELLS[background],
  ] as const;
}

const SURFACES = READER_BACKGROUNDS.flatMap(groundsOf);

async function showOn(
  { ground, surface }: (typeof SURFACES)[number],
  controls: (typeof THEMES)[number]["controls"],
  state: { failedPage?: number; slowPage?: number },
) {
  document.body.replaceChildren();
  const reader = document.createElement("main");
  if (controls === "dark") {
    reader.dataset.theme = "dark";
  }
  reader.className = `text-on-reader ${ground}`;
  document.body.append(reader);
  const screen = await render(PageProblem, {
    target: reader,
    props: {
      failedPage: state.failedPage,
      retryingPage: undefined,
      slowPage: state.slowPage,
      isLate: false,
      surface,
      bookTitle: "Volume 3",
      onTryAgain: () => undefined,
      onNextPage: () => undefined,
      onFocusLeft: () => undefined,
    },
  });
  return { reader, screen };
}

function inkContrast(element: Element, reader: Element): number {
  const { backgroundColor, color } = getComputedStyle(element);
  return contrastOverLayers(
    color,
    [backgroundColor],
    getComputedStyle(reader).backgroundColor,
  );
}

for (const [device, platform, size] of DEVICES) {
  for (const { app, controls } of THEMES) {
    test(`keeps a page that can't be shown or is slow readable on ${device} with the app ${app} and the controls ${controls}`, async () => {
      followCorePlatform(platform);
      document.documentElement.dataset.theme = app;
      await page.viewport(size.width, size.height);

      for (const surface of SURFACES) {
        const failed = await showOn(surface, controls, { failedPage: PAGE });
        const parts = {
          tryAgain: failed.screen.getByRole("button", { name: "Try again" }),
          nextPage: failed.screen.getByRole("button", { name: "Next page" }),
          title: failed.screen.getByRole("heading"),
          words: failed.screen.getByText(/^Page 15 may be damaged/),
        };
        for (const [name, part] of Object.entries(parts)) {
          expect(
            inkContrast(part.element(), failed.reader),
            `${name} on ${surface.ground}`,
          ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        }

        const slow = await showOn(surface, controls, { slowPage: PAGE });
        expect(
          inkContrast(
            slow.screen.getByText("Loading page 15").element(),
            slow.reader,
          ),
          `loading on ${surface.ground}`,
        ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      }
    });
  }
}
