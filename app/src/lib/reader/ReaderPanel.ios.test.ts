import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import {
  type DisplayModes,
  followDisplayModes,
} from "#lib/page/display-modes.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { contrastOverLayers } from "../../../tests/components/composited-contrast";

import ReaderPanelHarness from "./ReaderPanelHarness.svelte";

const PHONE = { width: 390, height: 844 };
const PAGES = ["#ffffff", "#000000"] as const;
const LOOKS = [
  {
    name: "dark controls",
    theme: "light",
    controls: "dark",
    glass: "rgba(0, 0, 0, 0.61)",
  },
  {
    name: "light controls",
    theme: "light",
    controls: "matchApp",
    glass: "rgba(255, 255, 255, 0.85)",
  },
  {
    name: "controls in the dark theme",
    theme: "dark",
    controls: "matchApp",
    glass: "rgba(0, 0, 0, 0.61)",
  },
] as const;
const MODES = [
  { name: "Increase Contrast", contrast: "more", transparency: undefined },
  {
    name: "Reduce Transparency",
    contrast: undefined,
    transparency: "reduced",
  },
] as const;
const TEXT_CONTRAST = 4.5;

async function openPanel(
  theme: "light" | "dark",
  controls: "dark" | "matchApp",
  modes: DisplayModes = { contrast: undefined, transparency: undefined },
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform("ios");
  followDisplayModes(modes);
  document.documentElement.dataset.theme = theme;
  await page.viewport(PHONE.width, PHONE.height);
  await render(ReaderPanelHarness, { platform: "ios", controls });
}

function pagesCapsule(): HTMLElement {
  return page.getByRole("group", { name: "Pages" }).element() as HTMLElement;
}

function expectReadable(ground: Element, ink: Element, backing: string): void {
  expect(
    contrastOverLayers(
      getComputedStyle(ink).color,
      [getComputedStyle(ground).backgroundColor],
      backing,
    ),
    ink.textContent,
  ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
}

function countOn(capsule: Element): Element {
  const count = capsule.querySelector("[data-reader-count]");
  if (count === null) {
    throw new Error("the pages capsule drew no count");
  }
  return count;
}

afterEach(() => {
  followDisplayModes({ contrast: undefined, transparency: undefined });
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

for (const look of LOOKS) {
  test(`fills the iPhone's pages capsule with the reader glass for ${look.name}`, async () => {
    await openPanel(look.theme, look.controls);

    expect(getComputedStyle(pagesCapsule()).backgroundColor).toBe(look.glass);
  });

  for (const backing of PAGES) {
    test(`reads the iPhone's page count at 4.5 to 1 on the reader glass for ${look.name} over a ${backing} page`, async () => {
      await openPanel(look.theme, look.controls);
      const capsule = pagesCapsule();

      expectReadable(capsule, countOn(capsule), backing);
    });

    test(`reads the iPhone's nearby page numbers at 4.5 to 1 on their glass plate for ${look.name} over a ${backing} page`, async () => {
      await openPanel(look.theme, look.controls);
      (page.getByRole("slider").element() as HTMLElement).focus();
      const list = page.getByRole("list", { name: "Nearby pages" });
      await expect.element(list).toBeVisible();
      const plate = list.element().parentElement;
      const labels = [...list.element().querySelectorAll("button span")].filter(
        (label) => label.textContent.trim() !== "",
      );

      expect(labels.length).toBeGreaterThan(1);
      for (const label of labels) {
        expectReadable(plate ?? document.body, label, backing);
      }
    });

    for (const mode of MODES) {
      test(`reads the iPhone's page count at 4.5 to 1 with ${mode.name} for ${look.name} over a ${backing} page`, async () => {
        await openPanel(look.theme, look.controls, mode);
        const capsule = pagesCapsule();

        expectReadable(capsule, countOn(capsule), backing);
      });
    }
  }
}
