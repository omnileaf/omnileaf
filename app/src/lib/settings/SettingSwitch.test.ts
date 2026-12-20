import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import SettingSwitch from "./SettingSwitch.svelte";

const LABEL = "Show the label";
const DESCRIPTION = "At the top of the screen.";
const PHONE = { width: 390, height: 844 };

const LONG_LABEL =
  "Keep the pages of every series you open on this phone ready offline";
const THREE_LINE_LABEL =
  "Keep the pages of every series you open on this phone ready to read offline, even when the folder they came from is out of reach";
const SHORT_LABEL = "Keep pages ready offline for later";
const LARGEST_TEXT_SCALE = "2";
const THREE_LINE_PADDING = "12px";
const TWO_LINE_PADDING = "8px";
const TABLET_WIDTH = 700;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
});

test("is a switch named by its label and described by its help", async () => {
  const screen = await render(SettingSwitch, {
    label: LABEL,
    description: DESCRIPTION,
    isOn: true,
    onToggle: () => undefined,
  });

  const toggle = screen.getByRole("switch", { name: LABEL });

  await expect.element(toggle).toBeChecked();
  await expect.element(toggle).toHaveAccessibleDescription(DESCRIPTION);
});

test("asks to be toggled when pressed", async () => {
  let toggles = 0;
  const screen = await render(SettingSwitch, {
    label: LABEL,
    description: DESCRIPTION,
    isOn: false,
    onToggle: () => {
      toggles += 1;
    },
  });

  await screen.getByRole("switch", { name: LABEL }).click();

  expect(toggles).toBe(1);
});

test("stays as its owner says when pressed", async () => {
  const screen = await render(SettingSwitch, {
    label: LABEL,
    description: DESCRIPTION,
    isOn: false,
    onToggle: () => undefined,
  });
  const toggle = screen.getByRole("switch", { name: LABEL });

  await toggle.click();

  await expect.element(toggle).not.toBeChecked();
});

test("toggles from its switch alone on an iPhone, not from its words", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("ios");
  let toggles = 0;
  const screen = await render(SettingSwitch, {
    label: LABEL,
    description: DESCRIPTION,
    isOn: false,
    onToggle: () => {
      toggles += 1;
    },
  });

  await screen.getByText(LABEL).click();
  const afterWords = toggles;
  await screen.getByRole("switch", { name: LABEL }).click();

  expect(afterWords).toBe(0);
  expect(toggles).toBe(1);
  await expect
    .element(screen.getByRole("switch", { name: LABEL }))
    .toHaveAccessibleDescription(DESCRIPTION);
});

async function renderOn(
  platform: Parameters<typeof followCorePlatform>[0],
  width: number,
  { grouped = false, disabled = false, isOn = false } = {},
): Promise<void> {
  await page.viewport(width, PHONE.height);
  followCorePlatform(platform);
  await render(SettingSwitch, {
    label: LABEL,
    description: DESCRIPTION,
    isOn,
    onToggle: () => undefined,
    grouped,
    disabled,
  });
}

function wordsOf(text: string): HTMLElement {
  const words = page.getByText(text, { exact: true }).element().parentElement;
  if (words === null) {
    throw new Error(`${text} has no words wrapper`);
  }
  return words;
}

test("keeps the Android phone row's padding, gap and plain label", async () => {
  await renderOn("android", PHONE.width);

  const row = getComputedStyle(page.getByRole("switch").element());

  expect(row.paddingTop).toBe("8px");
  expect(row.paddingLeft).toBe("16px");
  expect(row.paddingRight).toBe("24px");
  expect(row.columnGap).toBe("16px");
  expect(getComputedStyle(wordsOf(LABEL)).paddingTop).toBe("0px");
  expect(getComputedStyle(page.getByText(LABEL).element()).fontWeight).toBe(
    "400",
  );
});

test("keeps the iPhone row's padding, gap and medium label", async () => {
  await renderOn("ios", PHONE.width);

  const row = getComputedStyle(wordsOf(LABEL).parentElement ?? document.body);

  expect(row.paddingTop).toBe("12px");
  expect(row.paddingLeft).toBe("16px");
  expect(row.columnGap).toBe("12px");
  expect(getComputedStyle(page.getByText(LABEL).element()).fontWeight).toBe(
    "500",
  );
});

test("keeps the desktop row's padding, gap and medium label", async () => {
  await renderOn("windows", 700);

  const row = getComputedStyle(page.getByRole("switch").element());

  expect(row.paddingTop).toBe("12px");
  expect(row.paddingLeft).toBe("16px");
  expect(row.columnGap).toBe("12px");
  expect(getComputedStyle(wordsOf(LABEL)).paddingTop).toBe("0px");
});

test("draws a grouped row on the Mac 42px tall with 6px above and below its words", async () => {
  await renderOn("macos", 1280, { grouped: true });

  const row = getComputedStyle(page.getByRole("switch").element());
  const label = getComputedStyle(page.getByText(LABEL).element());

  expect(row.minHeight).toBe("42px");
  expect(row.paddingTop).toBe("0px");
  expect(getComputedStyle(wordsOf(LABEL)).paddingTop).toBe("6px");
  expect(label.fontWeight).toBe("510");
  expect(label.letterSpacing).toBe("-0.08px");
});

