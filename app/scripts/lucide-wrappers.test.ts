import { expect, test } from "vitest";

import { ANDROID_GLYPHS } from "../src/lib/icons/lucide-on-android.ts";
import { renderLucideWrappers } from "./lucide-wrappers.ts";

const COMMITTED = import.meta.glob<string>(["../src/lib/icons/on-android/*"], {
  query: "?raw",
  import: "default",
  eager: true,
});

test("wraps a glyph in the Android component under the shared icon's name", () => {
  const files = renderLucideWrappers({ Trash: "trash" });

  expect(files.get("Trash.svelte")).toBe(`<script lang="ts">
  import { Trash as Lucide, type LucideProps } from "@lucide/svelte/icons";

  import MaterialOnAndroid from "../MaterialOnAndroid.svelte";

  let props: LucideProps = $props();
</script>

<MaterialOnAndroid {...props} lucide={Lucide} name="trash" />
`);
});

test("exports every Lucide glyph, each wrapped one typed as Lucide's own", () => {
  const files = renderLucideWrappers({ X: "x", Search: "search" });

  expect(files.get("index.ts"))
    .toBe(`import type * as Lucide from "@lucide/svelte/icons";
import SearchOnAndroid from "./Search.svelte";
import XOnAndroid from "./X.svelte";

export * from "@lucide/svelte/icons";

export const Search: typeof Lucide.Search = SearchOnAndroid;
export const X: typeof Lucide.X = XOnAndroid;
`);
});

test("refuses a name that is not a Lucide component's", () => {
  expect(() => renderLucideWrappers({ "x-mark": "x" })).toThrow(
    '"x-mark" is not a Lucide component name.',
  );
});

test("matches the committed wrappers, so a change to the table is regenerated", () => {
  const committed = Object.fromEntries(
    Object.entries(COMMITTED).map(([path, text]) => [
      path.replace("../src/lib/icons/on-android/", ""),
      text,
    ]),
  );

  expect(committed).toEqual(
    Object.fromEntries(renderLucideWrappers(ANDROID_GLYPHS)),
  );
});
