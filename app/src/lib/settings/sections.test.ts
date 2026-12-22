import { expect, test } from "vitest";

import {
  isWithinSection,
  sectionCurrent,
  sectionsShown,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
} from "./sections";

test("counts a section's own page as within it", () => {
  expect(isWithinSection("/settings/general", "/settings/general")).toBe(true);
});

test("counts a page under a section as within it", () => {
  expect(
    isWithinSection("/settings/general/language", "/settings/general"),
  ).toBe(true);
});

test("keeps a section whose path only starts the same apart", () => {
  expect(isWithinSection("/settings/generally", "/settings/general")).toBe(
    false,
  );
});

test("keeps another section apart", () => {
  expect(isWithinSection("/settings/about", "/settings/general")).toBe(false);
});

test("marks a section as the current page on its own page", () => {
  expect(sectionCurrent("/settings/general", "/settings/general")).toBe("page");
});

test("marks a section as current, not the page, on a page under it", () => {
  expect(
    sectionCurrent("/settings/general/language", "/settings/general"),
  ).toBe("true");
});

test("leaves another section unmarked", () => {
  expect(
    sectionCurrent("/settings/about", "/settings/general"),
  ).toBeUndefined();
});

test("keeps About in a group of its own, after Advanced's", () => {
  const routes = SETTINGS_GROUPS.map(({ sections }) =>
    sections.map((section) => section.route),
  );

  expect(routes.slice(-2)).toEqual([
    [
      "/(app)/settings/privacy",
      "/(app)/settings/backups",
      "/(app)/settings/storage",
      "/(app)/settings/advanced",
    ],
    ["/(app)/settings/about"],
  ]);
});

test("lists every section in the order the Settings nav draws them", () => {
  expect(SETTINGS_SECTIONS.map(({ route }) => route)).toEqual([
    "/(app)/settings/general",
    "/(app)/settings/appearance",
    "/(app)/settings/accessibility",
    "/(app)/settings/library",
    "/(app)/settings/reading",
    "/(app)/settings/privacy",
    "/(app)/settings/backups",
    "/(app)/settings/storage",
    "/(app)/settings/advanced",
    "/(app)/settings/about",
  ]);
});

test("shows Accessibility only where settings draws Android lists, and Backups only on an Android phone", () => {
  const routesOf = (drawsAndroidLists: boolean, isAndroidPhone: boolean) =>
    sectionsShown(SETTINGS_SECTIONS, drawsAndroidLists, isAndroidPhone).map(
      ({ route }) => route,
    );

  expect(routesOf(false, false)).not.toContain("/(app)/settings/accessibility");
  expect(routesOf(true, false)).toContain("/(app)/settings/accessibility");
  expect(routesOf(true, false)).not.toContain("/(app)/settings/backups");
  expect(routesOf(true, true)).toContain("/(app)/settings/backups");
});
