import type { ComponentProps } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { compositedContrast } from "../../../tests/components/contrast-ratio.ts";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode.ts";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import TopTabBar from "./TopTabBar.svelte";

const TopTabBarWithAppContext = WithAppContext<
  ComponentProps<typeof TopTabBar>
>;

const READABLE = 4.5;
const COVERS = {
  teal: "rgb(0, 150, 136)",
  yellow: "rgb(255, 184, 0)",
  white: "rgb(255, 255, 255)",
  black: "rgb(0, 0, 0)",
} as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.tapTargets;
  delete document.documentElement.dataset.boldText;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

for (const theme of ["light", "dark"] as const) {
  for (const [name, cover] of Object.entries(COVERS)) {
    test(`keeps every tab readable over a ${name} cover's glow in the ${theme} theme`, async () => {
      await page.viewport(820, 1180);
      document.documentElement.dataset.theme = theme;
      followCorePlatform("ios");
      await render(TopTabBarWithAppContext, {
        screenshotMode: screenshotModeTurned("off"),
        page: TopTabBar,
        pageProps: { current: "library", isOverGlow: true },
      });
      const bar = getComputedStyle(
        page.getByRole("navigation", { name: "Main" }).element(),
      ).backgroundColor;
      const chosen = page.getByRole("link", { name: "Library" }).element();
      const other = page.getByRole("link", { name: "History" }).element();
      const pill = getComputedStyle(chosen).backgroundColor;

      expect(
        compositedContrast(chosen, [cover, bar, pill]),
      ).toBeGreaterThanOrEqual(READABLE);
      expect(compositedContrast(other, [cover, bar])).toBeGreaterThanOrEqual(
        READABLE,
      );
    });
  }
}

const UPRIGHT_IPADS = { "narrowest iPad": 744, "11 inch iPad": 834 } as const;
const USUAL_TEXT_PX = 15;
const MOST_GROWTH = 1.5;

test.each(
  Object.entries(UPRIGHT_IPADS).flatMap(([ipad, width]) =>
    [1, 1.3, 2].map((textScale) => ({ ipad, width, textScale })),
  ),
)(
  "shows every tab's whole name on the upright $ipad with every accessibility choice on at $textScale times the text",
  async ({ width, textScale }) => {
    await page.viewport(width, 1133);
    followCorePlatform("ios");
    const root = document.documentElement;
    root.dataset.tapTargets = "larger";
    root.dataset.boldText = "on";
    root.style.setProperty("--text-scale", String(textScale));
    await render(TopTabBarWithAppContext, {
      screenshotMode: screenshotModeTurned("off"),
      page: TopTabBar,
      pageProps: { current: "library" },
    });

    for (const name of ["Library", "Browse", "History", "Settings"]) {
      const words = page.getByText(name, { exact: true }).element();
      expect(words.scrollWidth, name).toBeLessThanOrEqual(words.clientWidth);
      expect(
        Number.parseFloat(getComputedStyle(words).fontSize),
        name,
      ).toBeGreaterThanOrEqual(
        USUAL_TEXT_PX * Math.min(textScale, MOST_GROWTH),
      );
    }
  },
);
