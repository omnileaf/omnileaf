import { expect, test } from "vitest";

import { numberInWords } from "./number-in-words.ts";

test("parts the number from the words around it", () => {
  expect(numberInWords("Of all, 1,240 series match", 1240)).toEqual({
    before: "Of all, ",
    number: "1,240",
    after: " series match",
  });
});

test("leaves words without the number whole", () => {
  expect(numberInWords("No series match", 0)).toEqual({
    before: "No series match",
    number: "",
    after: "",
  });
});
