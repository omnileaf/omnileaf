import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";
import { OWN_NAME } from "#lib/screenshot-mode/stand-ins.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import { NEW_LIBRARY_LISTING, withReadState } from "./library-listing";
import NoMatches from "./NoMatches.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

test("names three filters with no comma before and", async () => {
  const unread = withReadState(NEW_LIBRARY_LISTING, "unread").filter;

  await render(NoMatches, {
    filter: { ...unread, languages: ["ja"], smart: ["quickReads"] },
    tagName: OWN_NAME,
    onClear: vi.fn(),
  });

  await expect
    .element(
      page.getByText(
        "Unread, Japanese and Quick reads together leave nothing. Your library hasn’t changed.",
      ),
    )
    .toBeVisible();
});

test("draws Clear all filters' outline inside the button on an Android phone", async () => {
  await page.viewport(390, 844);
  followCorePlatform("android");
  const unread = withReadState(NEW_LIBRARY_LISTING, "unread").filter;

  await render(NoMatches, {
    filter: unread,
    tagName: OWN_NAME,
    onClear: vi.fn(),
  });
  const clear = page
    .getByRole("button", { name: "Clear all filters" })
    .element();
  const style = getComputedStyle(clear);

  expect(style.borderTopWidth).toBe("0px");
  expect(style.boxShadow).toContain(
    `${resolvedColour("--native-color-button-outline-edge", "color")} 0px 0px 0px 1px inset`,
  );
});
