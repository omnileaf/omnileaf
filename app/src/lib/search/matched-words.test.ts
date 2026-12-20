import { expect, test } from "vitest";

import { matchedWords } from "./matched-words";

test("marks each word typed where the title holds it, whatever its case", () => {
  expect(matchedWords("The Harbour Letters", "harbour LET")).toEqual([
    { text: "The ", isMatch: false },
    { text: "Harbour", isMatch: true },
    { text: " ", isMatch: false },
    { text: "Let", isMatch: true },
    { text: "ters", isMatch: false },
  ]);
});

test("marks nothing in a title when nothing was typed", () => {
  expect(matchedWords("Harbour Gate", "  ")).toEqual([
    { text: "Harbour Gate", isMatch: false },
  ]);
});

test("marks a word typed twice where the title holds it twice", () => {
  expect(matchedWords("Gate to Gate", "gate")).toEqual([
    { text: "Gate", isMatch: true },
    { text: " to ", isMatch: false },
    { text: "Gate", isMatch: true },
  ]);
});

test("marks a short word only together with the word after it, as the search looks for them", () => {
  expect(matchedWords("Salt and a Harbour", "a harbour")).toEqual([
    { text: "Salt and ", isMatch: false },
    { text: "a Harbour", isMatch: true },
  ]);
});

test("keeps accents apart and folds the case of accented letters, as the search does", () => {
  expect([
    matchedWords("Café Harbour", "cafe"),
    matchedWords("CAFÉ Harbour", "café"),
  ]).toEqual([
    [{ text: "Café Harbour", isMatch: false }],
    [
      { text: "CAFÉ", isMatch: true },
      { text: " Harbour", isMatch: false },
    ],
  ]);
});

test("keeps a title whole around a letter whose lower case is longer", () => {
  expect(matchedWords("İzmir Harbour", "harbour")).toEqual([
    { text: "İzmir ", isMatch: false },
    { text: "Harbour", isMatch: true },
  ]);
});

test("keeps a separate accent mark with the letter it sits on", () => {
  expect([
    matchedWords("Café Harbour", "cafe"),
    matchedWords("Café Harbour", "́ harbour"),
  ]).toEqual([
    [
      { text: "Café", isMatch: true },
      { text: " Harbour", isMatch: false },
    ],
    [
      { text: "Café", isMatch: false },
      { text: " Harbour", isMatch: true },
    ],
  ]);
});
