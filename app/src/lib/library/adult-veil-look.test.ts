import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import AdultVeil from "./AdultVeil.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };

async function veilOn(
  platform: Platform,
  window: { readonly width: number; readonly height: number },
): Promise<{ veil: CSSStyleDeclaration; mark: CSSStyleDeclaration }> {
  await page.viewport(window.width, window.height);
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await render(AdultVeil, { onPointer: false });
  const label = page.getByText("18+").element();
  const veil = label.parentElement;
  const mark = veil?.firstElementChild;
  if (veil === null || mark === null || mark === undefined) {
    throw new Error("the veil drew no mark");
  }
  return { veil: getComputedStyle(veil), mark: getComputedStyle(mark) };
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test.each<Platform>(["ios", "android"])(
  "dims the whole cover on %s phones, with white words and a plain mark",
  async (platform) => {
    const { veil, mark } = await veilOn(platform, PHONE);

    expect(veil.color).toBe("rgb(255, 255, 255)");
    expect(mark.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  },
);

test("keeps today's veil on an iPad", async () => {
  const { veil, mark } = await veilOn("ios", TABLET);

  expect(veil.color).not.toBe("rgb(255, 255, 255)");
  expect(mark.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
});

test("marks an Android phone's veiled cover with a 20px eye, 14px 18+ and an 11px hint", async () => {
  await veilOn("android", PHONE);

  const type = (text: string) => {
    const style = getComputedStyle(page.getByText(text).element());
    return [style.fontSize, style.lineHeight, style.fontWeight];
  };
  const eye = document
    .querySelector("svg, [data-icon]")
    ?.getBoundingClientRect();

  expect({
    eye: [eye?.width, eye?.height],
    label: type("18+"),
    hint: type("Tap to show"),
  }).toEqual({
    eye: [20, 20],
    label: ["14px", "20px", "500"],
    hint: ["11px", "16px", "500"],
  });
});

test("keeps the iPhone's veil words as they were", async () => {
  await veilOn("ios", PHONE);

  const label = getComputedStyle(page.getByText("18+").element());

  expect([
    label.fontWeight,
    document.querySelector("[data-icon]")?.getBoundingClientRect().width,
  ]).toEqual(["700", 18]);
});

function asRgba(colour: string): string {
  const swatch = document.createElement("canvas").getContext("2d", {
    willReadFrequently: true,
  });
  if (swatch === null) {
    throw new Error("no canvas to read the colour on");
  }
  swatch.fillStyle = colour;
  swatch.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = swatch.getImageData(0, 0, 1, 1).data;
  return `rgba(${String(red)}, ${String(green)}, ${String(blue)}, ${String(Math.round(((alpha ?? 0) / 255) * 100) / 100)})`;
}

test.each([
  ["light", "rgba(7, 3, 1, 0.68)"],
  ["dark", "rgba(28, 13, 9, 0.68)"],
])(
  "tints an Android phone's %s veil from black and the accent",
  async (theme, scrim) => {
    await veilOn("android", PHONE);
    document.documentElement.dataset.theme = theme;

    const veil = page.getByText("18+").element().parentElement;

    expect(
      asRgba(getComputedStyle(veil ?? document.body).backgroundColor),
    ).toBe(scrim);
  },
);
