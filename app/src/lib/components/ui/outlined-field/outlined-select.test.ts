import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import OutlinedSelectHarness from "./OutlinedSelectHarness.svelte";

afterEach(() => {
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("marks keyboard focus with the accent outline alone and no second ring", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await page.viewport(400, 800);
  await render(OutlinedSelectHarness);
  const select = page.getByRole("combobox").element();

  await userEvent.tab();

  expect(document.activeElement).toBe(select);
  expect(getComputedStyle(select).outlineStyle).toBe("none");
  expect(getComputedStyle(select).borderTopColor).toBe(
    resolvedColour("--color-accent", "backgroundColor"),
  );
});

test("ends the field in Material's filled drop-down arrow", async () => {
  followCorePlatform("android");
  await page.viewport(400, 800);
  await render(OutlinedSelectHarness);

  const field = page.getByRole("combobox").element().parentElement;

  expect(field?.querySelector("[data-icon='arrow-drop-down']")).not.toBeNull();
  expect(field?.querySelectorAll("svg, [data-icon]")).toHaveLength(1);
});

test("tracks an Android phone's chosen value 0.5px, as a typed field's text", async () => {
  followCorePlatform("android");
  await page.viewport(400, 800);
  await render(OutlinedSelectHarness);

  const value = page.getByRole("combobox").getByText("Paged").element();

  expect(getComputedStyle(value).letterSpacing).toBe("0.5px");
});
