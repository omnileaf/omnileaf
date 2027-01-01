import { createRawSnippet } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";
import { SERIES_CONTROL } from "#lib/series/series-control.ts";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";
import Button from "./button.svelte";
import type { ButtonLook } from "./looks.ts";

const DESKTOP_WINDOW = [1280, 800] as const;
const NO_SHADOW = /^(?:none|(?:rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?)+)$/;
const label = createRawSnippet(() => ({ render: () => "<span>Rescan</span>" }));

interface Drawn {
  readonly corner: string;
  readonly height: number;
  readonly inset: string;
  readonly shadow: string;
  readonly edge: string;
  readonly weight: string;
}

async function drawn(look: ButtonLook, className?: string): Promise<Drawn> {
  await render(Button, {
    look,
    type: "button",
    class: className,
    children: label,
  });
  const button = page.getByRole("button", { name: "Rescan" }).element();
  const style = getComputedStyle(button);
  return {
    corner: style.borderTopLeftRadius,
    height: button.getBoundingClientRect().height,
    inset: style.paddingInlineStart,
    shadow: style.boxShadow,
    edge: style.borderTopColor,
    weight: style.fontWeight,
  };
}

beforeEach(async () => {
  await page.viewport(...DESKTOP_WINDOW);
  followCorePlatform("linux");
  document.documentElement.dataset.theme = "light";
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test.each<ButtonLook>([
  "dialog-primary",
  "dialog-secondary",
  "card-outline",
  "confirm-cancel",
  "confirm-danger",
])("draws linux's %s button as a flat 36px pill", async (look) => {
  const button = await drawn(look);

  expect(button).toMatchObject({
    corner: "9999px",
    height: 36,
    inset: "12px",
    shadow: expect.stringMatching(NO_SHADOW) as unknown,
    weight: "500",
  });
});

test.each<ButtonLook>(["bar-icon", "about-copy"])(
  "draws linux's %s button round",
  async (look) => {
    const button = await drawn(look);

    expect(button.corner).toBe("9999px");
  },
);

test.each<ButtonLook>(["primary", "filled", "quiet", "tinted", "outline"])(
  "keeps linux's %s button a pill in medium weight wherever it is placed",
  async (look) => {
    const button = await drawn(look, "rounded-control font-bold");

    expect([button.corner, button.weight]).toEqual(["9999px", "500"]);
  },
);

test("outlines linux's plain and series buttons like its other outlined ones", async () => {
  const edge = resolvedColour("--input-border", "color");

  const outline = await drawn("outline");
  document.body.replaceChildren();
  const series = await drawn("outline", SERIES_CONTROL);

  expect([outline.edge, outline.corner]).toEqual([edge, "9999px"]);
  expect(series.edge).toBe(edge);
  expect(series.shadow).toMatch(NO_SHADOW);
});
