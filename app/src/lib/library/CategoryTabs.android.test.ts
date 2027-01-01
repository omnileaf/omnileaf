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
  document.body.replaceChildren();
});

async function tabsAt(width: number, height: number): Promise<void> {
  await page.viewport(width, height);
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
}

test.each([
  { held: "upright", width: 820, height: 1180 },
  { held: "sideways", width: 1280, height: 800 },
])(
  "lists every category in the phone's sheet on a tablet held $held",
  async ({ width, height }) => {
    await tabsAt(width, height);

    await page.getByRole("button", { name: "Every category" }).click();

    const sheet = page.getByRole("dialog", { name: "Categories" });
    await expect.element(sheet).toBeVisible();
    expect(sheet.getByRole("radio").elements()).toHaveLength(MORE_THAN_FIT);
  },
);
