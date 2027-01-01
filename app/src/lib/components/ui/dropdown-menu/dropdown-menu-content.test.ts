import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { followCorePlatform } from "#lib/page/platform.ts";

import KitMenuHarness from "../KitMenuHarness.svelte";
import MenuNamingHarness from "./MenuNamingHarness.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 900, height: 800 };

afterEach(() => {
  document.body.replaceChildren();
  delete document.documentElement.dataset.platform;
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

test("leaves focus with the opener while the mouse moves over the menu closing", async () => {
  const slowExit = document.createElement("style");
  slowExit.textContent =
    '[role="menu"] { transition: opacity 60s !important; animation: none !important; } [role="menu"][data-state="closed"] { opacity: 0 !important; }';
  document.head.append(slowExit);
  onTestFinished(() => {
    slowExit.remove();
  });
  await render(MenuNamingHarness, { opener: "More" });
  const opener = page.getByRole("button", { name: "More" });
  await opener.click();
  const item = page.getByRole("menuitem", { name: "Mark read" }).element();
  const menu = item.closest<HTMLElement>('[role="menu"]');

  await page.getByRole("menuitem", { name: "Mark read" }).click();
  await expect.element(opener).toHaveFocus();
  expect(menu?.isConnected).toBe(true);
  expect(menu?.dataset.state).toBe("closed");
  item.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      cancelable: true,
      pointerType: "mouse",
    }),
  );

  await expect.element(opener).toHaveFocus();
});

for (const [name, platform, size, isLocked] of [
  ["an Android phone", "android", PHONE, false],
  ["an Android tablet", "android", TABLET, true],
  ["an iPhone", "ios", PHONE, true],
  ["a Mac", "macos", TABLET, true],
] as const) {
  test(`${isLocked ? "locks the page's scrolling" : "leaves the page's scrolling to the menu's shield"} while a menu is open on ${name}`, async () => {
    followCorePlatform(platform);
    await page.viewport(size.width, size.height);
    await render(MenuNamingHarness, { opener: "More" });

    await page.getByRole("button", { name: "More" }).click();

    await expect.element(page.getByRole("menu")).toBeVisible();
    expect(document.body.style.overflow).toBe(isLocked ? "hidden" : "");
    expect(document.querySelector("[data-menu-shield]")).not.toBeNull();
  });
}

test.each([true, false])(
  "measures the safe area of an Android menu before it is painted only when it starts open: %s",
  async (isOpen) => {
    followCorePlatform("android");
    const measure = vi.spyOn(window, "getComputedStyle");
    onTestFinished(() => {
      measure.mockRestore();
      delete document.documentElement.dataset.platform;
    });
    const measuredAsItCame = new Promise<boolean>((resolve) => {
      const arrivals = new MutationObserver(() => {
        const shield = document.querySelector("[data-menu-shield]");
        if (shield !== null) {
          arrivals.disconnect();
          resolve(measure.mock.calls.some(([asked]) => asked === shield));
        }
      });
      arrivals.observe(document.body, { childList: true, subtree: true });
    });

    await render(MenuNamingHarness, { opener: "More", isOpen });

    expect(await measuredAsItCame).toBe(isOpen);
  },
);
