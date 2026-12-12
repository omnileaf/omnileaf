import { existsSync } from "node:fs";

import { expect, test } from "vitest";

import { LUCIDE_ALIAS } from "./lucide-alias.ts";

test("sends the package's own name to the Android glyphs", () => {
  expect(LUCIDE_ALIAS.find.test("@lucide/svelte")).toBe(true);
  expect(existsSync(LUCIDE_ALIAS.replacement)).toBe(true);
});

test("leaves Lucide's deeper paths to Lucide, so the glyphs can reach it", () => {
  expect(LUCIDE_ALIAS.find.test("@lucide/svelte/icons")).toBe(false);
  expect(LUCIDE_ALIAS.find.test("@lucide/svelte/icons/x")).toBe(false);
});