test("disables the switch on an iPhone when the row is disabled", async () => {
  await renderOn("ios", PHONE.width, { disabled: true });

  await expect
    .element(page.getByRole("switch", { name: LABEL }))
    .toBeDisabled();
});

test("dims only the words of a disabled Android phone row, to the board's 0.3", async () => {
  await renderOn("android", PHONE.width, { disabled: true });

  const row = getComputedStyle(page.getByRole("switch").element());

  expect(getComputedStyle(wordsOf(LABEL)).opacity).toBe("0.3");
  expect(row.opacity).toBe("1");
});

test("leaves a disabled Android tablet row's words undimmed, as before", async () => {
  await renderOn("android", 820, { disabled: true });

  expect(getComputedStyle(wordsOf(LABEL)).opacity).toBe("1");
});

test("mutes a disabled row on the Mac without dimming its words", async () => {
  await renderOn("macos", 1280, { disabled: true });
  const muted = document.createElement("span");
  muted.style.color = "var(--color-muted)";
  document.body.append(muted);

  const row = getComputedStyle(page.getByRole("switch").element());

  expect(getComputedStyle(wordsOf(LABEL)).opacity).toBe("1");
  expect(row.color).toBe(getComputedStyle(muted).color);
});

const DISABLED_TRACKS = [
  {
    isOn: false,
    fill: "oklab(0.911795 -0.0136874 0.00846565 / 0.1)",
    border: "oklab(0.578859 -0.0148621 0.00807488 / 0.1)",
  },
  {
    isOn: true,
    fill: "oklab(0.318045 -0.0153013 0.00817601 / 0.1)",
    border: "rgba(0, 0, 0, 0)",
  },
] as const;

test.each(DISABLED_TRACKS)(
  "draws a disabled Android switch, on $isOn, in the disabled colours",
  async ({ isOn, fill, border }) => {
    await renderOn("android", PHONE.width, { disabled: true, isOn });

    const track = getComputedStyle(
      page
        .getByRole("switch")
        .element()
        .querySelector(":scope > span[aria-hidden='true']") ?? document.body,
    );

    expect([track.backgroundColor, track.borderTopColor]).toEqual([
      fill,
      border,
    ]);
  },
);

async function renderAndroidPhoneRow(
  label: string,
  description: string | undefined,
): Promise<Element> {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
  await render(SettingSwitch, {
    label,
    description,
    isOn: false,
    onToggle: () => undefined,
  });
  return page.getByRole("switch").element();
}

async function expectThreeLineLook(row: Element): Promise<void> {
  await expect
    .poll(() => getComputedStyle(row).paddingTop)
    .toBe(THREE_LINE_PADDING);
  expect(getComputedStyle(row).alignItems).toMatch(/^(?:flex|flow)-start$/u);
}

test("takes the three-line look on an Android phone when its title wraps over a one-line description", async () => {
  const row = await renderAndroidPhoneRow(LONG_LABEL, DESCRIPTION);

  await expectThreeLineLook(row);
});

test("takes the three-line look on an Android phone when its title alone wraps to three lines", async () => {
  const row = await renderAndroidPhoneRow(THREE_LINE_LABEL, undefined);

  await expectThreeLineLook(row);
});

test("takes the three-line look at the largest text size when its title wraps over a one-line description", async () => {
  document.documentElement.style.setProperty(
    "--text-scale",
    LARGEST_TEXT_SCALE,
  );

  const row = await renderAndroidPhoneRow(SHORT_LABEL, DESCRIPTION);

  await expectThreeLineLook(row);
});

test("takes the three-line look at the largest text size when its title alone wraps to three lines", async () => {
  document.documentElement.style.setProperty(
    "--text-scale",
    LARGEST_TEXT_SCALE,
  );

  const row = await renderAndroidPhoneRow(LONG_LABEL, undefined);

  await expectThreeLineLook(row);
});

test("keeps a two-line Android phone row centred with 8px above its words", async () => {
  const row = await renderAndroidPhoneRow(LABEL, DESCRIPTION);

  expect(getComputedStyle(row).paddingTop).toBe(TWO_LINE_PADDING);
  expect(getComputedStyle(row).alignItems).toBe("center");
});

for (const [platform, width] of [
  ["ios", PHONE.width],
  ["linux", PHONE.width],
  ["android", TABLET_WIDTH],
] as const) {
  test(`measures no words on ${platform} at ${String(width)}px`, async () => {
    const observe = vi.spyOn(ResizeObserver.prototype, "observe");

    try {
      await renderOn(platform, width);
      const words = wordsOf(LABEL);
      const observed = observe.mock.calls.map(([target]) => target);

      expect(observed.filter((target) => words.contains(target))).toHaveLength(
        0,
      );
    } finally {
      observe.mockRestore();
    }
  });
}
