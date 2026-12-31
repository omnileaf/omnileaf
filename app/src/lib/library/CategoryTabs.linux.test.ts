import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { ComponentProps } from "svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode.ts";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";

import type { LibraryCategory } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import CategoryTabs from "./CategoryTabs.svelte";

const FEW = 3;
const MORE_THAN_FIT = 24;
const FULLY_ROUND = "3.35544e+07px";
const SEGMENT_RING = / 0px 0px 0px 1px/;
const TabsWithAppContext = WithAppContext<ComponentProps<typeof CategoryTabs>>;

async function renderTabs(count: number, chosen: string): Promise<void> {
  await render(TabsWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: CategoryTabs,
    pageProps: {
      arranged: Array.from({ length: count }, (_, at) => ({
        id: {
          kind: "category" as const,
          id: String(at) as LibraryCategory["id"],
        },
        name: `Category ${String(at)}`,
        isHidden: false,
      })),
      chosen,
      onChoose: () => undefined,
    },
  });
}

function tab(at: number): Element {
  return page.getByRole("tab").nth(at).element();
}

function strip(): Element {
  return page.getByRole("tablist").element();
}

beforeEach(async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
  await document.fonts.load('600 14px "Geist"');
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("draws Linux's categories as pills in a pill track that hugs them", async () => {
  await renderTabs(FEW, "0");
  const track = getComputedStyle(strip());
  const chosen = getComputedStyle(tab(0));
  const row = strip().parentElement;
  if (row === null) {
    throw new Error("the categories drew no row");
  }

  expect(strip().getBoundingClientRect().height).toBe(36);
  expect(tab(0).getBoundingClientRect().height).toBe(28);
  expect(track.borderTopLeftRadius).toBe(FULLY_ROUND);
  expect(track.backgroundColor).toBe(
    resolvedColour("--muted", "backgroundColor"),
  );
  expect(chosen.boxShadow).toMatch(SEGMENT_RING);
  expect(chosen.fontWeight).toBe("600");
  expect(getComputedStyle(row).borderBottomWidth).toBe("0px");
  expect(strip().getBoundingClientRect().width).toBeLessThan(
    row.getBoundingClientRect().width / 2,
  );
});

test("keeps every Linux category's place as another is chosen", async () => {
  await renderTabs(FEW, "0");
  const before = [0, 1, 2].map((at) => tab(at).getBoundingClientRect().x);
  document.body.replaceChildren();

  await renderTabs(FEW, "2");

  expect([0, 1, 2].map((at) => tab(at).getBoundingClientRect().x)).toEqual(
    before,
  );
});

test("keeps More beside Linux's track when the categories don't fit", async () => {
  await renderTabs(MORE_THAN_FIT, "0");
  const more = page.getByRole("button", { name: "More categories" }).element();

  expect(more.getBoundingClientRect().right).toBeLessThanOrEqual(
    window.innerWidth,
  );
  expect(strip().getBoundingClientRect().right).toBeLessThanOrEqual(
    more.getBoundingClientRect().left,
  );
});
