import { expect, test } from "vitest";

import { hasTestShortcutLabels } from "./android-shortcuts.ts";

const SHIPPING = `
  Package: app.omnileaf UID: 10123
   ShortcutInfo {id=searchLibrary, flags=0x1 [Dyn], packageName=app.omnileaf, activity=ComponentInfo{app.omnileaf/app.omnileaf.MainActivity}, shortLabel=Search the library, resId=0[null]}
   ShortcutInfo {id=continueReading, flags=0x1 [Dyn], packageName=app.omnileaf, activity=ComponentInfo{app.omnileaf/app.omnileaf.MainActivity}, shortLabel=Continue reading, resId=0[null]}
`;

const TEST_PACKAGE = `
  Package: app.omnileaf.e2e UID: 10124
   ShortcutInfo {id=searchLibrary, flags=0x1 [Dyn], packageName=app.omnileaf.e2e, activity=ComponentInfo{app.omnileaf.e2e/app.omnileaf.MainActivity}, shortLabel=Search the library, resId=0[null]}
`;

const LONGER_PACKAGE = `
  Package: app.omnileaf.e2e.x UID: 10125
   ShortcutInfo {id=continueReading, flags=0x1 [Dyn], packageName=app.omnileaf.e2e.x, activity=ComponentInfo{app.omnileaf.e2e.x/app.omnileaf.MainActivity}, shortLabel=Continue reading, resId=0[null]}
`;

test("counts only shortcut labels published by the exact test package", () => {
  const bothPackages = SHIPPING + TEST_PACKAGE;

  expect(hasTestShortcutLabels(bothPackages, ["Search the library"])).toBe(
    true,
  );
  expect(
    hasTestShortcutLabels(bothPackages, [
      "Search the library",
      "Continue reading",
    ]),
  ).toBe(false);
  expect(hasTestShortcutLabels(SHIPPING, ["Search the library"])).toBe(false);
});

test("does not count a shortcut from a package whose name starts with the test package", () => {
  expect(
    hasTestShortcutLabels(TEST_PACKAGE + LONGER_PACKAGE, ["Continue reading"]),
  ).toBe(false);
});
