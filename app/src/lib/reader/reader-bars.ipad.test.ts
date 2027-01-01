import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import GuidedPanelBarHarness from "./GuidedPanelBarHarness.svelte";
import ReaderHudHarness from "./ReaderHudHarness.svelte";
import ReaderTopBarHarness from "./ReaderTopBarHarness.svelte";

const TOUCH_TARGET = 44;
const KNOB = { width: 38, height: 24 };
const THUMBNAILS = 11;
const MORE = "More for Volume 2";
const SCREENS = [
  { held: "upright", width: 834, height: 1194 },
  { held: "on its side", width: 1180, height: 820 },
] as const;

type Harness = typeof GuidedPanelBarHarness;

async function open(
  harness: Harness,
  screen: { readonly width: number; readonly height: number },
  shown: Record<string, unknown> = {},
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform("ios");
  document.documentElement.dataset.theme = "dark";
  await page.viewport(screen.width, screen.height);
  await render(harness, { platform: "ios", ...shown });
}

function box(role: "link" | "button" | "group", name: string | RegExp) {
  return page.getByRole(role, { name }).element().getBoundingClientRect();
}

function expectRound(element: Element): void {
  expect(
    Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
  ).toBeGreaterThanOrEqual(element.getBoundingClientRect().height / 2);
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

for (const screen of SCREENS) {
  test(`leads an iPad's bar ${screen.held} with a round Back`, async () => {
    await open(ReaderTopBarHarness, screen);
    const back = page.getByRole("link", { name: "Back to Sample Series" });
    const { width, height } = back.element().getBoundingClientRect();

    expect([width, height]).toEqual([TOUCH_TARGET, TOUCH_TARGET]);
    expectRound(back.element());
    expect(back.element().textContent.trim()).toBe("");
  });

  test(`puts the title in the middle of an iPad's bar ${screen.held}`, async () => {
    await open(ReaderTopBarHarness, screen);
    const title = box("button", /Jump to a book/);

    expect(title.left + title.width / 2).toBeCloseTo(screen.width / 2, 0);
    expect(title.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
    expect(page.getByRole("navigation").elements()).toHaveLength(0);
  });

  test(`keeps a title too long for an iPad's bar ${screen.held} between its buttons`, async () => {
    await open(ReaderTopBarHarness, screen, {
      seriesTitle: "Sample Series with a very long name ".repeat(6),
    });
    const title = box("button", /Jump to a book/);

    expect(title.left).toBeGreaterThanOrEqual(
      box("link", "Back to Sample Series").right,
    );
    expect(title.right).toBeLessThanOrEqual(
      box("group", "Reader actions").left,
    );
    expect(box("group", "Reader actions").right).toBeLessThanOrEqual(
      screen.width,
    );
  });

  test(`gathers bookmark, settings and More in one capsule on an iPad ${screen.held}`, async () => {
    await open(ReaderTopBarHarness, screen);
    const actions = page.getByRole("group", { name: "Reader actions" });
    const buttons = actions.getByRole("button").elements();

    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Bookmark this page",
      "Reading settings",
      MORE,
    ]);
    expectRound(actions.element());
    for (const button of buttons) {
      const { width, height } = button.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(TOUCH_TARGET);
    }
  });

  test(`opens More as a menu from its button on an iPad ${screen.held} and hands the focus back`, async () => {
    await open(ReaderTopBarHarness, screen);
    const more = page.getByRole("button", { name: MORE });
    await more.click();

    await expect.element(page.getByRole("menu")).toBeVisible();
    expect(page.getByRole("dialog").elements()).toHaveLength(0);
    await userEvent.keyboard("{Escape}");

    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    await expect.element(more).toHaveFocus();
  });

  test(`holds the pages in a capsule with the quick settings and time left in their own on an iPad ${screen.held}`, async () => {
    await open(ReaderHudHarness, screen);
    const pages = page.getByRole("group", { name: "Pages" }).element();
    const quick = page.getByRole("group", { name: "Quick settings" }).element();
    const time = page.getByText(/left in this chapter$/).element();

    for (const capsule of [pages, quick, time]) {
      expectRound(capsule);
    }
    expect(quick.getBoundingClientRect().bottom).toBeLessThan(
      pages.getBoundingClientRect().top,
    );
    expect(time.getBoundingClientRect().top).toBeGreaterThan(
      pages.getBoundingClientRect().bottom,
    );
    for (const button of page
      .getByRole("group", { name: "Quick settings" })
      .getByRole("button")
      .elements()) {
      expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        TOUCH_TARGET,
      );
    }
  });

  test(`draws an iPad's slider ${screen.held} with the wide white knob`, async () => {
    await open(ReaderHudHarness, screen);
    const knob = document
      .querySelector("[data-progress-thumb]")
      ?.getBoundingClientRect();

    expect([knob?.width, knob?.height]).toEqual([KNOB.width, KNOB.height]);
  });

  test(`shows as many thumbnails as fit on a plate over an iPad's slider ${screen.held}`, async () => {
    await open(ReaderHudHarness, screen, { showsPreviews: true });
    page.getByRole("slider").element().focus();
    const list = page.getByRole("list", { name: "Nearby pages" });
    await expect.element(list).toBeVisible();
    const pages = page.getByRole("group", { name: "Pages" }).element();
    const plate = list.element().parentElement ?? document.body;

    expect(plate.contains(pages)).toBe(false);
    expect(plate.getBoundingClientRect().bottom).toBeLessThan(
      pages.getBoundingClientRect().top,
    );
    expect(list.getByRole("button").elements()).toHaveLength(THUMBNAILS);
  });

  test(`sets the guided panels in a capsule on an iPad ${screen.held}`, async () => {
    await open(GuidedPanelBarHarness, screen);

    expectRound(page.getByRole("group", { name: "Guided panels" }).element());
    for (const button of page.getByRole("button").elements()) {
      const { width, height } = button.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(TOUCH_TARGET);
      expectRound(button);
    }
  });
}

test("keeps the page fit among an iPad's quick settings on its side", async () => {
  await open(ReaderHudHarness, SCREENS[1]);

  await expect
    .element(page.getByRole("button", { name: "Fit", exact: true }))
    .toBeVisible();
});

test("opens the light over an iPad's page as a small panel and not a sheet", async () => {
  await open(ReaderHudHarness, SCREENS[1]);
  await page.getByRole("button", { name: "Light", exact: true }).click();
  const light = page.getByRole("dialog");

  await expect.element(light).toBeVisible();
  expect(light.element().getBoundingClientRect().width).toBeLessThan(
    SCREENS[1].width / 2,
  );
});
