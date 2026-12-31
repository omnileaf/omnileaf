import { WindowWidth } from "#lib/page/breakpoints.ts";

let shared: WindowWidth | undefined;

/** The one window width watcher every glyph a phone draws its own way shares, made the first time such a glyph needs it. */
export function phoneGlyphWidth(): WindowWidth {
  shared ??= new WindowWidth({ isOwn: false });
  return shared;
}
