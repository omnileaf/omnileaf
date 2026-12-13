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

async function openLook(platform: "android" | "ios" | "linux", width: number) {
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await page.viewport(width, 800);
  await render(OutlinedSelectHarness);
  const select = page.getByRole("combobox");
  const label = page.getByText("Reading mode", { exact: true }).element();
  const closed = {
    ring: getComputedStyle(select.element()).boxShadow,
    label: getComputedStyle(label).color,
  };
  await select.click();
  await expect.element(page.getByRole("listbox")).toBeVisible();
  const style = getComputedStyle(select.element());
  return {
    closed,
    open: {
      border: [style.borderTopWidth, style.borderTopColor],
      ring: style.boxShadow,
      label: getComputedStyle(label).color,
    },
  };
}

test("draws an Android phone's field focused, a 2px accent outline and an accent label, while its menu is open", async () => {
  const { open } = await openLook("android", 400);
  const accent = resolvedColour("--color-accent", "backgroundColor");

  expect({ border: open.border, label: open.label }).toEqual({
    border: ["1px", accent],
    label: accent,
  });
  expect(open.ring).toContain(`${accent} 0px 0px 0px 1px inset`);
});

test.each([
  ["a value is picked", "pick"],
  ["Escape closes the menu", "escape"],
] as const)(
  "takes an Android phone's open look away once %s",
  async (_, closing) => {
    const { closed } = await openLook("android", 400);
    const select = page.getByRole("combobox");
    if (closing === "pick") {
      await page.getByRole("option", { name: "Long strip" }).click();
    } else {
      await userEvent.keyboard("{Escape}");
    }
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    const label = page.getByText("Reading mode", { exact: true }).element();
    const style = getComputedStyle(select.element());

    expect({
      border: style.borderTopWidth,
      ring: style.boxShadow,
      label: getComputedStyle(label).color,
    }).toEqual({ border: "1px", ring: closed.ring, label: closed.label });
  },
);

test.each([
  ["an Android tablet", "android", 800],
  ["an iPhone", "ios", 400],
  ["Linux", "linux", 1024],
] as const)(
  "keeps the outline and label as they rest while the menu is open on %s",
  async (_, platform, width) => {
    const { closed, open } = await openLook(platform, width);

    expect({ ring: open.ring, label: open.label }).toEqual(closed);
  },
);
