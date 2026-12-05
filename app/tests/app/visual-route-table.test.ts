import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

import { SHOT_ROUTES, UNSHOT_ROUTES } from "../visual/routes/route-table.ts";

const ROUTES = fileURLToPath(new URL("../../src/routes", import.meta.url));
const PAGE = "+page.svelte";

function pageRoutes(): string[] {
  return readdirSync(ROUTES, { recursive: true, encoding: "utf8" })
    .filter((file) => file === PAGE || file.endsWith(`/${PAGE}`))
    .map((file) => `/${file.slice(0, -PAGE.length)}`.replace(/\/$/u, ""))
    .map((route) => (route === "" ? "/" : route))
    .toSorted();
}

test("shoots every page or says why it leaves one out", () => {
  const listed = [
    ...SHOT_ROUTES.flatMap(({ route }) => (route === null ? [] : [route])),
    ...UNSHOT_ROUTES.map(({ route }) => route),
  ];

  expect(new Set(listed)).toEqual(new Set(pageRoutes()));
});

test("names each baseline once", () => {
  const baselines = SHOT_ROUTES.map(({ baseline }) => baseline);

  expect(new Set(baselines).size).toBe(baselines.length);
});
