import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

import { isPointer } from "../../src/lib/page/platform.ts";
import { SETTINGS_SECTIONS } from "../../src/lib/settings/sections.ts";
import { hasWhatsNew } from "../../src/lib/whats-new/about-row.ts";
import { ROUTE_PROJECTS } from "../visual/routes/route-projects.ts";
import {
  type Baseline,
  leftOutOn,
  ROUTE_PLATFORMS,
  type RoutePlatform,
  type ShotRoute,
  SHOT_ROUTES,
  UNSHOT_ROUTES,
} from "../visual/routes/route-table.ts";

const ROUTES = fileURLToPath(new URL("../../src/routes", import.meta.url));
const PAGE = "+page.svelte";

const WHATS_NEW = "/(app)/settings/about/whats-new";
const ROUTE_BASELINES = fileURLToPath(
  new URL("../visual/baselines/routes", import.meta.url),
);
const THEMES = ["light", "dark"] as const;

function drawnOn(shot: ShotRoute): RoutePlatform[] {
  return ROUTE_PLATFORMS.filter(
    (platform) => leftOutOn(shot, platform) === undefined,
  );
}

function shotOf(baseline: Baseline): ShotRoute {
  const shot = SHOT_ROUTES.find((listed) => listed.baseline === baseline);
  if (shot === undefined) {
    throw new Error(`the route table shoots no ${baseline}`);
  }
  return shot;
}

function shotsUnder(route: string): ShotRoute[] {
  return SHOT_ROUTES.filter(
    (shot) =>
      shot.route !== null &&
      (shot.route === route || shot.route.startsWith(`${route}/`)),
  );
}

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

test("draws a settings section the app lists only on phones and tablets only there", () => {
  const touchOnly = SETTINGS_SECTIONS.filter(
    ({ isTouchOnly }) => isTouchOnly === true,
  ).flatMap(({ route }) => shotsUnder(route));

  expect(touchOnly).not.toEqual([]);
  for (const shot of touchOnly) {
    expect(drawnOn(shot), shot.baseline).toEqual(
      ROUTE_PLATFORMS.filter((platform) => !isPointer(platform)),
    );
  }
});

test("draws what's new only where the app offers it", () => {
  const whatsNew = shotsUnder(WHATS_NEW);

  expect(whatsNew).not.toEqual([]);
  for (const shot of whatsNew) {
    expect(drawnOn(shot), shot.baseline).toEqual(
      ROUTE_PLATFORMS.filter((platform) => hasWhatsNew(platform)),
    );
  }
});

test("draws the general sub-pages only where the general page links to them", () => {
  expect(drawnOn(shotOf("settings-general-opens-on"))).toEqual(["ios"]);
  expect(drawnOn(shotOf("settings-general-time-format"))).toEqual(["ios"]);
  expect(drawnOn(shotOf("settings-general-language"))).toEqual([
    "ios",
    "windows",
  ]);
});

test("draws a setting's choice page only on the iPhone", () => {
  for (const page of [
    "settings-library-tabs-opens-on",
    "settings-reading-mode",
    "settings-reading-tap-zones",
    "settings-advanced-keep-undo",
    "settings-privacy-screenshot-mode-turn-off-after",
  ] as const) {
    expect(drawnOn(shotOf(page)), page).toEqual(["ios"]);
  }
});

test("leaves out the settings landing page where it opens on General", () => {
  expect(drawnOn(shotOf("settings"))).toEqual(["ios", "android"]);
});

test.each(ROUTE_PROJECTS.map(({ name, use }) => [name, use.platform] as const))(
  "keeps the %s baselines of the states it draws and no others",
  (project, platform) => {
    const drawn = SHOT_ROUTES.filter(
      (shot) => leftOutOn(shot, platform) === undefined,
    ).flatMap(({ baseline }) =>
      THEMES.map((theme) => `${baseline}-${theme}.png`),
    );

    expect(readdirSync(`${ROUTE_BASELINES}/${project}`).toSorted()).toEqual(
      drawn.toSorted(),
    );
  },
);
