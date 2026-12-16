import { describe, expect, it } from "vitest";

import { chapterBookLine } from "./chapter-book-line";

describe("chapterBookLine", () => {
  it("names the volume a chapter is read inside after its series", () => {
    expect([
      chapterBookLine("Sample Series 04", 3),
      chapterBookLine("Sample Series 02", null),
    ]).toEqual(["Sample Series 04 · Volume 3", "Sample Series 02"]);
  });
});
