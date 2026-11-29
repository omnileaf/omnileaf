import type { Locator } from "@playwright/test";

import { boxOf } from "./fixtures.ts";

export const THREE_LINE_PADDING = 12;
export const THREE_LINES = 3;

type Box = Awaited<ReturnType<typeof boxOf>>;

interface SettingRowLines {
  readonly row: Box;
  readonly title: Box;
  readonly words: Box;
  readonly track: Box;
  readonly lines: number;
  readonly linesHeight: number;
}

export async function settingRowLines(row: Locator): Promise<SettingRowLines> {
  const title = row.locator("[id$=-label]");
  const words = title.locator("xpath=..");
  const parts = await words.evaluate((element) =>
    [...element.children].map((part) => {
      const lineHeight = Number.parseFloat(getComputedStyle(part).lineHeight);
      const lines = Math.round(
        part.getBoundingClientRect().height / lineHeight,
      );
      return { lines, lineHeight };
    }),
  );
  return {
    row: await boxOf(row),
    title: await boxOf(title),
    words: await boxOf(words),
    track: await boxOf(row.locator(":scope > span").last()),
    lines: parts.reduce((sum, part) => sum + part.lines, 0),
    linesHeight: parts.reduce(
      (sum, part) => sum + part.lines * part.lineHeight,
      0,
    ),
  };
}
