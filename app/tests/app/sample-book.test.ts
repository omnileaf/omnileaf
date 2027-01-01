import { expect, test } from "vitest";

import { drawsVolumesAsCovers } from "./sample-book.ts";

const SERVER = "http://127.0.0.1:4445/";
const DESKTOP_APP = { server: SERVER, capabilities: {} };

test.each([
  ["Linux", "linux", false],
  ["Windows", "win32", false],
  ["a Mac", "darwin", true],
] as const)(
  "knows how the desktop app on %s draws a series' volumes",
  (_name, computer, asCovers) => {
    expect(drawsVolumesAsCovers(DESKTOP_APP, computer)).toBe(asCovers);
  },
);

test.each([
  ["Android", "linux"],
  ["Android", "win32"],
  ["iOS", "darwin"],
] as const)(
  "finds the volumes as covers on %s driven from %s",
  (platformName, computer) => {
    const app = { server: SERVER, capabilities: { platformName } };

    expect(drawsVolumesAsCovers(app, computer)).toBe(true);
  },
);
