import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import JumpToBookListHarness from "#lib/reader/JumpToBookListHarness.svelte";
import BookSearchField from "#lib/series-sections/BookSearchField.svelte";
import BookListingChoices from "#lib/series/BookListingChoices.svelte";

import { hidesSearchCancel } from "../../../tests/components/search-cancel";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";

const SOURCES = import.meta.glob<string>("/src/**/*.svelte", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Fields whose type comes through a spread, each with why it is no search field of its own. */
const SPREAD_FIELDS: Readonly<Record<string, string>> = {
  "/src/lib/components/ui/input/input.svelte":
    "the shared input, whose users write their type",
  "/src/lib/reader/ProgressSlider.svelte":
    "a range, its literal type written after the spread",
  "/src/lib/search/QuickOpen.svelte": "the combobox's props carry no type",
};

/** Find fields with no clear button of their own and no board drawing them typed in: other platforms keep the web view's. */
const ANDROID_ONLY = new Set([
  "/src/lib/reader/JumpToBookList.svelte",
  "/src/lib/series-sections/BookSearchField.svelte",
  "/src/lib/series/BookListingChoices.svelte",
]);

const FIELD_START = /<(?:input|Input)\b/g;
const PLATFORMS: readonly Platform[] = [
  "android",
  "ios",
  "windows",
  "macos",
  "linux",
];
const WIDE = { width: 1440, height: 900 } as const;
const PHONE = { width: 400, height: 800 } as const;
const SEARCHABLE_BOOKS = 20;
const JumpWithAppContext = WithAppContext<{
  platform: Platform;
  bookCount: number;
}>;

function tagFrom(source: string, start: number): string {
  let depth = 0;
  let quote: string | undefined;
  for (let at = start; at < source.length; at += 1) {
    const character = source[at];
    if (quote !== undefined) {
      quote = character === quote ? undefined : quote;
    } else if (depth === 0 && (character === '"' || character === "'")) {
      quote = character;
    } else if (character === "{") {
      depth += 1;
    } else if (character === "}") {
      depth -= 1;
    } else if (character === ">" && depth === 0) {
      return source.slice(start, at + 1);
    }
  }
  throw new Error("a field's tag never ends");
}

function fieldsOf(source: string): string[] {
  return [...source.matchAll(FIELD_START)].map(({ index }) =>
    tagFrom(source, index),
  );
}

function classTokensOf(field: string): string[] {
  return (
    field.match(/\bclass=(?:"[^"]*"|\{[^}]*\})/)?.[0].split(/[\s"{}]+/) ?? []
  );
}

function searchFields(): { path: string; field: string }[] {
  return Object.entries(SOURCES).flatMap(([path, source]) =>
    fieldsOf(source)
      .filter((field) => /\btype="search"/.test(field))
      .map((field) => ({ path, field })),
  );
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("finds the app's search fields", () => {
  expect(searchFields().length).toBeGreaterThanOrEqual(8);
});

test("writes every field's type as a word, or names why it comes through a spread", () => {
  const unread = Object.entries(SOURCES).flatMap(([path, source]) =>
    fieldsOf(source)
      .filter(
        (field) =>
          /\btype=\{/.test(field) ||
          (field.includes("{...") && !(path in SPREAD_FIELDS)),
      )
      .map(() => path),
  );

  expect(unread).toEqual([]);
});

test("hides the web view's clear button in every search field, on Android only where the field has no clear button of its own", () => {
  const wrong = searchFields()
    .filter(({ path, field }) => {
      const tokens = classTokensOf(field);
      return ANDROID_ONLY.has(path)
        ? !tokens.includes("android:no-search-cancel") ||
            tokens.includes("no-search-cancel")
        : !tokens.includes("no-search-cancel");
    })
    .map(({ path }) => path);

  expect(wrong).toEqual([]);
});

async function findFieldsOn(platform: Platform): Promise<Element[]> {
  followCorePlatform(platform);
  document.body.append(document.createElement("main"));
  await page.viewport(WIDE.width, WIDE.height);
  await render(BookSearchField, { search: "", onSearch: () => undefined });
  await render(BookListingChoices, {
    phone: undefined,
    listing: { shown: "all", direction: "ascending" },
    onChoose: () => undefined,
    search: "",
    onSearch: () => undefined,
    onShownCrowded: () => undefined,
    searchPlace: "besideShown",
    isSearching: true,
  });
  await page.viewport(PHONE.width, PHONE.height);
  await render(JumpWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: JumpToBookListHarness,
    pageProps: { platform, bookCount: SEARCHABLE_BOOKS },
  });
  const fields = (): Element[] => [
    ...document.querySelectorAll(
      'input[type="search"][aria-label="Find a book"]',
    ),
  ];
  await expect.poll(() => fields().length).toBe(3);
  return fields();
}

function hasOwnCloseButton(field: Element): boolean {
  return (
    field.parentElement?.querySelector('[aria-label="Close the search"]') !=
    null
  );
}

test.each(PLATFORMS)(
  "hides the web view's clear button in the Find a book fields on Android and beside a close button, here %s",
  async (platform) => {
    const fields = await findFieldsOn(platform);

    expect(fields.map(hidesSearchCancel)).toEqual(
      fields.map((field) => platform === "android" || hasOwnCloseButton(field)),
    );
  },
);
