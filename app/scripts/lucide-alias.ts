import { fileURLToPath } from "node:url";

import type { Alias } from "vite";

/** Every `@lucide/svelte` import reaches the generated glyphs that draw Material Symbols on an Android phone; deeper paths such as `@lucide/svelte/icons` still reach Lucide itself. */
export const LUCIDE_ALIAS = {
  find: /^@lucide\/svelte$/u,
  replacement: fileURLToPath(
    new URL("../src/lib/icons/on-android/index.ts", import.meta.url),
  ),
} as const satisfies Alias;
