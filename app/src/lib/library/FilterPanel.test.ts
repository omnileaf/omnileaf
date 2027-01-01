import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { OWN_NAME } from "#lib/screenshot-mode/stand-ins.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import FilterPanel from "./FilterPanel.svelte";
import { NEW_LIBRARY_LISTING } from "./library-listing";

const BOLD = "600";

async function openPanelOn(platform: Platform) {
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(1280, 800);
  await render(FilterPanel, {
    id: "filters",
    listing: NEW_LIBRARY_LISTING,
    choices: {
      formats: ["comic"],
      languages: [],
      tags: ["one", "two", "three", "four"],
      ratesAdult: true,
      keepsBookmarks: true,
      smart: ["forgotten"],
    },
    tagName: OWN_NAME,
    matching: 1240,
    headHeight: 0,
    onChoose: () => undefined,
    onClose: () => undefined,
  });
}

function styleOf(element: Element): CSSStyleDeclaration {
  return getComputedStyle(element);
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test("sets the number of matching series apart from its words on Linux", async () => {
  await openPanelOn("linux");

  await expect
    .element(page.getByRole("status"))
    .toHaveTextContent("1,240 series match");
  expect(
    styleOf(page.getByText("1,240", { exact: true }).element()),
  ).toHaveProperty("fontWeight", BOLD);
});

test("draws More tags like the tags beside it on Linux", async () => {
  await openPanelOn("linux");

  const tag = styleOf(page.getByRole("button", { name: "one" }).element());
  const more = styleOf(
    page.getByRole("button", { name: "More tags" }).element(),
  );

  expect(more.backgroundColor).toBe(tag.backgroundColor);
  expect(more.borderColor).toBe(tag.borderColor);
  expect(more.height).toBe(tag.height);
});

test("heads the smart filters in grey on Linux", async () => {
  await openPanelOn("linux");

  const heading = page.getByRole("heading", { name: "Smart filters" });

  expect(styleOf(heading.element()).color).toBe(
    resolvedColour("--color-muted", "color"),
  );
});

test("keeps the words under 18+ in sight on Windows", async () => {
  await openPanelOn("windows");

  await expect
    .element(page.getByText("Adult age rating, or marked by hand."))
    .toBeVisible();
});
