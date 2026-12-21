import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import ReaderGuideHarness from "./ReaderGuideHarness.svelte";
import type { TapZones } from "./reader-settings.svelte.ts";

const PHONE = { width: 400, height: 800 };
const ZONE_PADDING = "16px";
const EDGE_COLUMNS = [0.3, 0.4, 0.3];
const EDGE_LABEL_TOP = "200px";
const START_ALIGNMENT = /^(?:flex|flow)-start$/u;

async function openGuide(platform: Platform, zones: TapZones): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(PHONE.width, PHONE.height);
  await render(ReaderGuideHarness, { platform, zones });
}

function zoneNamed(name: string): HTMLElement {
  const element = [
    ...document.querySelectorAll<HTMLElement>("[aria-hidden='true'] > div"),
  ].find((zone) => zone.textContent.trim() === name);
  if (element === undefined) {
    throw new Error(`the guide drew no ${name} zone`);
  }
  return element;
}

function card(): HTMLElement {
  const element = page.getByRole("note").element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("the guide drew no card");
  }
  return element;
}

function tinted(token: string): string {
  return resolvedColour(
    `color-mix(in oklab, var(${token}) 90%, transparent)`,
    "backgroundColor",
  );
}

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("tints Android's tap zones in the soft accent with a 14 label and no dashed edge", async () => {
  await openGuide("android", "lShape");
  const style = getComputedStyle(zoneNamed("Next page"));

  expect(style.backgroundColor).toBe(tinted("--native-color-tab-pill"));
  expect(style.color).toBe(
    resolvedColour("--native-color-on-tab-pill", "color"),
  );
  expect(style.borderTopWidth).toBe("0px");
  expect(style.fontSize).toBe("14px");
  expect(style.lineHeight).toBe("20px");
  expect(style.paddingTop).toBe(ZONE_PADDING);
});

test("draws Android's controls zone on the dialog colour", async () => {
  await openGuide("android", "lShape");

  expect(getComputedStyle(zoneNamed("Show the controls")).backgroundColor).toBe(
    resolvedColour("--native-color-reader-guide-menu-zone", "backgroundColor"),
  );
});

