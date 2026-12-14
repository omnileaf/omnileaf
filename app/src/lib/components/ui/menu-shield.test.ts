import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../app.css";

import MenuOverIslandHarness from "./MenuOverIslandHarness.svelte";

afterEach(() => {
  document.body.replaceChildren();
});

function behindTakesPresses(): boolean {
  const behind = page.getByRole("button", { name: "Behind" }).element();
  const box = behind.getBoundingClientRect();
  return (
    document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    ) === behind
  );
}

test("keeps a press outside an open menu off a control that takes pointers on its own", async () => {
  await render(MenuOverIslandHarness);
  expect(behindTakesPresses()).toBe(true);

  await page.getByRole("button", { name: "Tag actions" }).click();
  await expect.element(page.getByRole("menu")).toBeVisible();

  expect(behindTakesPresses()).toBe(false);

  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await expect.poll(behindTakesPresses).toBe(true);
});

test("keeps a press outside an open context menu off a control that takes pointers on its own", async () => {
  await render(MenuOverIslandHarness);

  await page.getByText("Cover", { exact: true }).click({ button: "right" });
  await expect.element(page.getByRole("menu")).toBeVisible();

  expect(behindTakesPresses()).toBe(false);
});
