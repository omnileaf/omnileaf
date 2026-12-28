import { createRawSnippet } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import StepButton from "./StepButton.svelte";

const PHONE = { width: 390, height: 844 } as const;
const NO_FILL = "rgba(0, 0, 0, 0)";
const KIT = {
  light: {
    accent: "rgb(50, 106, 77)",
    disabledFill: "rgba(44, 53, 46, 0.1)",
    disabledLabel: "rgba(44, 53, 46, 0.38)",
  },
  dark: {
    accent: "rgb(120, 217, 159)",
    disabledFill: "rgba(222, 232, 223, 0.1)",
    disabledLabel: "rgba(222, 232, 223, 0.38)",
  },
} as const;
const THEMES = ["light", "dark"] as const;

const label = createRawSnippet(() => ({ render: () => "<span>Next</span>" }));

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

async function drawn(
  theme: keyof typeof KIT,
  button: { kind: "primary" | "quiet"; disabled?: boolean },
) {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
  document.documentElement.dataset.theme = theme;
  const screen = await render(StepButton, {
    ...button,
    onclick: () => undefined,
    children: label,
  });
  const { backgroundColor, color, opacity } = getComputedStyle(
    screen.getByRole("button").element(),
  );
  return { backgroundColor, color, opacity };
}

for (const theme of THEMES) {
  const { accent, disabledFill, disabledLabel } = KIT[theme];

  test(`greys a primary step that is off as the kit does in the ${theme} theme`, async () => {
    expect(await drawn(theme, { kind: "primary", disabled: true })).toEqual({
      backgroundColor: disabledFill,
      color: disabledLabel,
      opacity: "1",
    });
  });

  test(`greys only the words of a quiet step that is off in the ${theme} theme`, async () => {
    expect(await drawn(theme, { kind: "quiet", disabled: true })).toEqual({
      backgroundColor: NO_FILL,
      color: disabledLabel,
      opacity: "1",
    });
  });

  test(`fills a primary step that is on in the ${theme} theme`, async () => {
    const step = await drawn(theme, { kind: "primary" });

    expect(step.backgroundColor).toBe(accent);
    expect(step.opacity).toBe("1");
  });
}

test("draws a 24px spinner in a step at work, as large as the icon of a button this tall", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
  const screen = await render(StepButton, {
    kind: "primary",
    isWorking: true,
    onclick: () => undefined,
    children: label,
  });

  const step = screen.getByRole("button").element();
  const spinner = step.querySelector("[data-slot=spinner]");
  expect(step.getBoundingClientRect().height).toBe(56);
  expect(spinner?.getBoundingClientRect().width).toBe(24);
});
