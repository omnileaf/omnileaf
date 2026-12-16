export const BLANKED = "data-report-capture-blanked";

/** Fields a person types words into; sliders, boxes and number fields hold no words, and their values (a page number) would hide ordinary lines. */
const TYPED = [
  "input:not([type])",
  ...["text", "search", "email", "url", "tel", "password"].map(
    (type) => `input[type='${type}']`,
  ),
  "textarea",
  "[contenteditable]:not([contenteditable='false'])",
].join(", ");

function typedValues(document: Document): string[] {
  const values = [...document.querySelectorAll(TYPED)].map((field) =>
    field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
      ? field.value
      : field.textContent,
  );
  return [
    ...new Set(
      values.map((value) => value.trim().toLocaleLowerCase()).filter(Boolean),
    ),
  ];
}

export interface BlankedText {
  /** How many lines this pass hid; a second pass that hides any means a line arrived late. */
  readonly count: number;
  show(): void;
}

/** Hides each line that repeats text typed into a field, as "Nothing matches" does, since Screenshot mode stands in for library names but not for what the person typed. */
export function blankTypedText(document: Document): BlankedText {
  const values = typedValues(document);
  const marked: Element[] = [];
  if (values.length > 0) {
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      const parent = node.parentElement;
      const text = node.textContent?.toLocaleLowerCase() ?? "";
      if (
        parent !== null &&
        !parent.matches(TYPED) &&
        !parent.hasAttribute(BLANKED) &&
        values.some((value) => text.includes(value))
      ) {
        parent.setAttribute(BLANKED, "");
        marked.push(parent);
      }
    }
  }
  return {
    count: marked.length,
    show: () => {
      for (const element of marked) {
        element.removeAttribute(BLANKED);
      }
    },
  };
}
