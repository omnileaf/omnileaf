import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";
import { book } from "#lib/series/book-fixture.ts";

import PickedCoversHarness from "./PickedCoversHarness.svelte";

const SMALL_IPHONE = { width: 320, height: 568 } as const;
const LARGEST_TEXT = "2";

beforeEach(() => {
  followCorePlatform("ios");
  mockIPC(() => undefined);
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
});

test("gives the count of picked volumes a line of its own on the narrowest iPhone at the largest text", async () => {
  await page.viewport(SMALL_IPHONE.width, SMALL_IPHONE.height);
  document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
  await render(PickedCoversHarness, {
    books: [{ ...book(1), kind: "volume", numbers: { first: 1, last: 1 } }],
  });
  const cover = page
    .getByRole("list", { name: "Volumes" })
    .getByRole("link")
    .first();
  await expect.element(cover).toBeVisible();
  cover.element().closest("a")?.focus();
  await userEvent.keyboard("[Space]");
  const count = page.getByRole("heading", { name: "1 selected" });
  await expect.element(count).toBeVisible();

  await expect
    .poll(() => count.element().getBoundingClientRect().top)
    .toBeGreaterThanOrEqual(
      page
        .getByRole("button", { name: "Done" })
        .element()
        .getBoundingClientRect().bottom,
    );
});
