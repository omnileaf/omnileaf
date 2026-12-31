import { WindowWidth } from "#lib/page/breakpoints.ts";

let shared: WindowWidth | undefined;

/** The one window width watcher every glyph drawn for Android shares, made the first time an Android glyph needs it. */
export function androidGlyphWidth(): WindowWidth {
  shared ??= new WindowWidth({ isOwn: false });
  return shared;
}
