import { expect, test } from "vitest";

import { timeLeftWords } from "./time-left.ts";

const MINUTE = 60;
const HOUR = 60 * MINUTE;

test("names the open book's kind", () => {
  const words = (["chapter", "volume", "book"] as const).map((kind) =>
    timeLeftWords(10 * MINUTE, kind),
  );

  expect(words).toEqual([
    "About 10 min left in this chapter",
    "About 10 min left in this volume",
    "About 10 min left in this book",
  ]);
});

test("counts minutes under an hour and hours with minutes from one on", () => {
  const words = [
    59 * MINUTE,
    HOUR,
    HOUR + MINUTE,
    2 * HOUR,
    2 * HOUR + 10 * MINUTE + 59,
  ].map((seconds) => timeLeftWords(seconds, "volume"));

  expect(words).toEqual([
    "About 59 min left in this volume",
    "About 1 h left in this volume",
    "About 1 h 1 min left in this volume",
    "About 2 h left in this volume",
    "About 2 h 10 min left in this volume",
  ]);
});

test("says less than a minute is left, with the open book's kind", () => {
  const words = (["chapter", "volume", "book"] as const).map((kind) =>
    timeLeftWords(MINUTE - 1, kind),
  );

  expect(words).toEqual([
    "Less than a minute left in this chapter",
    "Less than a minute left in this volume",
    "Less than a minute left in this book",
  ]);
});
