import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import ViewSwitchRow from "#lib/library/ViewSwitchRow.svelte";
import { ANDROID_SHEET_SWITCH_ROW } from "#lib/reader/sheet-switch-row-look.ts";
import ReaderSwitchRow from "#lib/reader/SheetSwitchRow.svelte";
import SeriesSwitchRow from "#lib/series/SheetSwitchRow.svelte";
import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

const LABEL = "Keep the screen on";
const HELP = "While a book is open.";

const row = {
  label: LABEL,
  description: HELP,
  isOn: false,
  onToggle: () => undefined,
};

const ROWS = {
  settings: () => render(SettingSwitch, row),
  library: () => render(ViewSwitchRow, row),
  series: () => render(SeriesSwitchRow, row),
  reader: () =>
    render(ReaderSwitchRow, {
      label: LABEL,
      line: HELP,
      isOn: false,
      look: ANDROID_SHEET_SWITCH_ROW,
      onToggle: () => undefined,
    }),
} as const;

test.for(Object.entries(ROWS))(
  "the %s switch row names its switch once, and in the way TalkBack needs to say it is off",
  async ([, renderRow]) => {
    const screen = await renderRow();
    const toggle = screen.getByRole("switch", { name: LABEL, exact: true });

    await expect.element(toggle).toHaveAttribute("aria-label", LABEL);
    await expect.element(toggle).not.toHaveAttribute("aria-labelledby");
    await expect.element(toggle).toHaveAccessibleDescription(HELP);
    expect(
      toggle.element().querySelectorAll(":scope > :not([aria-hidden='true'])"),
    ).toHaveLength(0);
  },
);
