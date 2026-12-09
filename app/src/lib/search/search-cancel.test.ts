import { expect, test } from "vitest";

const SOURCES = import.meta.glob<string>("/src/**/*.svelte", {
  query: "?raw",
  import: "default",
  eager: true,
});

const SEARCH_TYPE = /\btype="search"/g;
const FIELD_START = /<(?:input|Input)\b/g;
const HIDES_CANCEL = /\bno-search-cancel\b/;

function searchFieldsOf(source: string): string[] {
  return [...source.matchAll(SEARCH_TYPE)].map(({ index }) => {
    const start = [...source.slice(0, index).matchAll(FIELD_START)].at(
      -1,
    )?.index;
    const end = source.indexOf("/>", index);
    return source.slice(start ?? index, end === -1 ? undefined : end);
  });
}

test("finds the app's search fields", () => {
  const fields = Object.values(SOURCES).flatMap(searchFieldsOf);

  expect(fields.length).toBeGreaterThanOrEqual(8);
});

test("every search field hides the web view's own clear button", () => {
  const missing = Object.entries(SOURCES).flatMap(([path, source]) =>
    searchFieldsOf(source)
      .filter((field) => !HIDES_CANCEL.test(field))
      .map(() => path),
  );

  expect(missing).toEqual([]);
});
