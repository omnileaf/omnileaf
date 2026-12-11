import { byCodePoint } from "../src/lib/licences/order.ts";

const GLYPH_NAME = /^[A-Z][A-Za-z0-9]*$/u;

function wrapper(glyph: string, icon: string): string {
  return `<script lang="ts">
  import { ${glyph} as Lucide, type LucideProps } from "@lucide/svelte/icons";

  import MaterialOnAndroid from "../MaterialOnAndroid.svelte";

  let props: LucideProps = $props();
</script>

<MaterialOnAndroid {...props} lucide={Lucide} name="${icon}" />
`;
}

function barrel(glyphs: readonly string[]): string {
  const imports = glyphs.map(
    (glyph) => `import ${glyph}OnAndroid from "./${glyph}.svelte";\n`,
  );
  const exports = glyphs.map(
    (glyph) =>
      `export const ${glyph}: typeof Lucide.${glyph} = ${glyph}OnAndroid;\n`,
  );
  return [
    'import type * as Lucide from "@lucide/svelte/icons";\n',
    ...imports,
    '\nexport * from "@lucide/svelte/icons";\n',
    ...(exports.length === 0 ? [] : ["\n", ...exports]),
  ].join("");
}

/** Renders the files under `src/lib/icons/on-android/`, by path inside it: one wrapper per mapped glyph and the module `@lucide/svelte` resolves to. */
export function renderLucideWrappers(
  table: Readonly<Record<string, string>>,
): ReadonlyMap<string, string> {
  const glyphs = Object.keys(table).sort(byCodePoint);
  const misnamed = glyphs.find((glyph) => !GLYPH_NAME.test(glyph));
  if (misnamed !== undefined) {
    throw new Error(`"${misnamed}" is not a Lucide component name.`);
  }
  return new Map([
    ["index.ts", barrel(glyphs)],
    ...glyphs.map((glyph): [string, string] => [
      `${glyph}.svelte`,
      wrapper(glyph, table[glyph] ?? ""),
    ]),
  ]);
}
