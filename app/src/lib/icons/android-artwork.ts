import type { Platform } from "#lib/ipc/bindings.ts";

/** Loads the stylesheet that inlines every Android glyph's artwork, so the glyphs draw at first paint and no other platform downloads it. */
export async function loadAndroidArtwork(platform: Platform): Promise<void> {
  if (platform === "android") {
    await import("./material-symbols/android-icons.css");
  }
}
