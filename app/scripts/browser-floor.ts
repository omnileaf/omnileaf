/** Chromium 111 is the oldest engine that draws Tailwind 4's cascade layers, color-mix() colours and range media queries, and it runs all of ECMAScript 2023 but not 2024. */
export const OLDEST_CHROMIUM = 111;

/** The Safari and iOS 16.4 entries are Vite 8's default target for WebKit. */
export const BUILD_TARGET = [
  `chrome${String(OLDEST_CHROMIUM)}`,
  `edge${String(OLDEST_CHROMIUM)}`,
  "safari16.4",
  "ios16.4",
];

export const NEWEST_ECMASCRIPT = "flat/restrict-to-es2023";
