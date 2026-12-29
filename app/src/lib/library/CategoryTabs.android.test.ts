import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { ComponentProps } from "svelte";

import "../../app.css";

import { screenshotModeTurned } from "../../../tests/components/screenshot-mode.ts";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";

import type { LibraryCategory } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import CategoryTabs from "./CategoryTabs.svelte";

const MORE_THAN_FIT = 24;
const TabsWithAppContext = WithAppContext<ComponentProps<typeof CategoryTabs>>;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

function insetOf(element: Element, menu: Element): number {
  const words = document.createRange();
  words.selectNodeContents(element);
  return Math.round(
    words.getBoundingClientRect().left - menu.getBoundingClientRect().left,
  );
}

test("heads and rules an Android tablet's categories menu at the menu's own inset", async () => {
  await page.viewport(820, 1180);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await render(TabsWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: CategoryTabs,
    pageProps: {
      arranged: Array.from({ length: MORE_THAN_FIT }, (_, at) => ({
        id: {
          kind: "category" as const,
          id: String(at) as LibraryCategory["id"],
        },
        name: `Category ${String(at)}`,
        isHidden: false,
      })),
      chosen: "",
      onChoose: () => undefined,
    },
  });
  await page.getByRole("button", { name: "More categories" }).click();
  const opened = page.getByRole("menu");
  await expect.element(opened).toBeVisible();
  const menu = opened.element();
  const heading = menu.querySelector("p");
  const rule = menu.querySelector("hr, [role=separator]");
  if (heading === null || rule === null) {
    throw new Error("the categories menu drew no heading or rule");
  }

  expect(insetOf(heading, menu)).toBe(16);
  expect(getComputedStyle(heading).fontSize).toBe("12px");
  expect(Math.round(rule.getBoundingClientRect().left)).toBe(
    Math.round(menu.getBoundingClientRect().left) + 16,
  );
  expect(getComputedStyle(rule).borderTopColor).toBe("rgb(171, 180, 172)");
});
