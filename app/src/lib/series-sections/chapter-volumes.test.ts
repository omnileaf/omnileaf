import { expect, test } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";

import { foldsChapterVolumes } from "./chapter-volumes";

test.each<[Platform, WidthClass, boolean]>([
  ["android", "compact", true],
  ["android", "expanded", false],
  ["linux", "expanded", true],
  ["windows", "expanded", false],
  ["macos", "expanded", false],
  ["ios", "compact", false],
])(
  "says whether %s draws a volume of chapters as one cover in a %s window",
  (platform, width, folds) => {
    expect(foldsChapterVolumes(platform, width)).toBe(folds);
  },
);
