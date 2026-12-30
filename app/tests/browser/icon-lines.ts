import type { Page } from "@playwright/test";

import { MEDIUM_MIN_WIDTH } from "./fixtures.ts";

const LARGEST_ICON_PX = 32;
const WIDEST_ICON_GAP_PX = 24;
const ROW_SLACK_PX = 8;
const LEVELS_UP_TO_THE_TEXT = 4;
const CENTRE_TOLERANCE_PX = 1;
const NAME_LENGTH = 40;
/** An icon is a line drawing, or a box the app masks into a shape. */
const ICONS = "svg, [data-icon]";
/** The icons the designs draw below their first line's centre on an Android phone, each with how far below. */
const DRAWN_BELOW = [
  {
    icon: ':root[data-platform="android"] [data-slot="alert"] > [data-icon]',
    px: 2,
  },
  {
    icon: ':root[data-platform="android"] [data-slot="folder-guide-tree"] [data-icon]',
    px: 2.5,
  },
  {
    icon: ':root[data-platform="android"] p > :is([data-icon="info"], [data-icon="shield-check"])',
    px: 2,
  },
];
const DRAWN_TOLERANCE_PX = 0.5;
const CONTROLS =
  "button, a, label, summary, [role=button], [role=checkbox], [role=link], [role=menuitem], [role=option], [role=radio], [role=switch], [role=tab]";

/** Names each small icon leading a run of text that sits centred neither on the text's first line nor on the whole block of text beside it, or away from where the designs draw it off that line. */
export function iconsOffTheirLine(
  page: Page,
  excused?: string,
): Promise<string[]> {
  return page.evaluate(
    ({
      excused,
      largest,
      widestGap,
      slack,
      levels,
      tolerance,
      nameLength,
      controls,
      icons,
      drawnBelow,
      drawnTolerance,
    }) => {
      const middleOf = (box: DOMRect): number => box.top + box.height / 2;
      const firstTextAfter = (icon: Element): Text | undefined => {
        const control = icon.closest(controls);
        let row = icon.parentElement;
        for (let level = 0; row !== null && level < levels; level += 1) {
          const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
          for (
            let node = texts.nextNode();
            node !== null;
            node = texts.nextNode()
          ) {
            const follows =
              icon.compareDocumentPosition(node) &
              Node.DOCUMENT_POSITION_FOLLOWING;
            const holder = node.parentElement?.getBoundingClientRect();
            if (
              node instanceof Text &&
              follows !== 0 &&
              /\S/.test(node.data) &&
              holder !== undefined &&
              holder.width > 1 &&
              holder.height > 1
            ) {
              return node;
            }
          }
          if (row === control) {
            return undefined;
          }
          row = row.parentElement;
        }
        return undefined;
      };
      const firstGlyphOf = (text: Text): DOMRect => {
        const offset = text.data.search(/\S/);
        const glyph = document.createRange();
        glyph.setStart(text, offset);
        glyph.setEnd(text, offset + 1);
        return glyph.getBoundingClientRect();
      };
      const blockBeside = (icon: Element, text: Text): Element => {
        let block: Element | null = text.parentElement;
        while (block?.parentElement && !block.parentElement.contains(icon)) {
          block = block.parentElement;
        }
        return block ?? icon;
      };
      const problems: string[] = [];
      for (const icon of document.body.querySelectorAll(icons)) {
        if (excused !== undefined && icon.matches(excused)) {
          continue;
        }
        const box = icon.getBoundingClientRect();
        const isIcon =
          box.width > 0 &&
          box.height > 0 &&
          box.width <= largest &&
          box.height <= largest;
        const text = isIcon ? firstTextAfter(icon) : undefined;
        const glyph = text === undefined ? undefined : firstGlyphOf(text);
        const leadsIt =
          glyph !== undefined &&
          glyph.width > 0 &&
          glyph.left >= box.right - 1 &&
          glyph.left - box.right <= widestGap &&
          glyph.top < box.bottom + slack &&
          glyph.bottom > box.top - slack;
        if (text !== undefined && glyph !== undefined && leadsIt) {
          const offLine = middleOf(box) - middleOf(glyph);
          const offBlock =
            middleOf(box) -
            middleOf(blockBeside(icon, text).getBoundingClientRect());
          const drawn = drawnBelow.find((one) => icon.matches(one.icon));
          const isOff =
            drawn === undefined
              ? Math.abs(offLine) > tolerance && Math.abs(offBlock) > tolerance
              : Math.abs(offLine - drawn.px) > drawnTolerance;
          if (isOff) {
            const words = (text.parentElement?.textContent ?? "")
              .trim()
              .slice(0, nameLength);
            problems.push(
              `the icon before “${words}” sits ${offLine.toFixed(1)}px off its first line's centre${drawn === undefined ? "" : `, drawn ${String(drawn.px)}px below it`}`,
            );
          }
        }
      }
      return problems;
    },
    {
      excused,
      largest: LARGEST_ICON_PX,
      widestGap: WIDEST_ICON_GAP_PX,
      slack: ROW_SLACK_PX,
      levels: LEVELS_UP_TO_THE_TEXT,
      tolerance: CENTRE_TOLERANCE_PX,
      nameLength: NAME_LENGTH,
      controls: CONTROLS,
      icons: ICONS,
      drawnBelow:
        (page.viewportSize()?.width ?? 0) < MEDIUM_MIN_WIDTH ? DRAWN_BELOW : [],
      drawnTolerance: DRAWN_TOLERANCE_PX,
    },
  );
}
