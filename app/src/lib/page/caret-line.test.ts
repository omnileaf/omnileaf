import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";

import { showCaretLine } from "./caret-line.ts";

const LINE = 20;
const ROOM = 100;
const PADDING = 10;

interface Written {
  readonly list: HTMLElement;
  readonly field: HTMLTextAreaElement;
}

function write(text: string, caret: number): Written {
  const list = document.createElement("div");
  list.style.cssText = `block-size: ${String(ROOM)}px; inline-size: 240px; overflow-y: auto`;
  const field = document.createElement("textarea");
  field.style.cssText = `display: block; box-sizing: border-box; inline-size: 100%; border: 0; padding: ${String(PADDING)}px; font: 16px/${String(LINE)}px sans-serif; field-sizing: content; resize: none`;
  field.value = text;
  list.append(field);
  document.body.append(list);
  field.setSelectionRange(caret, caret);
  return { list, field };
}

afterEach(() => {
  document.body.replaceChildren();
});

const LINES = Array.from({ length: 40 }, (_, line) => `Line ${String(line)}`);

test.each([
  { where: "the first line", line: 0 },
  { where: "a line in the middle", line: 20 },
  { where: "the last line", line: 39 },
])("brings $where into sight when the caret is in it", ({ line }) => {
  const caret = LINES.slice(0, line + 1).join("\n").length;
  const { list, field } = write(LINES.join("\n"), caret);
  list.scrollTop = line === 0 ? list.scrollHeight : 0;

  showCaretLine(field);

  const top = PADDING + line * LINE - list.scrollTop;
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top + LINE).toBeLessThanOrEqual(ROOM);
  expect(list.childElementCount).toBe(1);
});

test("leaves the page where it is when the caret's line is in sight", () => {
  const { list, field } = write(LINES.join("\n"), 0);
  list.scrollTop = 4;

  showCaretLine(field);

  expect(list.scrollTop).toBe(4);
});

test("keeps the room a field asks for under the caret's line", () => {
  const room = 12;
  const line = 20;
  const caret = LINES.slice(0, line + 1).join("\n").length;
  const { list, field } = write(LINES.join("\n"), caret);
  field.style.scrollMarginBlockEnd = `${String(room)}px`;

  showCaretLine(field);

  const bottom = PADDING + (line + 1) * LINE - list.scrollTop;
  expect(ROOM - bottom).toBe(room);
});

test("finds the caret's line in a field that keeps its height and scrolls inside itself", () => {
  const above = 300;
  const { list, field } = write(LINES.join("\n"), LINES.join("\n").length);
  Object.assign(field.style, {
    fieldSizing: "fixed",
    height: "60px",
    marginBlock: `${String(above)}px 2000px`,
  });
  field.scrollTop = field.scrollHeight;
  expect(field.scrollTop).toBeGreaterThan(ROOM);

  showCaretLine(field);

  const top =
    above +
    PADDING +
    (LINES.length - 1) * LINE -
    field.scrollTop -
    list.scrollTop;
  expect(top).toBeGreaterThanOrEqual(0);
  expect(top + LINE).toBeLessThanOrEqual(ROOM);
});

const LONG_WORDS = "a lighthouse keeper’s apprentice counts the evening boats ";

test.each([
  { what: "words that wrap", text: LONG_WORDS.repeat(30), share: 0.6 },
  { what: "an empty last line", text: `${LONG_WORDS.repeat(30)}\n`, share: 1 },
  { what: "one word longer than a line", text: "a".repeat(2000), share: 0.5 },
])(
  "finds the line the browser writes the next letter in, in $what",
  async ({ text, share }) => {
    const caret = Math.round(text.length * share);
    const { list, field } = write(text, caret);
    field.focus({ preventScroll: true });
    list.scrollTop = 0;

    showCaretLine(field);
    const shown = list.scrollTop;
    await userEvent.keyboard("x");

    expect(shown).toBeGreaterThan(0);
    expect(field.value).toHaveLength(text.length + 1);
    expect(Math.abs(list.scrollTop - shown)).toBeLessThan(LINE / 2);
  },
);
