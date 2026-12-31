import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import Slider from "./slider.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test.each(["light", "dark"])(
  "draws Linux's slider thumb as a white 24 by 16 pill in the %s theme",
  async (theme) => {
    await page.viewport(1280, 800);
    document.documentElement.dataset.theme = theme;
    followCorePlatform("linux");
    await render(Slider, {
      "aria-label": "Brightness",
      value: 40,
      min: 0,
      max: 100,
      onValueChange: () => undefined,
    });
    const thumb = page.getByRole("slider", { name: "Brightness" }).element();
    const box = thumb.getBoundingClientRect();
    const style = getComputedStyle(thumb);

    expect([box.width, box.height]).toEqual([24, 16]);
    expect(style.backgroundColor).toBe("oklch(1 0 0)");
    expect(style.boxShadow).not.toMatch(/ 0px 0px 0px 1px/);
  },
);
