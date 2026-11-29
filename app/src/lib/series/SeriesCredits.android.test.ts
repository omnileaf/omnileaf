import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesCreator } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesCredits from "./SeriesCredits.svelte";

const COLUMN_WIDTH = "214px";
const CREATORS: readonly SeriesCreator[] = [
  { name: "Author A", role: "story", seriesCount: 1 },
  { name: "Author B", role: "story", seriesCount: 1 },
  { name: "Author C", role: "art", seriesCount: 1 },
  { name: "Author D", role: "art", seriesCount: 1 },
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.style.removeProperty("inline-size");
  document.body.replaceChildren();
});

test("keeps each role and its names on one line in an Android phone's narrow column", async () => {
  await page.viewport(390, 844);
  followCorePlatform("android");
  document.body.style.setProperty("inline-size", COLUMN_WIDTH);
  await render(SeriesCredits, {
    creators: CREATORS,
    from: "0190a3e4-0000-8000-8000-000000000001",
    onShowAll: () => undefined,
  });
  await expect.element(page.getByText(/Story/)).toBeVisible();
  const credits = [...document.querySelectorAll("[data-credit]")];
  const more = document.querySelector("p button");
  if (more === null) {
    throw new Error("the credits offer no more");
  }

  expect({
    credits: credits.length,
    lines: credits.map((credit) =>
      Math.round(
        credit.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(credit).lineHeight),
      ),
    ),
    moreWeight: getComputedStyle(more).fontWeight,
  }).toEqual({ credits: 2, lines: [1, 1], moreWeight: "400" });
});
