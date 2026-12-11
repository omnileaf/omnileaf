import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { expect, test } from "vitest";

import map from "../src/lib/icons/icon-map.json" with { type: "json" };
import {
  ANDROID_GLYPHS,
  LUCIDE_ON_ANDROID,
  LUCIDE_ON_ANDROID_NOT_DRAWN_IN_THE_DESIGNS,
  LUCIDE_WAITING_FOR_ANDROID,
  SHARING_A_MEANING,
} from "../src/lib/icons/lucide-on-android.ts";

const SOURCE = new URL("../src/", import.meta.url).pathname;
const ICONS = "lib/icons/";
const LUCIDE_IMPORT =
  /(?:import|export)\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"@lucide\/svelte"/gu;
const OTHER_LUCIDE_IMPORT =
  /(?:import\s+(?:\*\s+as\s+\w+|\w+)\s+from|export\s*\*(?:\s*as\s+\w+)?\s*from|import\(|from)\s*"@lucide\/svelte(?:\/[^"]*)?"/gu;
const LUCIDE_TYPES = new Set(["IconProps", "LucideIcon", "LucideProps"]);

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:svelte|ts)$/u.test(entry.name) ? [path] : [];
  });
}

function importedGlyphs(text: string): string[] {
  return [...text.matchAll(LUCIDE_IMPORT)].flatMap(([, names = ""]) =>
    names
      .split(",")
      .map(
        (name) =>
          name
            .trim()
            .split(/\s+as\s+/u)[0]
            ?.trim() ?? "",
      )
      .filter((name) => name !== "" && !name.startsWith("type "))
      .filter((name) => !LUCIDE_TYPES.has(name)),
  );
}

const files = sourceFiles(SOURCE).map((path) => ({
  path: relative(SOURCE, path),
  text: readFileSync(path, "utf8"),
}));
const imported = new Set(files.flatMap(({ text }) => importedGlyphs(text)));

test("finds the app's Lucide glyphs", () => {
  expect(imported).toContain("Search");
});

test("gives every Lucide glyph the app draws a Material Symbols counterpart or a place on the waiting list", () => {
  const accounted = new Set([
    ...Object.keys(ANDROID_GLYPHS),
    ...LUCIDE_WAITING_FOR_ANDROID,
  ]);

  expect([...imported].filter((name) => !accounted.has(name))).toEqual([]);
});

test("reaches Lucide only by named imports of the package itself, outside the icons", () => {
  const otherImports = files
    .filter(({ path }) => !path.startsWith(ICONS))
    .flatMap(({ path, text }) =>
      [...text.matchAll(OTHER_LUCIDE_IMPORT)]
        .map(([found]) => found)
        .filter((found) => !/^from\s*"@lucide\/svelte"$/u.test(found))
        .map((found) => `${path}: ${found}`),
    );

  expect(otherImports).toEqual([]);
});

test("keeps no glyph both mapped and waiting", () => {
  expect(
    LUCIDE_WAITING_FOR_ANDROID.filter((name) =>
      Object.hasOwn(ANDROID_GLYPHS, name),
    ),
  ).toEqual([]);
});

test("keeps no glyph both drawn and not drawn in the designs", () => {
  expect(
    Object.keys(LUCIDE_ON_ANDROID_NOT_DRAWN_IN_THE_DESIGNS).filter((name) =>
      Object.hasOwn(LUCIDE_ON_ANDROID, name),
    ),
  ).toEqual([]);
});

test("lists no glyph the app no longer draws", () => {
  expect(
    [...Object.keys(ANDROID_GLYPHS), ...LUCIDE_WAITING_FOR_ANDROID].filter(
      (name) => !imported.has(name),
    ),
  ).toEqual([]);
});

test("maps every counterpart to a shared icon with Material Symbols artwork", () => {
  const icons: Record<string, { readonly material?: string }> = map;

  expect(
    Object.values(ANDROID_GLYPHS).filter(
      (name) => icons[name]?.material === undefined,
    ),
  ).toEqual([]);
});

test("counts a glyph a file passes on with a re-export", () => {
  expect(
    importedGlyphs('export { Trash, X as Close } from "@lucide/svelte";'),
  ).toEqual(["Trash", "X"]);
});

test("names every glyph that shares another glyph's artwork, with its reason", () => {
  const icons: Record<string, { readonly material?: string }> = map;
  const artworkOf = (name: string): string | undefined => icons[name]?.material;
  const glyphs = Object.entries(ANDROID_GLYPHS);
  const sharing = glyphs
    .filter(([glyph, name]) =>
      glyphs.some(
        ([other, otherName]) =>
          other !== glyph && artworkOf(otherName) === artworkOf(name),
      ),
    )
    .map(([glyph]) => glyph);
  const reasons: Readonly<Record<string, string>> = SHARING_A_MEANING;

  expect(sharing.filter((glyph) => !reasons[glyph])).toEqual([]);
  expect(
    Object.keys(reasons).filter((glyph) => !sharing.includes(glyph)),
  ).toEqual([]);
});
