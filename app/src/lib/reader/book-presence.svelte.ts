import { createContext } from "svelte";

import type { Theme } from "#lib/appearance/theme.ts";

export class BookPresence {
  isOpen = $state(false);
  isBeingRead = $state(false);
  androidStatusBarTheme = $state<Theme | null>(null);
}

export const [getBookPresence, setBookPresence] = createContext<BookPresence>();
