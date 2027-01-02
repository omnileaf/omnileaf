import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { RelatedSeries as Related } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import RelatedSeries from "./RelatedSeries.svelte";

const PAGE_GUTTER = "16px";
const IPHONE = { width: 393, height: 852 };
const RELATED = [1, 2, 3].map((number): Related => ({
  id: `0190a3e4-0000-8000-8000-0000000000a${String(number)}` as Related["id"],
  localNumber: number,
  title: `Sample Series 0${String(number)}`,
  cover: null,
  bookCount: 5,
  readCount: 3,
  reason: { kind: "sameWriter" },
  isAdult: false,
}));

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.removeAttribute("style");
  document.body.replaceChildren();
});

async function columnsAt(scale: number): Promise<number> {
  await page.viewport(IPHONE.width, IPHONE.height);
  document.body.style.margin = "0";
  document.body.style.paddingInline = PAGE_GUTTER;
  followCorePlatform("ios");
  document.documentElement.style.setProperty("--text-scale", String(scale));
  await render(RelatedSeries, {
    related: RELATED,
    usesStandIns: false,
    adultTreatment: "show",
  });
  const tiles = page.getByRole("listitem").elements();
  return new Set(tiles.map((tile) => tile.getBoundingClientRect().left)).size;
}

test("sets an iPhone's other series in three columns", async () => {
  expect(await columnsAt(1)).toBe(3);
});

test.each([1.3, 2])(
  "gives an iPhone's other series fewer, wider covers with text at %s times its size",
  async (scale) => {
    expect(await columnsAt(scale)).toBeLessThan(3);

    for (const { title } of RELATED) {
      const name = page.getByText(title).element();
      expect(name.scrollWidth, title).toBeLessThanOrEqual(name.clientWidth);
    }
  },
);
