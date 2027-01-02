import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import NeedsAttentionCard from "./NeedsAttentionCard.svelte";

const PHONE = { width: 390, height: 844 };

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
});

test("says how many things there are to fix", async () => {
  const screen = await render(NeedsAttentionCard, {
    count: 2,
    onOpen: () => undefined,
  });

  await expect
    .element(screen.getByRole("button"))
    .toHaveAccessibleName("Needs attention 2 things to fix");
});

test("opens needs attention when chosen", async () => {
  let opened = 0;
  const screen = await render(NeedsAttentionCard, {
    count: 1,
    onOpen: () => {
      opened += 1;
    },
  });

  await screen.getByRole("button", { name: /^Needs attention/ }).click();

  expect(opened).toBe(1);
});

test("marks itself as the end of a settings group, never a group", async () => {
  const screen = await render(NeedsAttentionCard, {
    count: 1,
    onOpen: () => undefined,
  });

  const card = screen.getByRole("button").element().parentElement;

  expect(card).toHaveAttribute("data-settings-end");
  expect(card).not.toHaveAttribute("data-settings-group");
});

test("counts the things in the red badge of an iPhone's bar", async () => {
  followCorePlatform("ios");
  await page.viewport(PHONE.width, PHONE.height);
  const screen = await render(NeedsAttentionCard, {
    count: 2,
    onOpen: () => undefined,
  });

  const badge = screen.getByText("2", { exact: true }).element();

  expect(getComputedStyle(badge).backgroundColor).toBe(
    resolvedColour("var(--color-native-bar-badge)", "backgroundColor"),
  );
  expect(getComputedStyle(badge).color).toBe(
    resolvedColour("var(--color-native-on-bar-badge)", "color"),
  );
});

test("grows an iPhone's badge with its number at the largest text", async () => {
  followCorePlatform("ios");
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.style.setProperty("--text-scale", "2");
  const screen = await render(NeedsAttentionCard, {
    count: 2,
    onOpen: () => undefined,
  });

  const badge = screen.getByText("2", { exact: true }).element();
  const { height, width } = badge.getBoundingClientRect();

  expect(height).toBeGreaterThanOrEqual(
    Number.parseFloat(getComputedStyle(badge).lineHeight),
  );
  expect(width).toBeGreaterThanOrEqual(height);
});
