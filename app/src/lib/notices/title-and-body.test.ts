import { expect, test } from "vitest";

import { titleAndBody } from "./title-and-body";

test("runs a title into its body as one paragraph, closing the title with a full stop", () => {
  const words = titleAndBody(
    "Details saved",
    "Your changes show only in Omnileaf.",
  );

  expect(words).toBe("Details saved. Your changes show only in Omnileaf.");
});

test.each([
  "Saved.",
  "Keep it?",
  "Done!",
  "Checking…",
  "保存しました。",
  "続けますか？",
  "هل تريد المتابعة؟",
  "It said “Done.”",
  "(Saved.)",
  "هل تريد المتابعة؟\u200F",
  "Saved.\u200E",
  "متابعة؟\u061C",
  "Saved.\u2069",
])(
  "adds no second mark after a title that already ends a sentence: %s",
  (title) => {
    const words = titleAndBody(title, "Then the body.");

    expect(words).toBe(`${title} Then the body.`);
  },
);
