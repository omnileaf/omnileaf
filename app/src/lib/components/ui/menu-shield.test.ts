import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../app.css";

import MenuOverIslandHarness from "./MenuOverIslandHarness.svelte";

const SLOW_FADE = `
  [role="menu"][data-state="open"] { transition-duration: 0s !important; }
  [role="menu"][data-state="closed"] { transition-duration: 5s !important; }
`;

afterEach(() => {
  document.body.replaceChildren();
  document.querySelector("style[data-slow-fade]")?.remove();
  delete document.documentElement.dataset.systemMotion;
});

function slowTheMenusFade(): void {
  document.documentElement.dataset.systemMotion = "kept";
  const style = document.createElement("style");
  style.dataset.slowFade = "";
  style.textContent = SLOW_FADE;
  document.head.append(style);
}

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

test("stands the shield down as soon as an item closes the menu, while it still fades", async () => {
  slowTheMenusFade();
  await render(MenuOverIslandHarness);
  await page.getByRole("button", { name: "Tag actions" }).click();
  await expect.element(page.getByRole("menu")).toHaveStyle({ opacity: "1" });

  await page.getByRole("menuitem", { name: "Edit tags" }).click();

  await expect
    .element(page.getByRole("menu", { includeHidden: true }))
    .toHaveAttribute("data-state", "closed");
  expect(behindTakesPresses()).toBe(true);
});

test("stands the shield down after the outside press ends, while the menu still fades", async () => {
  slowTheMenusFade();
  await render(MenuOverIslandHarness);
  await page.getByRole("button", { name: "Tag actions" }).click();
  await expect.element(page.getByRole("menu")).toHaveStyle({ opacity: "1" });
  const behind = page.getByRole("button", { name: "Behind" }).element();
  const box = behind.getBoundingClientRect();

  await userEvent.click(document.body, {
    position: { x: box.left + box.width / 2, y: box.top + box.height / 2 },
    force: true,
  });

  await expect
    .element(page.getByRole("menu", { includeHidden: true }))
    .toHaveAttribute("data-state", "closed");
  expect(behindTakesPresses()).toBe(true);
});
