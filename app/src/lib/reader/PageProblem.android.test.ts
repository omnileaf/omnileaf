import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import PageProblem from "./PageProblem.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 900, height: 800 };
const FAILED_PAGE = 14;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function showProblem(
  { failedPage, slowPage }: { failedPage?: number; slowPage?: number },
  platform: Platform = "android",
  size = PHONE,
) {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(size.width, size.height);
  return render(PageProblem, {
    failedPage,
    slowPage,
    bookTitle: "Volume 3",
    onTryAgain: () => undefined,
    onNextPage: () => undefined,
  });
}

function drawn(element: Element | null | undefined): Element {
  if (element === null || element === undefined) {
    throw new Error("the page problem drew no such part");
  }
  return element;
}

function boxOf(element: Element | null | undefined): DOMRect {
  return drawn(element).getBoundingClientRect();
}

function sizeOf(element: Element | null | undefined): readonly number[] {
  const box = boxOf(element);
  return [box.width, box.height];
}

function colourOfClass(className: string): string {
  const probe = document.createElement("span");
  probe.className = className;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function metricsOf(element: Element): readonly string[] {
  const style = getComputedStyle(element);
  return [style.fontSize, style.lineHeight, style.fontWeight];
}

function gapsBetween(elements: readonly Element[]): readonly number[] {
  return elements
    .slice(1)
    .map(
      (element, index) => boxOf(element).top - boxOf(elements[index]).bottom,
    );
}

test("draws a page that can't be shown with a plain 48px muted Material glyph", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const media = screen.container.querySelector("[data-slot=empty-media]");
  const icon = media?.querySelector('[data-icon="image-off"]');

  expect(sizeOf(icon)).toEqual([48, 48]);
  expect(getComputedStyle(drawn(media)).backgroundColor).toBe(
    "rgba(0, 0, 0, 0)",
  );
  expect(getComputedStyle(drawn(icon)).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
});

test("sets a page that can't be shown's title as Android's 22px regular title", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const title = screen.getByRole("heading").element();

  expect(metricsOf(title)).toEqual(["22px", "28px", "400"]);
  expect(getComputedStyle(title).color).toBe(
    resolvedColour("--foreground", "color"),
  );
});

test("lets a page that can't be shown's words run 320px wide", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const words = screen.getByText(/^Page 15 may be damaged/).element();

  expect(boxOf(words.parentElement).width).toBe(320);
});

test("spaces a page that can't be shown's icon, title, words and actions 16px apart", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const parts = [
    screen.container.querySelector("[data-slot=empty-media]"),
    screen.getByRole("heading").element(),
    screen.getByText(/^Page 15 may be damaged/).element(),
    screen.getByRole("button", { name: "Try again" }).element(),
  ].map(drawn);

  expect(gapsBetween(parts)).toEqual([16, 16, 16]);
});

test("draws Try again outlined in the muted ink and Next page filled, both 40px tall with 20px Material icons", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();
  const next = screen.getByRole("button", { name: "Next page" }).element();

  expect(boxOf(tryAgain).height).toBe(40);
  expect(boxOf(next).height).toBe(40);
  expect(metricsOf(tryAgain)).toEqual(["14px", "20px", "500"]);
  expect(getComputedStyle(tryAgain).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
  expect(sizeOf(tryAgain.querySelector('[data-icon="refresh-cw"]'))).toEqual([
    20, 20,
  ]);
  expect(sizeOf(next.querySelector('[data-icon="chevron-right"]'))).toEqual([
    20, 20,
  ]);
});

test("keeps a page that can't be shown as it was on an Android tablet", async () => {
  const screen = await showProblem(
    { failedPage: FAILED_PAGE },
    "android",
    TABLET,
  );

  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();

  expect(tryAgain.querySelector("svg")).not.toBeNull();
  expect(tryAgain.querySelector("[data-icon]")).toBeNull();
});

test("keeps a page that can't be shown as it was on an iPhone", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE }, "ios");

  const title = screen.getByRole("heading").element();

  expect(getComputedStyle(title).fontWeight).toBe("600");
  expect(
    screen.container.querySelector("[data-slot=empty-media] svg"),
  ).not.toBeNull();
});

test("says a slow page is loading in the foreground ink", async () => {
  const screen = await showProblem({ slowPage: FAILED_PAGE });

  const label = screen.getByText("Loading page 15").element();

  expect(getComputedStyle(label).color).toBe(
    resolvedColour("--foreground", "color"),
  );
});

test("keeps a slow page's words muted on an iPhone", async () => {
  const screen = await showProblem({ slowPage: FAILED_PAGE }, "ios");

  const label = screen.getByText("Loading page 15").element();

  expect(getComputedStyle(label).color).toBe(colourOfClass("text-muted"));
});
