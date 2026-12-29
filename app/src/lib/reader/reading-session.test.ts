import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { showReadingSettingsTab } from "../../../tests/components/reading-settings-tab";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import ReadingSettingsHarness from "./ReadingSettingsHarness.svelte";

const PHONE = { width: 390, height: 844 };

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--system-font-scale");
});

test.each(["android", "ios", "linux"] satisfies Platform[])(
  "offers a keyboard-operated timer duration menu on %s",
  async (platform) => {
    followCorePlatform(platform);
    await page.viewport(PHONE.width, PHONE.height);
    await render(WithAppContext<{ platform: Platform }>, {
      screenshotMode: screenshotModeTurned("off"),
      page: ReadingSettingsHarness,
      pageProps: { platform },
    });

    await showReadingSettingsTab("Session");

    const session = page.getByRole("region", { name: "Session" });
    const duration = session.getByRole("combobox", { name: "Duration" });
    await expect.element(duration).toHaveTextContent("15 minutes");
    const trigger = duration.element();
    expect(trigger).toBeInstanceOf(HTMLButtonElement);
    if (!(trigger instanceof HTMLButtonElement)) {
      throw new Error("Expected a duration menu button.");
    }
    expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    trigger.focus();
    await userEvent.keyboard("{Enter}");

    const menu = page.getByRole("listbox", { name: "Duration" });
    await expect.element(menu).toBeVisible();
    expect(
      menu
        .getByRole("option")
        .elements()
        .map((option) => option.textContent.trim()),
    ).toEqual(["5 minutes", "15 minutes", "30 minutes", "60 minutes"]);
    await userEvent.keyboard("{ArrowDown}{Enter}");

    await expect.element(duration).toHaveTextContent("30 minutes");
    await expect
      .element(session.getByRole("progressbar", { name: "Time remaining" }))
      .toHaveAttribute("aria-valuetext", "30 min 0 sec");
    expect(
      session
        .element()
        .querySelector("[aria-live], [role=status], [role=timer]"),
    ).toBeNull();
  },
);

test.each([1, 1.3, 2])(
  "grows the time left in full with an Android phone's text at %s",
  async (systemScale) => {
    followCorePlatform("android");
    await page.viewport(PHONE.width, PHONE.height);
    document.documentElement.style.setProperty(
      "--system-font-scale",
      String(systemScale),
    );
    await render(WithAppContext<{ platform: Platform }>, {
      screenshotMode: screenshotModeTurned("off"),
      page: ReadingSettingsHarness,
      pageProps: { platform: "android" },
    });
    await showReadingSettingsTab("Session");

    const clock = page.getByText("15:00", { exact: true }).element();

    expect(getComputedStyle(clock).fontSize).toBe("24px");
  },
);
