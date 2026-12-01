/** Chromium 111 is the oldest engine that draws Tailwind 4's cascade layers, color-mix() colours and range media queries, and it runs all of ECMAScript 2023 but not 2024. */
export const BUILD_TARGET = [
  "chrome111",
  "edge111",
  "firefox114",
  "safari16.4",
  "ios16.4",
];

export const NEWEST_ECMASCRIPT = "flat/restrict-to-es2023";
