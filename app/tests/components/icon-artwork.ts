import "../../src/lib/icons/material-symbols/android-icons.css";

import { svgDataUri } from "../../scripts/icon-css.ts";

const MATERIAL = import.meta.glob<string>(
  "../../src/lib/icons/material-symbols/*.svg",
  { query: "?raw", import: "default", eager: true },
);

/** What an icon's mask holds for a piece of artwork: Android's inlined artwork, or the file's path on every other platform. */
export function drawnAs(artwork: string): string {
  if (!artwork.startsWith("material-symbols/")) return artwork;
  const svg = Object.entries(MATERIAL).find(([path]) =>
    path.endsWith(`/${artwork}`),
  )?.[1];
  if (svg === undefined) throw new Error(`No artwork at ${artwork}.`);
  return svgDataUri(svg);
}
