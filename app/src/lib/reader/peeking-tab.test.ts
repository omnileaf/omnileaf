import { describe, expect, it } from "vitest";

import { roomForPeek } from "./peeking-tab.ts";

const ROW = 336;

function shareShown(
  tabWidths: readonly number[],
  row: number,
  room: number,
): number {
  let start = 0;
  for (const width of tabWidths) {
    const roomy = width + 2 * room;
    if (start + roomy > row) {
      return (row - start) / roomy;
    }
    start += roomy;
  }
  return 1;
}

describe("roomForPeek", () => {
  it("adds nothing where every tab fits", () => {
    expect(roomForPeek([80, 80, 80, 80], ROW)).toBe(0);
  });

  it("adds nothing where a tab is already cut near its middle", () => {
    expect(roomForPeek([100, 100, 90, 100], ROW)).toBe(0);
  });

  it.each([
    { cut: "right between two tabs", tabs: [83, 130, 123, 104] },
    { cut: "just before a tab ends", tabs: [83, 130, 130, 104] },
    { cut: "just after a tab starts", tabs: [83, 125, 118, 104] },
  ])("shows part of a tab where the row would end $cut", ({ tabs }) => {
    const share = shareShown(tabs, ROW, roomForPeek(tabs, ROW));

    expect(share).toBeGreaterThanOrEqual(0.3);
    expect(share).toBeLessThanOrEqual(0.75);
  });

  it("leaves a row too narrow for one tab alone", () => {
    expect(roomForPeek([400, 400], 100)).toBe(0);
  });
});
