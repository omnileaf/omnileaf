import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { Textarea } from "#lib/components/ui/textarea/index.ts";
import HistorySearchField from "#lib/history/HistorySearchField.svelte";
import NewCategoryDialog from "#lib/library/NewCategoryDialog.svelte";
import { followCorePlatform } from "#lib/page/platform.ts";
import LibrarySearchEntry from "#lib/search/LibrarySearchEntry.svelte";
import BookSearchField from "#lib/series-sections/BookSearchField.svelte";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

const NO_SHADOW = /^(?:none|(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?)+)$/;

const FIELDS: Record<string, () => Promise<Element>> = {
  "a text box": async () => {
    await render(Textarea, { "aria-label": "Summary" });
    return page.getByRole("textbox", { name: "Summary" }).element();
  },
  "a dialog's name field": async () => {
    await render(NewCategoryDialog, {
      isOpen: true,
      onAdd: () => {},
      onClose: () => {},
    });
    return page.getByRole("textbox").element();
  },
  "the library's search": async () => {
    await render(LibrarySearchEntry, { platform: "linux" });
    return groupOf(page.getByRole("searchbox").element());
  },
  "a series' book search": async () => {
    await render(BookSearchField, { search: "", onSearch: () => {} });
    return groupOf(page.getByRole("searchbox").element());
  },
  "the history's search": async () => {
    await render(HistorySearchField, {
      text: "",
      platform: "linux",
      look: "field",
      onFind: () => {},
    });
    return groupOf(page.getByRole("searchbox").element());
  },
};

function groupOf(input: Element): Element {
  const group = input.closest("[data-slot=input-group]");
  if (group === null) {
    throw new Error("the search box sits in no field");
  }
  return group;
}

beforeEach(async () => {
  await page.viewport(1280, 800);
  followCorePlatform("linux");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

for (const theme of ["light", "dark"] as const) {
  test.each(Object.entries(FIELDS))(
    `draws %s as an outlined, filled pill on linux in the ${theme} theme`,
    async (_, drawn) => {
      document.documentElement.dataset.theme = theme;

      const field = await drawn();
      const style = getComputedStyle(field);
      const isFocused = field.matches(":focus-within");

      expect(style.borderTopLeftRadius).toBe("22px");
      expect(style.borderTopColor).toBe(
        resolvedColour(isFocused ? "--primary" : "--input-border", "color"),
      );
      expect(style.backgroundColor).toBe(
        resolvedColour("--input-fill", "backgroundColor"),
      );
      expect(style.boxShadow).toMatch(NO_SHADOW);
    },
  );
}
