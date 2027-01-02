import { expect, test } from "vitest";

import { cn } from "#lib/components/cn.ts";

import { BADGE_LOOKS, type BadgeLook } from "./looks.ts";

test("keeps every class of every look through the class merge", () => {
  const looks = Object.entries(BADGE_LOOKS);

  const merged = looks.map(([look, classes]) => [look, cn(classes)]);

  expect(merged).toEqual(looks);
});

test.each<[BadgeLook, string[]]>([
  [
    "count",
    ["rounded-label-badge", "bg-accent", "font-medium", "text-on-accent"],
  ],
  [
    "android-count",
    [
      "rounded-full",
      "bg-danger-fill",
      "text-on-danger",
      "font-medium",
      "text-native-count-badge/native-count-badge",
      "min-block-lh",
      "min-inline-[1lh]",
    ],
  ],
  ["condition", ["rounded-full", "bg-accent-soft", "text-detail"]],
  ["outline", ["rounded-label-badge", "border", "border-border"]],
  ["secondary", ["rounded-label-badge", "bg-chip", "text-on-chip"]],
  [
    "status",
    [
      "rounded-native-button-small",
      "bg-native-button-secondary",
      "text-muted",
      "block-native-status-badge",
    ],
  ],
  ["header-accent", ["rounded-full", "bg-accent-soft", "text-accent"]],
  ["header-quiet", ["rounded-full", "bg-chip", "text-foreground"]],
  ["header-danger", ["rounded-full", "bg-danger-soft", "text-danger"]],
])("draws the %s look with its colours and shape", (look, signature) => {
  const classes = cn(BADGE_LOOKS[look]).split(" ");

  expect(classes).toEqual(expect.arrayContaining(signature));
});