test("heads Android's guide card with no badge and ends it with a plain Got it", async () => {
  await openGuide("android", "lShape");
  const done = page.getByRole("button", { name: "Got it" }).element();

  expect(card().querySelector("svg, [data-icon]")).toBeNull();
  expect(getComputedStyle(done).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(done.getBoundingClientRect().width).toBeLessThan(
    card().getBoundingClientRect().width / 2,
  );
  const title = document.getElementById(
    card().getAttribute("aria-labelledby") ?? "",
  );
  expect(title && getComputedStyle(title).fontSize).toBe("16px");
});

test("keeps the dashed zones and the badge on the other platforms", async () => {
  await openGuide("linux", "lShape");

  expect(getComputedStyle(zoneNamed("Next page")).borderTopStyle).toBe(
    "dashed",
  );
  expect(card().querySelector("svg")).not.toBeNull();
});

test("draws Android's Got it as a plain button in the plain-button colour", async () => {
  await openGuide("android", "lShape");
  const done = page.getByRole("button", { name: "Got it" }).element();

  expect(getComputedStyle(done).color).toBe(
    resolvedColour("--native-color-on-button-plain", "color"),
  );
});

test("draws the controls zone like every other zone on the other platforms", async () => {
  await openGuide("linux", "lShape");

  expect(zoneNamed("Show the controls").className).toBe(
    zoneNamed("Next page").className,
  );
  expect(getComputedStyle(zoneNamed("Show the controls")).borderTopStyle).toBe(
    "dashed",
  );
});

test("draws Android's controls zone on the dialog colour with the edge zones as columns", async () => {
  await openGuide("android", "edges");

  expect(getComputedStyle(zoneNamed("Show the controls")).backgroundColor).toBe(
    resolvedColour("--native-color-reader-guide-menu-zone", "backgroundColor"),
  );
  expect(getComputedStyle(zoneNamed("Previous page")).backgroundColor).toBe(
    tinted("--native-color-tab-pill"),
  );
});

test("sizes Android's edge guide columns to the zones under them, 3 to 4 to 3", async () => {
  await openGuide("android", "edges");

  const widths = ["Previous page", "Show the controls", "Next page"].map(
    (name) => zoneNamed(name).getBoundingClientRect().width,
  );

  expect(widths).toEqual(EDGE_COLUMNS.map((share) => share * PHONE.width));
});

test("names Android's edge zones in the top band in title medium type, tracked 0.15px", async () => {
  await openGuide("android", "edges");
  const style = getComputedStyle(zoneNamed("Previous page"));

  expect([
    style.paddingTop,
    style.fontSize,
    style.lineHeight,
    style.fontWeight,
    style.letterSpacing,
    style.alignItems,
  ]).toEqual([
    EDGE_LABEL_TOP,
    "16px",
    "24px",
    "500",
    "0.15px",
    expect.stringMatching(START_ALIGNMENT),
  ]);
});

test("grows Android's edge zone labels' tracking with the text, as title medium", async () => {
  document.documentElement.style.setProperty("--text-scale", "1.3");
  await openGuide("android", "edges");

  expect(getComputedStyle(zoneNamed("Previous page")).letterSpacing).toBe(
    "0.195px",
  );
});

test("names Android's bottom L zone at its top, clear of the card", async () => {
  await openGuide("android", "lShape");
  const bottom = [
    ...document.querySelectorAll<HTMLElement>("[aria-hidden='true'] > div"),
  ].at(-1);

  expect(bottom?.textContent.trim()).toBe("Next page");
  expect(bottom && getComputedStyle(bottom).alignItems).toMatch(
    START_ALIGNMENT,
  );
});

test("sets an Android phone's guide words 16px inside the card on both sides", async () => {
  await openGuide("android", "lShape");
  const box = card().getBoundingClientRect();
  const words = page
    .getByText(/^Left and top go back/)
    .element()
    .getBoundingClientRect();

  expect([words.left - box.left, box.right - words.right]).toEqual([16, 16]);
});

function titleToWordsGap(): number {
  const titleLine = page
    .getByText("Tap zones: L shape")
    .element().parentElement;
  const words = page.getByText(/^Left and top go back/).element();
  if (titleLine === null) {
    throw new Error("the guide's title has no line of its own");
  }
  return (
    words.getBoundingClientRect().top - titleLine.getBoundingClientRect().bottom
  );
}

test.each<[Platform, number]>([
  ["android", 8],
  ["ios", 6],
  ["linux", 6],
])("leaves %s's guide words %ipx under the title", async (platform, gap) => {
  await openGuide(platform, "lShape");

  expect(titleToWordsGap()).toBeCloseTo(gap, 0);
});

test("sets an Android phone's guide title as title medium, tracked 0.15px", async () => {
  await openGuide("android", "lShape");
  const style = getComputedStyle(
    page.getByText("Tap zones: L shape").element(),
  );

  expect([
    style.fontSize,
    style.lineHeight,
    style.fontWeight,
    style.letterSpacing,
  ]).toEqual(["16px", "24px", "500", "0.15px"]);
});

test("veils an Android phone's page in the controls zone's colour, edgeless, while tap zones are off", async () => {
  await openGuide("android", "off");
  const style = getComputedStyle(
    zoneNamed("Swipe to turn pages. A tap shows the controls."),
  );

  expect(style.backgroundColor).toBe(
    resolvedColour("--native-color-reader-guide-menu-zone", "backgroundColor"),
  );
  expect(style.color).toBe(resolvedColour("--color-foreground", "color"));
  expect(style.boxShadow).toBe("none");
});

test("keeps the dashed veil while tap zones are off on the other platforms", async () => {
  await openGuide("linux", "off");
  const style = getComputedStyle(
    zoneNamed("Swipe to turn pages. A tap shows the controls."),
  );

  expect(style.borderTopStyle).toBe("dashed");
});
