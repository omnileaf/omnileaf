import { expect, test } from "vitest";

import {
  displayModeSetting,
  KIT_SURFACE_PROJECTS,
} from "../visual/kit/kit-projects.ts";

test("draws the kit page plainly and in each platform's display modes", () => {
  const drawn = KIT_SURFACE_PROJECTS.map(({ name, use }) => [
    name,
    use.kitPlatform,
    use.displayMode === undefined ? null : displayModeSetting(use.displayMode),
  ]);

  expect(drawn).toEqual([
    ["ios", "ios", null],
    ["android", "android", null],
    ["ios-more-contrast", "ios", "contrast=more"],
    ["ios-reduced-transparency", "ios", "transparency=reduced"],
    ["android-medium-contrast", "android", "contrast=medium"],
    ["android-high-contrast", "android", "contrast=high"],
  ]);
});
