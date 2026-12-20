import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import type { Platform } from "#lib/ipc/bindings.ts";

import AlertHarness from "./AlertHarness.svelte";
import TitleAndWordsAlert from "./TitleAndWordsAlert.svelte";
import type { AlertTone } from "./tones.ts";

const ICON_SIZE = 16;

async function showAlert(
  platform: Platform,
  tone: AlertTone,
  dismissible = true,
) {
  document.documentElement.dataset.platform = platform;
  document.documentElement.dataset.theme = "light";
  await render(AlertHarness, {
    tone,
    onDismiss: () => undefined,
    dismissible,
  });
  const title = page.getByText("Sample Comics looks empty").element();
  const alert = title.closest<HTMLElement>("[data-slot=alert]");
  if (alert === null) {
    throw new Error("the title sits outside an alert");
  }
  return {
    alert,
    title,
    icon: alert.querySelector(":scope > svg"),
    description: page.getByText("Nothing in your library changed.").element(),
  };
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test("rounds an alert to 10px and pads it 12px by 16px", async () => {
  const { alert } = await showAlert("linux", "plain");

  const style = getComputedStyle(alert);

  expect(style.borderTopLeftRadius).toBe("10px");
  expect(style.padding).toBe("12px 16px");
});

test("sets a 16px icon, a medium title and a muted description", async () => {
  const { icon, title, description } = await showAlert("linux", "plain");

  const box = icon?.getBoundingClientRect();

  expect([box?.width, box?.height]).toEqual([ICON_SIZE, ICON_SIZE]);
  expect(getComputedStyle(title).fontWeight).toBe("500");
  expect(getComputedStyle(description).color).toBe(
    resolvedColour("--secondary-text", "color"),
  );
  expect(getComputedStyle(description).fontSize).toBe("14px");
});

test("writes a warning's description in the warning's own ink", async () => {
  const { alert, description } = await showAlert("linux", "warning");

  expect(getComputedStyle(description).color).toBe(
    getComputedStyle(alert).color,
  );
});

const ANDROID_FILLS = {
  plain: "--android-container",
  warning: "--warning-soft",
} as const;

for (const tone of ["plain", "warning"] as const) {
  test(`lays a ${tone} alert on Android's ${tone === "plain" ? "tonal container" : "warning fill"} without an edge`, async () => {
    const { alert } = await showAlert("android", tone);

    const style = getComputedStyle(alert);

    expect(style.backgroundColor).toBe(
      resolvedColour(ANDROID_FILLS[tone], "backgroundColor"),
    );
    expect(style.borderTopWidth).toBe("0px");
    expect(style.borderTopLeftRadius).toBe("12px");
  });
}

const DISMISS_RESERVE = "32px";

test("keeps room for Android's corner dismiss button beside the text", async () => {
  const { title, description } = await showAlert("android", "plain");

  expect(getComputedStyle(title).paddingInlineEnd).toBe(DISMISS_RESERVE);
  expect(getComputedStyle(description).paddingInlineEnd).toBe(DISMISS_RESERVE);
});

test("gives an Android alert without a dismiss button the full width", async () => {
  const { title, description } = await showAlert("android", "warning", false);

  expect(getComputedStyle(title).paddingInlineEnd).toBe("0px");
  expect(getComputedStyle(description).paddingInlineEnd).toBe("0px");
});

for (const platform of ["linux", "ios", "windows"] as const) {
  test(`reserves no dismiss room beside the text on ${platform}`, async () => {
    const { title, description } = await showAlert(platform, "plain");

    expect(getComputedStyle(title).paddingInlineEnd).toBe("0px");
    expect(getComputedStyle(description).paddingInlineEnd).toBe("0px");
  });
}

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };

async function warningIconColour(
  platform: Platform,
  screen: { readonly width: number; readonly height: number },
  theme: "light" | "dark",
): Promise<string> {
  await page.viewport(screen.width, screen.height);
  const { alert } = await showAlert(platform, "warning");
  document.documentElement.dataset.theme = theme;
  const icon = alert.querySelector(":scope > svg, :scope > [data-icon]");
  return getComputedStyle(icon ?? alert).color;
}

test("draws a warning alert's icon in the warning amber on a dark Android phone", async () => {
  expect(await warningIconColour("android", PHONE, "dark")).toBe(
    resolvedColour("--color-warning", "color"),
  );
});

test("keeps a warning alert's icon in the warning ink on a light Android phone", async () => {
  expect(await warningIconColour("android", PHONE, "light")).toBe(
    resolvedColour("--color-on-warning", "color"),
  );
});

test.each([
  ["an Android tablet", "android", TABLET],
  ["an iPhone", "ios", PHONE],
  ["a Linux desktop", "linux", { width: 1280, height: 800 }],
] as const)(
  "keeps a dark warning alert's icon in the warning ink on %s",
  async (_name, platform, screen) => {
    expect(await warningIconColour(platform, screen, "dark")).toBe(
      resolvedColour("--color-on-warning", "color"),
    );
  },
);

function partsOf(alert: HTMLElement): {
  title: DOMRect;
  words: DOMRect;
  card: DOMRect;
} {
  const part = (slot: string): DOMRect => {
    const element = alert.querySelector(`[data-slot=${slot}]`);
    if (element === null) {
      throw new Error(`the alert has no ${slot}`);
    }
    return element.getBoundingClientRect();
  };
  return {
    title: part("alert-title"),
    words: part("alert-description"),
    card: alert.getBoundingClientRect(),
  };
}

async function titleRowOn(
  platform: Platform,
  screen: { readonly width: number; readonly height: number },
): Promise<{ title: number; words: number }> {
  await page.viewport(screen.width, screen.height);
  const { alert } = await showAlert(platform, "warning", false);
  const { title, words, card } = partsOf(alert);
  return {
    title: title.top - card.top,
    words: words.top - title.bottom,
  };
}

test("sets an Android phone alert's title on its own 20px line, its words 4px under it", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const { alert } = await showAlert("android", "warning", false);
  const { title, words, card } = partsOf(alert);

  expect({
    title: [title.top - card.top, title.height],
    words: words.top - title.bottom,
  }).toEqual({ title: [16, 20], words: 4 });
});

test("ends an Android phone alert of a title and words 20px under its words, as the designs' alert does", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.platform = "android";
  await render(TitleAndWordsAlert, {});
  const alert =
    document.querySelector<HTMLElement>("[data-slot=alert]") ?? document.body;
  const { words, card } = partsOf(alert);

  expect(card.bottom - words.bottom).toBe(20);
});

test.each([
  ["an Android tablet", "android", TABLET, { title: 16, words: 2 }],
  ["an iPhone", "ios", PHONE, { title: 13, words: 2 }],
  [
    "a Linux desktop",
    "linux",
    { width: 1280, height: 800 },
    { title: 13, words: 2 },
  ],
  [
    "a Windows desktop",
    "windows",
    { width: 1280, height: 800 },
    { title: 15, words: 2 },
  ],
] as const)(
  "keeps an alert's title row where it sits on %s",
  async (_name, platform, screen, expected) => {
    expect(await titleRowOn(platform, screen)).toEqual(expected);
  },
);
