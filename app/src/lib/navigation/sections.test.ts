import { expect, test } from "vitest";

import { KIT_PAGE_SEGMENT } from "../../params";
import {
  hasCoverGlow,
  isInAppShell,
  isInAppShellAt,
  isSectionRoot,
  sectionOf,
  showsTopTabBar,
} from "./sections";

test.each([
  ["/", "library"],
  ["/browse", "browse"],
  ["/history", "history"],
  ["/settings", "settings"],
  ["/settings/about", "settings"],
] as const)("puts %s in the %s section", (pathname, section) => {
  expect(sectionOf(pathname)).toBe(section);
});

test("puts an unknown page in the library section", () => {
  expect(sectionOf("/somewhere-else")).toBe("library");
});

test.each([
  "/(app)",
  "/(app)/browse",
  "/(app)/history",
  "/(app)/settings",
] as const)("takes %s for the first page of a section", (routeId) => {
  expect(isSectionRoot(routeId)).toBe(true);
});

test.each([
  "/(app)/search",
  "/(app)/series/[id]",
  "/(app)/creator/[name]",
  "/(app)/settings/about",
  null,
] as const)("takes %s for a page inside a section", (routeId) => {
  expect(isSectionRoot(routeId)).toBe(false);
});

test.each([
  "/(app)/series/[id]",
  "/(app)/creator/[name]",
  "/(app)/search",
  "/(app)/settings/about",
] as const)("keeps an iPad's tab bar at the top of %s", (routeId) => {
  expect(showsTopTabBar(routeId)).toBe(true);
});

test("keeps an iPad's tab bar on an address that leads nowhere", () => {
  expect(showsTopTabBar("/(app)/[...missing]")).toBe(true);
});

test("draws a cover's glow behind the bar of a series' page alone", () => {
  expect(hasCoverGlow("/(app)/series/[id]")).toBe(true);
  expect(hasCoverGlow("/(app)/series/[id]/volume/[volume]")).toBe(false);
  expect(hasCoverGlow("/(app)")).toBe(false);
});

test("leaves the tab bar off Edit details", () => {
  expect(showsTopTabBar("/(app)/series/[id]/edit")).toBe(false);
});

test.each(["/(app)", "/(app)/series/[id]", "/(app)/settings/about"] as const)(
  "takes %s for a page inside the app shell",
  (routeId) => {
    expect(isInAppShell(routeId)).toBe(true);
  },
);

test.each(["/read/[book]", "/first-launch", "/"] as const)(
  "takes %s for a page outside the app shell",
  (routeId) => {
    expect(isInAppShell(routeId)).toBe(false);
  },
);

test("tells the pages inside the app's shell from their address as their routes do", () => {
  const routes = Object.keys(import.meta.glob("/src/routes/**/+page.svelte"))
    .map((file) => file.slice("/src/routes".length, -"/+page.svelte".length))
    .map((route) => route.replace("[kit=kitPage]", KIT_PAGE_SEGMENT));

  expect(routes.length).toBeGreaterThan(10);
  for (const route of routes) {
    const pathname = route.replace("/(app)", "") || "/";
    expect(isInAppShellAt(pathname), route).toBe(isInAppShell(route));
  }
});
