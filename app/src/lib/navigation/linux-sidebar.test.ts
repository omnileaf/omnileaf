import type { ComponentProps } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";
import { pagesListLook } from "#lib/settings/pages-list-look.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour.ts";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode.ts";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import AppNavigation from "./AppNavigation.svelte";

const NavigationWithAppContext = WithAppContext<
  ComponentProps<typeof AppNavigation>
>;

async function renderSidebar(): Promise<void> {
  await render(NavigationWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: AppNavigation,
    pageProps: { current: "library" },
  });
}

function link(name: string): Element {
  return page.getByRole("link", { name }).element();
}

function iconInk(name: string): string {
  const icon = link(name).querySelector("svg");
  if (icon === null) {
    throw new Error(`${name} drew no icon`);
  }
  return getComputedStyle(icon).color;
}

function sizesOf(element: Element): Record<string, string | number> {
  const style = getComputedStyle(element);
  return {
    height: element.getBoundingClientRect().height,
    corner: style.borderTopLeftRadius,
    inline: style.paddingInlineStart,
    gap: style.columnGap,
  };
}

const ROW = { height: 36, corner: "14px", inline: "12px", gap: "10px" };

beforeEach(async () => {
  await page.viewport(1280, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("draws Linux's sidebar 240px wide with rows 36px tall", async () => {
  await renderSidebar();
  const sidebar = page.getByRole("navigation", { name: "Main" }).element();

  expect(sidebar.getBoundingClientRect().width).toBe(240);
  expect(sizesOf(link("Browse"))).toEqual(ROW);
});

test("marks Linux's open section with a green icon and mutes the others", async () => {
  await renderSidebar();

  expect(iconInk("Library")).toBe(resolvedColour("--sidebar-primary", "color"));
  expect(iconInk("Browse")).toBe(resolvedColour("--muted-foreground", "color"));
});

test("draws Linux's settings sections as the sidebar's rows", () => {
  const look = pagesListLook("linux");
  const open = document.createElement("a");
  open.className = `${look.row} ${look.rowOpen}`;
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("class", look.icon);
  open.append(icon);
  document.body.append(open);

  expect(sizesOf(open)).toEqual(ROW);
  expect(getComputedStyle(open).backgroundColor).toBe(
    resolvedColour("--sidebar-accent", "backgroundColor"),
  );
  expect(getComputedStyle(icon).color).toBe(
    resolvedColour("--sidebar-primary", "color"),
  );
});
