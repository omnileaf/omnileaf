import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { RelatedSeries as Related } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import RelatedSeries from "./RelatedSeries.svelte";

const BOARD = {
  heading: ["16px", "24px", "500"],
  columnGap: "8px",
  coverRadius: "4px",
  coverEdge: "0px",
  title: ["14px", "20px", "400"],
  badgeHeight: 24,
  badgeFill: "rgb(208, 232, 215)",
  badgeText: "rgb(65, 87, 73)",
} as const;

const RELATED: Related = {
  id: "0190a3e4-0000-8000-8000-0000000000a1" as Related["id"],
  localNumber: 161,
  title: "Sample Series 07",
  cover: null,
  bookCount: 5,
  readCount: 3,
  reason: { kind: "sameWriter" },
  isAdult: false,
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

function typeOf(element: Element): string[] {
  const style = getComputedStyle(element);
  return [style.fontSize, style.lineHeight, style.fontWeight];
}

test("draws an Android phone's other series as the series page's own tiles", async () => {
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await render(RelatedSeries, {
    related: [RELATED],
    usesStandIns: false,
    adultTreatment: "show",
  });
  const heading = page.getByRole("heading", { name: "Also in your library" });
  await expect.element(heading).toBeVisible();
  const list = page.getByRole("list").element();
  const cover = list.querySelector("a > span");
  const title = page.getByText(RELATED.title).element();
  const badge = page.getByText("Same writer").element().parentElement;
  if (cover === null || badge === null) {
    throw new Error("the tile is not drawn");
  }

  expect({
    heading: typeOf(heading.element()),
    columnGap: getComputedStyle(list).columnGap,
    coverRadius: getComputedStyle(cover).borderTopLeftRadius,
    coverEdge: getComputedStyle(cover).borderTopWidth,
    title: typeOf(title),
    badgeHeight: badge.getBoundingClientRect().height,
    badgeFill: getComputedStyle(badge).backgroundColor,
    badgeText: getComputedStyle(badge).color,
  }).toEqual(BOARD);
});

test("tracks an Android phone's reason badge 0.5px and its progress line 0.4px, as the board's tile labels", async () => {
  await page.viewport(390, 844);
  followCorePlatform("android");
  await render(RelatedSeries, {
    related: [RELATED],
    usesStandIns: false,
    adultTreatment: "show",
  });
  const reason = page.getByText("Same writer").element();
  const progress = page.getByText("60% read").element();

  expect(getComputedStyle(reason).letterSpacing).toBe("0.5px");
  expect([
    ...typeOf(progress),
    getComputedStyle(progress).letterSpacing,
  ]).toEqual(["12px", "16px", "400", "0.4px"]);
});
