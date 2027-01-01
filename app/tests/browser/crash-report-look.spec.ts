import type { Locator, Page } from "@playwright/test";

import type { CrashReportOffer, Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  targetOf,
  test,
  testOnlyInItsWebview,
  tokenColour,
  transitionsOf,
  viewportOf,
  watchTransitions,
} from "./fixtures.ts";

const SAVED_PANIC: CrashReportOffer = {
  details: "Omnileaf 1.2.3 on Linux\nPanic: index out of bounds\n",
  origin: "panic",
};

const DIALOG_LOOK = {
  badge: 36,
  button: 36,
  corner: "26px",
  inset: "20px",
  title: "17px",
  body: "14px",
  width: 420,
  pointerTarget: 24,
};

const PHONE_LOOK = {
  badge: 40,
  title: "24px",
  button: 52,
  iosCorner: 14,
};

function cornerFits(platform: "android" | "ios", radius: number): boolean {
  return platform === "ios"
    ? radius === PHONE_LOOK.iosCorner
    : radius >= PHONE_LOOK.button / 2;
}

function isPhoneScreen(page: Page, platform: Platform): boolean {
  return platform !== "linux" && viewportOf(page).width < MEDIUM_MIN_WIDTH;
}

function hasBadge(page: Page, platform: Platform): boolean {
  return platform !== "android" || isPhoneScreen(page, platform);
}

function badgeSizeOn(page: Page, platform: Platform): number {
  return isPhoneScreen(page, platform) ? PHONE_LOOK.badge : DIALOG_LOOK.badge;
}

function prompt(page: Page): Locator {
  return page.getByRole("alertdialog");
}

function badgeOf(page: Page): Locator {
  return prompt(page).locator("[data-prompt-badge]");
}

function titleOf(page: Page): Locator {
  return prompt(page).getByRole("heading");
}

function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`on ${platform}, the crash report header`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      backend: {
        ...onPlatform(platform).backend,
        offerSavedCrashReport: () => SAVED_PANIC,
      },
    });

    if (platform === "android") {
      test("has no badge in a tablet's dialog", async ({ page }) => {
        test.skip(isPhoneScreen(page, platform), "tablets only");
        await page.goto("/");

        await expect(titleOf(page)).toBeVisible();
        await expect(badgeOf(page)).toBeHidden();
      });
    }

    test("sets the badge beside the title, on its first line", async ({
      page,
    }) => {
      test.skip(!hasBadge(page, platform), "an Android tablet has no badge");
      await page.goto("/");

      const badge = await boxOf(badgeOf(page));
      const title = await boxOf(titleOf(page));
      const lineHeight = Number.parseFloat(
        await styleOf(titleOf(page), "line-height"),
      );

      expect(badge.x + badge.width).toBeLessThanOrEqual(title.x);
      expect(badge.y).toBeLessThan(title.y + lineHeight);
      expect(badge.y + badge.height).toBeGreaterThan(title.y);
    });

    test("draws the badge as a round, accent-toned circle", async ({
      page,
    }) => {
      test.skip(!hasBadge(page, platform), "an Android tablet has no badge");
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto("/");
      const size = badgeSizeOn(page, platform);

      const badge = await boxOf(badgeOf(page));

      expect(badge.width).toBe(size);
      expect(badge.height).toBe(size);
      expect(
        Number.parseFloat(await styleOf(badgeOf(page), "border-radius")),
      ).toBeGreaterThanOrEqual(size / 2);
      expect(await styleOf(badgeOf(page), "background-color")).toBe(
        await tokenColour(page, "--color-accent-soft"),
      );
      await expect(badgeOf(page)).toHaveAttribute("aria-hidden", "true");
    });
  });
}

