/** Fields a person types words into; sliders, boxes and number fields hold none. */
export const TYPED_FIELDS = [
  "input:not([type])",
  ...["text", "search", "email", "url", "tel", "password"].map(
    (type) => `input[type='${type}']`,
  ),
  "textarea",
  "[contenteditable]:not([contenteditable='false'])",
].join(", ");
