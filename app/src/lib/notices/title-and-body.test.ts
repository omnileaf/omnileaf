import { expect, test } from "vitest";

import { type JoinedPart, titleAndBody } from "./title-and-body";

function shown(parts: readonly JoinedPart[], title: string, body: string) {
  return parts
    .map((part) => {
      switch (part.kind) {
        case "title":
          return title;
        case "body":
          return body;
        case "joiner":
          return part.text;
      }
    })
    .join("");
}

function words(title: string, body: string): string {
  return shown(titleAndBody(title, body), title, body);
}

test("runs a title into its body as one paragraph, closing the title with a full stop", () => {
  const joined = words("Details saved", "Your changes show only in Omnileaf.");

  expect(joined).toBe("Details saved. Your changes show only in Omnileaf.");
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
    const joined = words(title, "Then the body.");

    expect(joined).toBe(`${title} Then the body.`);
  },
);

test("keeps the title and the body each in one part of their own, so each is read once", () => {
  const kinds = titleAndBody("Details saved", "Your changes stay.").map(
    (part) => part.kind,
  );

  expect(kinds.filter((kind) => kind === "title")).toHaveLength(1);
  expect(kinds.filter((kind) => kind === "body")).toHaveLength(1);
  expect(kinds.indexOf("title")).toBeLessThan(kinds.indexOf("body"));
});
