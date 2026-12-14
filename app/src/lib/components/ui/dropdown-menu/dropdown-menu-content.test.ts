import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import KitMenuHarness from "../KitMenuHarness.svelte";
import MenuNamingHarness from "./MenuNamingHarness.svelte";

afterEach(() => {
  document.body.replaceChildren();
});

test("names an open menu by the words of the button that opened it", async () => {
  await render(KitMenuHarness);

  await page.getByRole("button", { name: "Tag actions" }).click();

  await expect
    .element(page.getByRole("menu", { name: "Tag actions", exact: true }))
    .toBeVisible();
});

test("names an open menu by the label of the icon button that opened it", async () => {
  await render(MenuNamingHarness, { opener: "More for Sample Series 04" });

  await page.getByRole("button", { name: "More for Sample Series 04" }).click();

  await expect
    .element(
      page.getByRole("menu", {
        name: "More for Sample Series 04",
        exact: true,
      }),
    )
    .toBeVisible();
});

test("keeps the name a caller gives its menu", async () => {
  await render(MenuNamingHarness, {
    opener: "More",
    menuLabel: "Reading direction",
  });

  await page.getByRole("button", { name: "More" }).click();

  await expect
    .element(page.getByRole("menu", { name: "Reading direction", exact: true }))
    .toBeVisible();
});

test("names an open menu once its button points at it a moment after it opens", async () => {
  await render(MenuNamingHarness, {
    opener: "More for Sample Series 04",
    wiresOpenerLate: true,
  });

  await page.getByRole("button", { name: "More for Sample Series 04" }).click();

  await expect
    .element(
      page.getByRole("menu", {
        name: "More for Sample Series 04",
        exact: true,
      }),
    )
    .toBeVisible();
});