test.describe("on desktop, the crash report dialog", () => {
  test.use({
    backend: {
      ...onPlatform("linux").backend,
      offerSavedCrashReport: () => SAVED_PANIC,
    },
  });

  test("fades in, which reduced motion turns into appearing at once", async ({
    page,
  }) => {
    const transitions = await watchTransitions(page);

    await page.goto("/");

    await expect.poll(transitions).toContain("alertdialog opacity");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await expect(prompt(page)).toBeVisible();
    expect(await transitionsOf(prompt(page))).toEqual([]);
  });

  test("frames itself as the confirm dialog does", async ({ page }) => {
    await page.goto("/");

    expect(await styleOf(prompt(page), "border-start-start-radius")).toBe(
      DIALOG_LOOK.corner,
    );
    expect(await styleOf(prompt(page), "padding-block-start")).toBe(
      DIALOG_LOOK.inset,
    );
    expect(await styleOf(prompt(page), "padding-inline-start")).toBe(
      DIALOG_LOOK.inset,
    );
  });

  test("is a 420px card where the window has room", async ({ page }) => {
    test.skip(
      viewportOf(page).width <= DIALOG_LOOK.width,
      "windows wider than the card",
    );
    await page.goto("/");

    const card = await boxOf(prompt(page));

    expect(card.width).toBe(DIALOG_LOOK.width);
  });

  test("sets the details on the well colour", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    expect(
      await styleOf(
        prompt(page).getByText("Panic: index out of bounds"),
        "background-color",
      ),
    ).toBe(await tokenColour(page, "--color-well"));
  });

  test("sets the title and body at the dialog sizes", async ({ page }) => {
    await page.goto("/");

    expect(await styleOf(titleOf(page), "font-size")).toBe(DIALOG_LOOK.title);
    expect(await styleOf(titleOf(page), "font-weight")).toBe("700");
    expect(
      await styleOf(prompt(page).getByText(/^Nothing was lost/), "font-size"),
    ).toBe(DIALOG_LOOK.body);
  });

  test("sizes its buttons 36px tall, the report last on the end side", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(prompt(page)).toBeVisible();

    const buttons = await prompt(page).getByRole("button").all();
    const boxes = await Promise.all(buttons.map((button) => boxOf(button)));
    const send = await boxOf(
      prompt(page).getByRole("button", { name: "Send report" }),
    );

    for (const box of boxes) {
      expect(box.height).toBe(DIALOG_LOOK.button);
    }
    expect(send.x + send.width).toBe(
      Math.max(...boxes.map((box) => box.x + box.width)),
    );
  });

  test("ends its padding below the buttons while nothing failed", async ({
    page,
  }) => {
    await page.goto("/");

    const card = await boxOf(prompt(page));
    const send = await boxOf(
      prompt(page).getByRole("button", { name: "Send report" }),
    );
    const edge =
      Number.parseFloat(await styleOf(prompt(page), "padding-block-end")) +
      Number.parseFloat(await styleOf(prompt(page), "border-bottom-width"));

    expect(card.y + card.height - (send.y + send.height)).toBe(edge);
  });

  test("offers Copy details as a text button at the start", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await expect(prompt(page)).toBeVisible();

    const copy = prompt(page).getByRole("button", { name: "Copy details" });
    const starts = await Promise.all(
      (await prompt(page).getByRole("button").all()).map(
        async (button) => (await boxOf(button)).x,
      ),
    );

    expect((await boxOf(copy)).x).toBe(Math.min(...starts));
    expect(await styleOf(copy, "border-top-width")).toBe("0px");
    expect(await styleOf(copy, "color")).toBe(
      await tokenColour(page, "--color-accent"),
    );
  });

  test("gives Always send's checkbox a 24px pointer target", async ({
    page,
  }) => {
    await page.goto("/");

    const target = await targetOf(prompt(page).getByRole("checkbox"));

    expect(target.width).toBeGreaterThanOrEqual(DIALOG_LOOK.pointerTarget);
    expect(target.height).toBeGreaterThanOrEqual(DIALOG_LOOK.pointerTarget);
  });
});

for (const platform of ["android", "ios"] as const) {
  test.describe(`on an ${platform} phone, the crash report screen`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      backend: {
        ...onPlatform(platform).backend,
        offerSavedCrashReport: () => SAVED_PANIC,
      },
    });

    test.beforeEach(async ({ page }) => {
      test.skip(!isPhoneScreen(page, platform), "phones only");
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto("/");
      await expect(prompt(page)).toBeVisible();
    });

    test("sets a bold 24px title and muted body", async ({ page }) => {
      const body = prompt(page).getByText(/Nothing was lost/);

      expect(await styleOf(titleOf(page), "font-size")).toBe(PHONE_LOOK.title);
      expect(await styleOf(titleOf(page), "font-weight")).toBe("700");
      expect(await styleOf(body, "color")).toBe(
        await tokenColour(page, "--color-muted"),
      );
    });

    test("sets the details on the well colour", async ({ page }) => {
      expect(
        await styleOf(
          prompt(page).getByText("Panic: index out of bounds"),
          "background-color",
        ),
      ).toBe(await tokenColour(page, "--color-well"));
    });

    test("stacks full-width 52px buttons, the report on top", async ({
      page,
    }) => {
      const report = prompt(page).getByRole("button", {
        name: "Report the problem",
      });
      const copy = prompt(page).getByRole("button", { name: "Copy details" });
      const details = await boxOf(
        prompt(page).getByText("Panic: index out of bounds"),
      );

      for (const button of [report, copy]) {
        const box = await boxOf(button);
        expect(box.height).toBe(PHONE_LOOK.button);
        expect(box.x).toBe(details.x);
        expect(box.width).toBe(details.width);
        expect(
          cornerFits(
            platform,
            Number.parseFloat(await styleOf(button, "border-top-left-radius")),
          ),
        ).toBe(true);
      }
      expect((await boxOf(report)).y).toBeLessThan((await boxOf(copy)).y);
    });
  });
}
