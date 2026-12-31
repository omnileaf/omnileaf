import { expect, test } from "vitest";

import { variantClasses } from "#lib/components/ui/button/looks.ts";

import { actionGroupLook } from "./action-group.ts";
import { problemActionGroup } from "./problem-look.ts";

const TODAYS = { group: "g", main: "m", other: "o" } as const;

test("draws a Windows problem's actions as an accent button and a standard button", () => {
  const actions = problemActionGroup("windows", "expanded", TODAYS);

  expect(actions.main).toBe(
    variantClasses("primary", "regular", false, "windows"),
  );
  expect(actions.other).toBe(
    variantClasses("secondary", "regular", false, "windows"),
  );
});

test("leaves every other platform's problem actions as they were", () => {
  for (const platform of ["ios", "macos", "linux"] as const) {
    expect(problemActionGroup(platform, "compact", TODAYS)).toEqual(
      actionGroupLook(platform, "compact", TODAYS),
    );
  }
});

test.each(["compact", "expanded"] as const)(
  "sets Android's second action in the muted ink in a window that is %s",
  (width) => {
    const actions = problemActionGroup("android", width, TODAYS);

    expect(actions.other.split(" ")).toContain("text-muted");
    expect(actions.main).toBe(actionGroupLook("android", width, TODAYS).main);
  },
);

test("keeps a wide Android window's own arrangement of the phone's buttons", () => {
  const phone = problemActionGroup("android", "compact", TODAYS);
  const wide = problemActionGroup("android", "expanded", TODAYS);

  expect(wide).toEqual({ ...phone, group: TODAYS.group });
});
