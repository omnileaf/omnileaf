import { expect, test } from "vitest";

import { dateLocale } from "./date-locale.ts";

const DECEMBER_7 = Date.UTC(2026, 11, 7);

function written(language: string, device: string): string {
  return new Intl.DateTimeFormat(dateLocale(language, device), {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(DECEMBER_7);
}

test.each([
  ["en-GB", "7 Dec 2026"],
  ["en-US", "Dec 7, 2026"],
  ["de-DE", "7 Dec 2026"],
])(
  "writes an English date in the order a device set to %s uses",
  (device, date) => {
    expect(written("en", device)).toBe(date);
  },
);

test("takes the region a device's language implies when its locale names none", () => {
  expect(written("en", "de")).toBe("7 Dec 2026");
});

test("keeps the pseudo-locale's dates readable in the device's order", () => {
  expect(written("en-XA", "en-GB")).toBe("7 Dec 2026");
});

test.each([
  ["pt-BR", "7 Dec 2026"],
  ["tr-TR", "7 Dec 2026"],
  ["ko-KR", "Dec 7, 2026"],
])(
  "writes an English date day first where a device set to %s does, though English has no form for its region",
  (device, date) => {
    expect(written("en", device)).toBe(date);
  },
);
