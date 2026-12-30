import {
  accessibilityViolations,
  boxOf,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { appleUserAgentAt } from "./screen-checks.ts";

const OPTION_HEIGHT = 40;
const TRACK_HEIGHT = 44;
const TAP_OVERHANG = 3;
const CHOICE_GAP_PX = 8;
/** From a heading, or a note, to the choice inside its plate. */
const IOS_CHOICE_GAP_PX = 20;

const DEVICE_HINT = "Follows your device.";
const PHONE_HINT = "Follows your phone.";

async function chooseTheme(
  page: import("@playwright/test").Page,
  label: string,
): Promise<void> {
  await page.goto("/settings");
  await page
    .getByRole("main")
    .getByRole("link", { name: "Appearance" })
    .click();
  await page.getByRole("radio", { name: label }).click();
  await expect(page.getByRole("radio", { name: label })).toBeChecked();
  await settle(page.locator(":root"));
}

test("Dark overrides a light device and survives a reload", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });

  await chooseTheme(page, "Dark");

  const darkGround = await tokenColour(page, "--background", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", darkGround);
  await page.reload();
  await expect(page.locator("body")).toHaveCSS("background-color", darkGround);
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("Light overrides a dark device", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });

  await chooseTheme(page, "Light");

  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    await tokenColour(page, "--background", "light"),
  );
});

test("System follows the device as it changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await chooseTheme(page, "System");

  await page.emulateMedia({ colorScheme: "dark" });

  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    await tokenColour(page, "--background", "dark"),
  );
});

const RAISED_SHADOW = /rgba\(0, 0, 0, 0\.05\) 0px 1px 2px 0px$/;

for (const colorScheme of ["light", "dark"] as const) {
  test(`raises the chosen option with a shadow in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });

    await chooseTheme(page, "System");

    await expect(page.getByRole("radio", { name: "System" })).toHaveCSS(
      "box-shadow",
      RAISED_SHADOW,
    );
  });
}

test("draws the light or dark options 40px tall in a 44px track", async ({
  page,
}) => {
  await chooseTheme(page, "System");

  const option = await boxOf(page.getByRole("radio", { name: "Light" }));
  const track = await boxOf(page.getByRole("radiogroup"));

  expect(option.height).toBe(OPTION_HEIGHT);
  expect(track.height).toBe(TRACK_HEIGHT);
});

test("chooses an option from just outside its visible edge", async ({
  page,
}) => {
  await chooseTheme(page, "System");
  const option = await boxOf(page.getByRole("radio", { name: "Dark" }));

  await page.mouse.click(option.x + option.width / 2, option.y - TAP_OVERHANG);

  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
});

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      ...onPlatform(platform),
      userAgent: async ({ userAgent, viewport }, use) => {
        await use(platform === "ios" ? appleUserAgentAt(viewport) : userAgent);
      },
    });

    test("explains what System follows while System is chosen", async ({
      page,
    }) => {
      await page.goto("/settings/appearance");
      const isPhone =
        platform !== "linux" && viewportOf(page).width < MEDIUM_MIN_WIDTH;

      const group = page.getByRole("radiogroup", { name: "Light or dark" });

      await expect(group).toHaveAccessibleDescription(
        isPhone ? PHONE_HINT : DEVICE_HINT,
      );
    });

    test("drops the explanation once Light or Dark is chosen", async ({
      page,
    }) => {
      await page.goto("/settings/appearance");
      const group = page.getByRole("radiogroup", { name: "Light or dark" });

      await group.getByRole("radio", { name: "Dark" }).click();

      await expect(group).toHaveAccessibleDescription("");
      await expect(page.getByText(/^Follows your/)).toBeHidden();
    });

    test("keeps the choice and what follows it in place as System, Light and Dark are picked", async ({
      page,
    }) => {
      await page.goto("/settings/appearance");
      const group = page.getByRole("radiogroup", { name: "Light or dark" });
      const colours = page.getByRole("heading", { name: "Colours" });

      const places: number[][] = [];
      for (const label of ["System", "Light", "Dark"]) {
        await group.getByRole("radio", { name: label }).click();
        await expect(group.getByRole("radio", { name: label })).toBeChecked();
        await settle(page.locator(":root"));
        places.push([
          (await boxOf(group)).y,
          await group.evaluate(
            (choice) =>
              choice.closest("section")?.getBoundingClientRect().bottom ?? 0,
          ),
          (await colours.count()) > 0 ? (await boxOf(colours)).y : 0,
        ]);
      }

      expect(places[1]).toEqual(places[0]);
      expect(places[2]).toEqual(places[0]);
    });

    test("spaces the heading, the hint and the choice as its look draws them", async ({
      page,
    }) => {
      await page.goto("/settings/appearance");
      const group = page.getByRole("radiogroup", { name: "Light or dark" });
      const heading = page.getByRole("heading", { name: "Light or dark" });
      const hint = page.getByText(/^Follows your/);
      const boxes = [
        await boxOf(heading),
        await boxOf(hint),
        await boxOf(group),
      ].sort((above, below) => above.y - below.y);
      const sectionEnd = await group.evaluate(
        (choice) =>
          choice.closest("section")?.getBoundingClientRect().bottom ?? 0,
      );
      const gaps = boxes.slice(1).map((box, index) => {
        const above = boxes[index];
        return above === undefined ? 0 : box.y - (above.y + above.height);
      });
      const choice = await boxOf(group);

      if (platform === "android") {
        expect([...gaps, sectionEnd - (choice.y + choice.height)]).toEqual([
          0, 16, 8,
        ]);
      } else {
        const gap = platform === "ios" ? IOS_CHOICE_GAP_PX : CHOICE_GAP_PX;
        expect(gaps).toEqual([gap, gap]);
      }
    });
  });
}

for (const label of ["Light", "Dark"]) {
  test(`Settings > Appearance has no accessibility violations in ${label}`, async ({
    page,
  }) => {
    await chooseTheme(page, label);

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });
}
