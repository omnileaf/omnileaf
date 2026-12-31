import { createContext } from "svelte";

import type { Theme } from "#lib/appearance/theme.ts";

import type { ReaderBackground } from "./reader-settings.svelte.ts";

export class BookPresence {
  isOpen = $state(false);
  isBeingRead = $state(false);
  /** The theme the reader's controls keep whatever the app's is. */
  controlsTheme = $state<Theme | undefined>();
  androidStatusBarTheme = $state<Theme | null>(null);
  /** What the pages of the book read last lie on. */
  ground = $state<ReaderBackground>();
}

export const [getBookPresence, setBookPresence] = createContext<BookPresence>();
