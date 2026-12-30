import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import ModalHarness from "./ModalHarness.svelte";

const NARROW = { width: 412, height: 800 };
const WIDE = { width: 800, height: 800 };

const field = (name: string) => page.getByRole("textbox", { name });

beforeEach(async () => {
  await page.viewport(NARROW.width, NARROW.height);
  followCorePlatform("linux");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

/** The dialog is drawn anew once its window crosses the width, which the old one's going away shows. */
async function crossTo(size: { width: number; height: number }): Promise<void> {
  const before = page.getByRole("dialog", { name: "Shelf" }).element();
  await page.viewport(size.width, size.height);
  await expect.poll(() => before.isConnected).toBe(false);
  await expect
    .element(page.getByRole("dialog", { name: "Shelf" }))
    .toBeVisible();
}

test("goes on typing in a text area once the window crosses the width", async () => {
  await render(ModalHarness);
  await field("Notes").click();
  await userEvent.keyboard("Top");

  await crossTo(WIDE);
  await expect.element(field("Notes")).toHaveFocus();
  await userEvent.keyboard(" shelf");
  await crossTo(NARROW);
  await expect.element(field("Notes")).toHaveFocus();

  await expect.element(field("Notes")).toHaveValue("Top shelf");
  await expect.element(field("Name")).toHaveValue("");
});

test("opens on its first field again when the one typed in has no id to be found by", async () => {
  await render(ModalHarness);
  await field("Place").click();

  await crossTo(WIDE);

  await expect.element(field("Name")).toHaveFocus();
});

test("keeps no focus on a box that is only ticked", async () => {
  await render(ModalHarness);
  const box = page.getByRole("checkbox", { name: "Hidden" });
  await box.click();
  await expect.element(box).toHaveFocus();

  await crossTo(WIDE);

  await expect.element(field("Name")).toHaveFocus();
});

test("asks its caller where to focus on opening, and not while a field is typed in", async () => {
  const onOpenAutoFocus = vi.fn((event: Event) => {
    event.preventDefault();
    document.getElementById("shelf-hidden")?.focus();
  });
  await render(ModalHarness, { onOpenAutoFocus });
  const box = page.getByRole("checkbox", { name: "Hidden" });
  await expect.element(box).toHaveFocus();
  expect(onOpenAutoFocus).toHaveBeenCalledOnce();

  await field("Notes").click();
  await crossTo(WIDE);
  await expect.element(field("Notes")).toHaveFocus();
  expect(onOpenAutoFocus).toHaveBeenCalledOnce();

  await box.click();
  await crossTo(NARROW);
  await expect.poll(() => onOpenAutoFocus.mock.calls.length).toBe(2);
  await expect.element(box).toHaveFocus();
});

test("opens on its first field the next time, in the other width", async () => {
  const shown = await render(ModalHarness);
  await field("Notes").click();
  await crossTo(WIDE);
  await expect.element(field("Notes")).toHaveFocus();
  await shown.rerender({ open: false });
  await expect
    .element(page.getByRole("dialog", { name: "Shelf" }))
    .not.toBeInTheDocument();

  await page.viewport(NARROW.width, NARROW.height);
  await shown.rerender({ open: true });

  await expect.element(field("Name")).toHaveFocus();
});
