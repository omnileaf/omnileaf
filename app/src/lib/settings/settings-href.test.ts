import { expect, test } from "vitest";

import { settingsHref } from "./settings-href";

test("leads to a settings page beneath a section", () => {
  expect(settingsHref("/(app)/settings/library/hidden-types")).toBe(
    "/settings/library/hidden-types",
  );
});

test("leads to a section and to Settings itself", () => {
  expect(settingsHref("/(app)/settings/library")).toBe("/settings/library");
  expect(settingsHref("/(app)/settings")).toBe("/settings");
});
