import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import NeedsAttentionBarButton from "./NeedsAttentionBarButton.svelte";

const PHONE = { width: 390, height: 844 };
const LARGEST_TEXT = "2";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
});

test("keeps the number inside its badge on an iPhone's bar at the largest text", async () => {
  followCorePlatform("ios");
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
  const screen = await render(NeedsAttentionBarButton, {
    count: 2,
    isOpen: false,
    onOpen: () => undefined,
  });

  const badge = screen.getByText("2", { exact: true }).element();

  expect(
    Number.parseFloat(getComputedStyle(badge).fontSize),
  ).toBeLessThanOrEqual(badge.getBoundingClientRect().height * 0.8);
});
