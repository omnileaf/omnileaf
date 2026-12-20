import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import SettingChoiceRow from "./SettingChoiceRow.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

const PROPS = {
  title: "The library opens on",
  value: "The tab used last",
  help: "Or All, or a tab you choose.",
  choices: [
    { value: "last", label: "The tab used last" },
    {
      value: "all",
      label: "All",
      hint: "Every series in your library.",
    },
  ],
  chosen: "last",
  onChoose: () => undefined,
};

test("sets the title, the value and the help as three lines, the title at 16px with 0.5px tracking", async () => {
  followCorePlatform("android");
  const screen = await render(SettingChoiceRow, PROPS);

  const row = screen.getByRole("button").element();
  const title = screen.getByText(PROPS.title).element();
  const help = screen.getByText(PROPS.help).element();

  expect(getComputedStyle(title).letterSpacing).toBe("0.5px");
  expect(getComputedStyle(title).fontSize).toBe("16px");
  expect(getComputedStyle(help).fontSize).toBe("14px");
  expect(
    getComputedStyle(screen.getByText(PROPS.value).element()).letterSpacing,
  ).toBe("0.25px");
  expect(help.getBoundingClientRect().top).toBeGreaterThan(
    screen.getByText(PROPS.value).element().getBoundingClientRect().bottom - 1,
  );
  expect(row.getBoundingClientRect().height).toBeGreaterThan(72);
});

test("leaves out the help line when none is given", async () => {
  followCorePlatform("android");
  const screen = await render(SettingChoiceRow, { ...PROPS, help: undefined });

  expect(screen.getByText(PROPS.help).elements()).toEqual([]);
});

test("reads a choice's hint out as the description of its radio", async () => {
  followCorePlatform("android");
  const screen = await render(SettingChoiceRow, PROPS);

  await screen.getByRole("button").click();

  await expect
    .element(screen.getByRole("radio", { name: "All" }))
    .toHaveAccessibleDescription("Every series in your library.");
});

async function unchosenRingOn(
  platform: Platform,
  screen: { readonly width: number; readonly height: number },
): Promise<string> {
  await page.viewport(screen.width, screen.height);
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  const shown = await render(SettingChoiceRow, PROPS);
  await shown.getByRole("button").click();
  const ring = shown
    .getByRole("radio", { name: "All" })
    .element()
    .querySelector(":scope > span[aria-hidden]");
  return getComputedStyle(ring ?? document.body).borderTopColor;
}

test("rings an Android phone's unchosen choice in the muted ink", async () => {
  expect(await unchosenRingOn("android", { width: 390, height: 844 })).toBe(
    resolvedColour("--color-muted", "color"),
  );
});

test.each([
  ["an Android tablet", "android", { width: 820, height: 1180 }],
  ["an iPhone", "ios", { width: 390, height: 844 }],
] as const)(
  "keeps the unchosen choice's ring in the control edge on %s",
  async (_name, platform, screen) => {
    expect(await unchosenRingOn(platform, screen)).toBe(
      resolvedColour("--control-edge", "color"),
    );
  },
);
