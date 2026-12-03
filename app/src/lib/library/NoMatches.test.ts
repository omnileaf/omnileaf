import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { OWN_NAME } from "#lib/screenshot-mode/stand-ins.ts";

import { NEW_LIBRARY_LISTING, withReadState } from "./library-listing";
import NoMatches from "./NoMatches.svelte";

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
