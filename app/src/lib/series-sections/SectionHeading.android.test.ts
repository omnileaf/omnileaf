import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import SectionHeading from "./SectionHeading.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

async function findButtonWhile(
  isFinding: boolean,
  platform: Platform = "android",
  screen = PHONE,
): Promise<string> {
  await page.viewport(screen.width, screen.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(SectionHeading, {
    id: "books",
    fieldId: "find",
    heading: { title: "8 books", line: "2 read" },
    isFinding,
    isSorting: false,
    onFind: () => undefined,
    onSortAndFilter: () => undefined,
  });
  return getComputedStyle(
    page.getByRole("button", { name: "Find a book" }).element(),
  ).color;
}

test("lights Find a book in the accent ink while a book is being found", async () => {
  const colour = await findButtonWhile(true);

  expect(colour).toBe(
    resolvedColour("--native-color-on-button-plain", "color"),
  );
});

test("keeps Find a book in the muted ink while no book is being found", async () => {
  const colour = await findButtonWhile(false);

  expect(colour).toBe(resolvedColour("--muted-foreground", "color"));
});

test.each([
  ["ios", PHONE],
  ["linux", DESKTOP],
] as const)(
  "keeps Find a book in its resting ink while a book is being found on %s",
  async (platform, screen) => {
    const resting = await findButtonWhile(false, platform, screen);
    document.body.replaceChildren();

    const finding = await findButtonWhile(true, platform, screen);

    expect(finding).toBe(resting);
  },
);
