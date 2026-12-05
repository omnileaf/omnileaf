import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

import { ROUTE_PROJECTS } from "../visual/routes/route-projects.ts";
import {
  leftOutOn,
  ROUTE_PLATFORMS,
  SHOT_ROUTES,
  UNSHOT_ROUTES,
} from "../visual/routes/route-table.ts";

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

test("draws the route table on the phones and the desktop", () => {
  const drawn = ROUTE_PROJECTS.map(({ use }) => use.platform);

  expect(drawn.toSorted()).toEqual([...ROUTE_PLATFORMS].toSorted());
  expect(drawn).toContain("windows");
});

test.each(ROUTE_PLATFORMS)(
  "shoots each page on %s unless it says why not",
  (platform) => {
    const shot = SHOT_ROUTES.filter(
      (shotRoute) => leftOutOn(shotRoute, platform) === undefined,
    );
    const reasons = SHOT_ROUTES.flatMap(
      (shotRoute) => leftOutOn(shotRoute, platform) ?? [],
    );

    expect(shot.length).toBeGreaterThan(SHOT_ROUTES.length / 2);
    expect(reasons.every((reason) => reason.trim() !== "")).toBe(true);
  },
);

test("draws every baseline on at least one platform", () => {
  const unshot = SHOT_ROUTES.filter((shotRoute) =>
    ROUTE_PLATFORMS.every(
      (platform) => leftOutOn(shotRoute, platform) !== undefined,
    ),
  );

  expect(unshot).toEqual([]);
});
