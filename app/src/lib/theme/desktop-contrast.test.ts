import { afterEach, beforeEach, describe, expect, test } from "vitest";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { contrastOver } from "../../../tests/components/contrast-ratio";

const TEXT_RATIO = 4.5;
const EDGE_RATIO = 3;

const TEXT_ON_GROUNDS = [
  ["--foreground", ["--background"]],
  ["--foreground", ["--card"]],
  ["--foreground", ["--popover"]],
  ["--foreground", ["--muted"]],
  ["--foreground", ["--sidebar"]],
  ["--foreground", ["--card", "--input-fill"]],
  ["--muted-foreground", ["--background"]],
  ["--muted-foreground", ["--card"]],
  ["--muted-foreground", ["--popover"]],
  ["--muted-foreground", ["--muted"]],
  ["--muted-foreground", ["--sidebar"]],
  ["--muted-foreground", ["--card", "--input-fill"]],
  ["--tab-idle-ink", ["--muted"]],
  ["--foreground", ["--muted", "--tab-on"]],
  ["--primary-foreground", ["--primary"]],
  ["--primary", ["--background"]],
  ["--color-on-danger", ["--background", "--color-danger-fill"]],
  ["--color-on-danger", ["--background", "--color-danger-hover"]],
  ["--color-on-danger", ["--card", "--color-danger-fill"]],
  ["--color-on-danger", ["--card", "--color-danger-hover"]],
] as const;

const EDGES_ON_GROUNDS = [
  ["--input-border", ["--background"]],
  ["--input-border", ["--card"]],
  ["--segment-ring", ["--muted"]],
  ["--sidebar-primary", ["--sidebar-accent"]],
  ["--muted-foreground", ["--sidebar"]],
  ["--ring", ["--background"]],
  ["--ring", ["--card"]],
  ["--switch-thumb", ["--background", "--native-color-switch-off"]],
  ["--switch-thumb-on", ["--native-color-switch-on"]],
  ["--native-color-switch-off-border", ["--background"]],
  ["--native-color-switch-off-border", ["--card"]],
] as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

describe.each(["light", "dark"])("on linux in the %s theme", (theme) => {
  beforeEach(() => {
    followCorePlatform("linux");
    document.documentElement.dataset.theme = theme;
  });

  test.each(TEXT_ON_GROUNDS)("reads %s on %s", (ink, grounds) => {
    expect(contrastOver(ink, grounds)).toBeGreaterThanOrEqual(TEXT_RATIO);
  });

  test.each(EDGES_ON_GROUNDS)("shows %s on %s", (edge, grounds) => {
    expect(contrastOver(edge, grounds)).toBeGreaterThanOrEqual(EDGE_RATIO);
  });
});
