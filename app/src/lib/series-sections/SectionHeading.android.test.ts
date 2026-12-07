import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import SectionHeading from "./SectionHeading.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function findButtonWhile(isFinding: boolean): Promise<string> {
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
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
