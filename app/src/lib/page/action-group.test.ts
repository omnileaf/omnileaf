import { expect, test } from "vitest";

import { type ActionLook, actionLookOn } from "./action-group";

const ELSEWHERE: ActionLook = {
  button: { look: "outline" },
  fit: "px-lg",
};

test("draws a phone's own main action on Android and iOS phones", () => {
  const looks = [
    actionLookOn("android", "compact", "main", ELSEWHERE),
    actionLookOn("ios", "compact", "main", ELSEWHERE),
  ];

  expect(looks.map(({ button }) => button)).toEqual([
    { variant: "primary", size: "regular" },
    { variant: "primary", size: "large" },
  ]);
});

test("draws a phone's own action in every Android window", () => {
  for (const rank of ["main", "other"] as const) {
    expect(actionLookOn("android", "expanded", rank, ELSEWHERE)).toEqual(
      actionLookOn("android", "compact", rank, ELSEWHERE),
    );
  }
});

test("draws the look given for anywhere else on iPads and desktops", () => {
  const looks = [
    actionLookOn("ios", "expanded", "other", ELSEWHERE),
    actionLookOn("linux", "compact", "main", ELSEWHERE),
    actionLookOn("macos", "expanded", "main", ELSEWHERE),
    actionLookOn("windows", "expanded", "other", ELSEWHERE),
  ];

  expect(looks).toEqual([ELSEWHERE, ELSEWHERE, ELSEWHERE, ELSEWHERE]);
});

test("fits a phone's action the way the phone's action group does", () => {
  const look = actionLookOn("android", "compact", "other", ELSEWHERE);

  expect(look).toEqual({
    button: { variant: "outline", size: "regular" },
    fit: "max-inline-full",
  });
});
