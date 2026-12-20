import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesCreator } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesCredits from "./SeriesCredits.svelte";

const COLUMN_WIDTH = 214;
const SERIES = "0190a3e4-0000-8000-8000-000000000001";
const THREE_ROLES: readonly SeriesCreator[] = [
  { name: "Author A", roles: ["writer"], seriesCount: 1 },
  { name: "Author B", roles: ["writer"], seriesCount: 1 },
  { name: "Author C", roles: ["penciller"], seriesCount: 1 },
  { name: "Author D", roles: ["penciller"], seriesCount: 1 },
  { name: "Author E", roles: ["writer", "penciller"], seriesCount: 1 },
];
const ONE_LONG_NAME: readonly SeriesCreator[] = [
  {
    name: "Author Whose Name Runs Far Longer Than Any Column Could Hold",
    roles: ["writer"],
    seriesCount: 1,
  },
  { name: "Author C", roles: ["penciller"], seriesCount: 1 },
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

function paintedRight(element: Element, column: Element): number {
  let right = element.getBoundingClientRect().right;
  for (
    let clip = element.parentElement;
    clip !== null && clip !== column;
    clip = clip.parentElement
  ) {
    if (getComputedStyle(clip).overflowX !== "visible") {
      right = Math.min(right, clip.getBoundingClientRect().right);
    }
  }
  return right;
}

async function creditsIn(creators: readonly SeriesCreator[]) {
  await page.viewport(390, 844);
  followCorePlatform("android");
  const column = document.createElement("div");
  column.style.inlineSize = `${String(COLUMN_WIDTH)}px`;
  document.body.append(column);
  await render(SeriesCredits, {
    target: column,
    props: {
      creators,
      from: SERIES,
      onShowAll: () => undefined,
    },
  });
  await expect
    .poll(() => column.querySelectorAll("[data-credit]").length)
    .toBeGreaterThan(0);
  const right = column.getBoundingClientRect().right;
  const credits = [...column.querySelectorAll("[data-credit]")];
  const lineHeight = Number.parseFloat(
    getComputedStyle(column.querySelector("p") ?? column).lineHeight,
  );
  return {
    overflows: [...column.querySelectorAll("*")].filter(
      (element) => paintedRight(element, column) > right + 0.5,
    ).length,
    creditLines: credits.map((credit) =>
      Math.round(credit.getBoundingClientRect().height / lineHeight),
    ),
    lines: Math.round(
      (column.querySelector("p")?.getBoundingClientRect().height ?? 0) /
        lineHeight,
    ),
  };
}

test("breaks an Android phone's credits only between roles, inside the column", async () => {
  const drawn = await creditsIn(THREE_ROLES);

  expect(drawn.overflows).toBe(0);
  expect(drawn.creditLines.every((lines) => lines === 1)).toBe(true);
  expect(drawn.lines).toBeGreaterThan(1);
});

test("cuts a name too long for any line short inside the column", async () => {
  const drawn = await creditsIn(ONE_LONG_NAME);

  expect(drawn.overflows).toBe(0);
  expect(drawn.creditLines).toEqual([1, 1]);
});

test("sets an Android phone's more in the regular weight", async () => {
  await creditsIn(THREE_ROLES);
  const more = document.querySelector("p button");

  expect(more === null ? "" : getComputedStyle(more).fontWeight).toBe("400");
});

const TWO_ROLES_AND_MORE: readonly SeriesCreator[] = [
  { name: "Author A", roles: ["writer"], seriesCount: 1 },
  { name: "Author B", roles: ["writer"], seriesCount: 1 },
  { name: "Author C", roles: ["penciller"], seriesCount: 1 },
  { name: "Author D", roles: ["penciller"], seriesCount: 1 },
];

test("moves an Android phone's more to the next line on its own when both credits just fit", async () => {
  await page.viewport(390, 844);
  followCorePlatform("android");
  const column = document.createElement("div");
  column.style.inlineSize = "390px";
  document.body.append(column);
  await render(SeriesCredits, {
    target: column,
    props: {
      creators: TWO_ROLES_AND_MORE,
      from: SERIES,
      onShowAll: () => undefined,
    },
  });
  const line = column.querySelector("p");
  const words = [...column.querySelectorAll("[data-credit-words]")];
  const lastWords = words.at(-1);
  if (line === null || lastWords === undefined) {
    throw new Error("the credits are not drawn");
  }
  const bothCredits =
    lastWords.getBoundingClientRect().right - line.getBoundingClientRect().left;
  column.style.inlineSize = `${String(Math.ceil(bothCredits) + 1)}px`;

  const tops = words.map((credit) =>
    Math.round(credit.getBoundingClientRect().top),
  );
  const more = page.getByRole("button", { name: /show all 4 creators/ });

  expect({
    creditsOnOneLine: new Set(tops).size === 1,
    isMoreBelow:
      more.element().getBoundingClientRect().top >
      lastWords.getBoundingClientRect().bottom - 1,
  }).toEqual({ creditsOnOneLine: true, isMoreBelow: true });
});
