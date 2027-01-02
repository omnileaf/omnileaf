const TEXT_STYLES = [
  "direction",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "paddingBlock",
  "paddingInline",
  "textAlign",
  "textIndent",
  "textTransform",
  "wordSpacing",
] as const;

const LAST_LINE_HOLDER = "\u200B";

/** Scrolls no further than it takes to show the line the caret is in, found on an unseen copy of the text since no engine says where the caret of a text area stands. */
export function showCaretLine(field: HTMLTextAreaElement): void {
  const caret = document.createElement("span");
  const copy = document.createElement("div");
  copy.append(
    field.value.slice(0, field.selectionEnd),
    caret,
    field.value.slice(field.selectionEnd),
    LAST_LINE_HOLDER,
  );
  const scrollsWithField = document.createElement("div");
  scrollsWithField.ariaHidden = "true";
  Object.assign(scrollsWithField.style, {
    position: "relative",
    visibility: "hidden",
    height: "0",
  });
  scrollsWithField.append(copy);
  field.after(scrollsWithField);

  const drawn = getComputedStyle(field);
  const at = field.getBoundingClientRect();
  const from = scrollsWithField.getBoundingClientRect();
  const top = at.top - from.top + field.clientTop - field.scrollTop;
  Object.assign(copy.style, {
    ...Object.fromEntries(TEXT_STYLES.map((name) => [name, drawn[name]])),
    position: "absolute",
    boxSizing: "border-box",
    left: `${String(at.left - from.left + field.clientLeft)}px`,
    top: `${String(top)}px`,
    width: `${String(field.clientWidth)}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  const line = Number.parseFloat(drawn.lineHeight) || caret.offsetHeight;
  const lineTop = caret.offsetTop + (caret.offsetHeight - line) / 2;
  copy.replaceChildren();
  Object.assign(copy.style, {
    top: `${String(top + lineTop)}px`,
    height: `${String(line)}px`,
    padding: "0",
    scrollMarginBlockEnd: drawn.scrollMarginBlockEnd,
  });
  copy.scrollIntoView({ block: "nearest", inline: "nearest" });
  scrollsWithField.remove();
}
