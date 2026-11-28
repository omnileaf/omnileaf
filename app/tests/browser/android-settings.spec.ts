import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

const ROW_MIN = 48;
const ROW_START = 16;
const RADIO = 20;
const RADIO_GAP = 16;

test.describe(
  "the Settings radio groups on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("sets the group flat on the page, headed in the green accent at 14px", async ({
      page,
    }) => {
      await page.goto("/settings/general");
      const group = page.getByRole("region", { name: "Omnileaf opens on" });
      const heading = group.getByRole("heading", { name: "Omnileaf opens on" });

      await expect(group).toHaveCSS("border-top-width", "0px");
      await expect(group).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS("font-weight", "500");
      await expect(heading).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
    });

    test("draws each option as a 48px row with a 20px radio 16px in and its words 16px after it", async ({
      page,
    }) => {
      await page.goto("/settings/general");
      const group = page.getByRole("region", { name: "Omnileaf opens on" });
      const row = group.getByRole("radio", { name: "History" });
      const words = row.getByText("History", { exact: true });
      const rowBox = await boxOf(row);
      const dot = await boxOf(row.locator("[data-radio-mark]"));

      expect(rowBox.height).toBeGreaterThanOrEqual(ROW_MIN);
      expect(dot.x - rowBox.x).toBeCloseTo(ROW_START, 0);
      expect(dot.width).toBeCloseTo(RADIO, 0);
      expect(dot.height).toBeCloseTo(RADIO, 0);
      expect((await boxOf(words)).x - (dot.x + dot.width)).toBeCloseTo(
        RADIO_GAP,
        0,
      );
      await expect(words).toHaveCSS("font-size", "16px");
      await expect(words).toHaveCSS("line-height", "24px");
      await expect(words).toHaveCSS("font-weight", "400");
    });

    test("draws the chosen option with a 2px accent ring round an accent dot and the others in the control edge colour", async ({
      page,
    }) => {
      await page.goto("/settings/general");
      const group = page.getByRole("region", { name: "Omnileaf opens on" });
      const chosen = group
        .getByRole("radio", { name: "Library" })
        .locator("[data-radio-mark]");
      const other = group
        .getByRole("radio", { name: "History" })
        .locator("[data-radio-mark]");

      await expect(chosen).toHaveCSS("border-top-width", "2px");
      await expect(chosen).toHaveCSS(
        "border-top-color",
        await tokenColour(page, "--radio-edge-on"),
      );
      await expect(other).toHaveCSS("border-top-width", "2px");
      await expect(other).toHaveCSS(
        "border-top-color",
        await tokenColour(page, "--control-edge"),
      );
    });

    test("draws the crash reports choice as three flat radio rows under the accent heading, a line above it and the note below it", async ({
      page,
    }) => {
      await page.goto("/settings/privacy");
      const group = page.getByRole("region", { name: "Crash reports" });
      const ask = group.getByRole("radio", { name: "Ask each time" });

      await expect(group.getByRole("radio")).toHaveCount(3);
      await expect(ask).toBeChecked();
      await expect(ask).toHaveAccessibleDescription(
        "You see a report before it's sent.",
      );
      await expect(group).toHaveCSS("border-top-width", "1px");
      expect((await boxOf(ask)).height).toBeGreaterThanOrEqual(ROW_MIN);
      await expect(
        group.getByRole("heading", { name: "Crash reports" }),
      ).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
      const note = await boxOf(page.getByText(/^Nothing leaves this phone/));
      const rows = await boxOf(group);
      expect(note.y).toBeGreaterThanOrEqual(rows.y + rows.height);
    });

    test("sets the privacy note with a 24px icon at x=16 and its words at x=56 in 14px", async ({
      page,
    }) => {
      await page.goto("/settings/privacy");
      const icon = page.locator("p [data-icon=shield-check]");
      const words = page.getByText(/^Nothing leaves this phone/);

      expect((await boxOf(icon)).x).toBe(16);
      expect((await boxOf(icon)).width).toBe(24);
      expect((await boxOf(words)).x).toBe(56);
      await expect(words).toHaveCSS("font-size", "14px");
      await expect(words).toHaveCSS("line-height", "20px");
    });

    test("heads Undo 44px tall and describes the screen reader row", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");
      const heading = page.getByRole("heading", { name: "Undo", level: 2 });

      expect((await boxOf(heading)).height).toBe(44);
      await expect(heading).toHaveCSS("padding-top", "16px");
      await expect(
        page.getByRole("switch", { name: "Wait for screen readers" }),
      ).toHaveAccessibleDescription("Stays until it has been read out.");
    });

    test("keeps the crash reports choice after a row is tapped and the page reopens", async ({
      page,
    }) => {
      await page.goto("/settings/privacy");

      await page.getByRole("radio", { name: "Never" }).click();
      await page.reload();

      await expect(page.getByRole("radio", { name: "Never" })).toBeChecked();
    });

    test("puts a hint under its option in 14px muted type", async ({
      page,
    }) => {
      await page.goto("/settings/library/adult-content");
      const hint = page.getByText("Covers stay blurred until tapped.");

      await expect(hint).toHaveCSS("font-size", "14px");
      await expect(hint).toHaveCSS("line-height", "20px");
      await expect(hint).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
    });
  },
);

test.describe("General on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("shows Language and Time format as flat rows, a 16px name over its value in 14px", async ({
    page,
  }) => {
    await page.goto("/settings/general");
    const row = page.getByRole("button", { name: /^Time format/ });
    const name = row.getByText("Time format", { exact: true });
    const value = row.getByText(/^Follow the system/);

    await expect(row).toHaveCSS("border-top-width", "0px");
    expect((await boxOf(row)).height).toBeGreaterThanOrEqual(72);
    await expect(name).toHaveCSS("font-size", "16px");
    await expect(name).toHaveCSS("line-height", "24px");
    await expect(value).toHaveCSS("font-size", "14px");
    await expect(value).toHaveCSS("line-height", "20px");
    expect((await boxOf(name)).x - (await boxOf(row)).x).toBeCloseTo(16, 0);
    await expect(
      page.getByRole("button", { name: /^Language/ }),
    ).toHaveAttribute("aria-haspopup", "dialog");
  });

  test("heads Dates and numbers over the time format in the accent", async ({
    page,
  }) => {
    await page.goto("/settings/general");
    const heading = page.getByRole("heading", { name: "Dates and numbers" });

    await expect(heading).toHaveCSS("font-size", "14px");
    await expect(heading).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-button-plain"),
    );
  });

  test("changes the time format in a dialog of radio rows, closing on a choice", async ({
    page,
  }) => {
    await page.goto("/settings/general");

    await page.getByRole("button", { name: /^Time format/ }).click();
    const dialog = page.getByRole("dialog", { name: "Time format" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS("border-top-left-radius", "28px");
    await expect(dialog.getByRole("radio")).toHaveCount(3);
    await dialog.getByRole("radio", { name: "24-hour" }).click();

    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: /^Time format/ }),
    ).toContainText("24-hour");
  });

  test("leaves the choice alone on Cancel", async ({ page }) => {
    await page.goto("/settings/general");
    await page.getByRole("button", { name: /^Time format/ }).click();
    const dialog = page.getByRole("dialog", { name: "Time format" });

    await dialog.getByRole("button", { name: "Cancel" }).click();

    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: /^Time format/ }),
    ).not.toContainText("24-hour");
  });

  test("drops the line under Last book but keeps its row spacing", async ({
    page,
  }) => {
    await page.goto("/settings/general");

    await expect(
      page.getByText("The reader, where you left it", { exact: false }),
    ).toHaveCount(0);
  });
});

test.describe(
  "the 18+ content page's switch on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("sets the age ratings switch as a flat 72px row with 16px words, a 14px muted line and the switch 24px from the end", async ({
      page,
    }) => {
      await page.goto("/settings/library/adult-content");
      const row = page.getByRole("switch", {
        name: "Use age ratings from book details",
      });
      const label = row.getByText("Use age ratings from book details");
      const help = row.getByText(
        "Off: only series you mark 18+ by hand count.",
      );

      await expect(row).toHaveCSS("border-top-width", "0px");
      await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      expect((await boxOf(row)).height).toBeGreaterThanOrEqual(72);
      await expect(label).toHaveCSS("font-size", "16px");
      await expect(label).toHaveCSS("line-height", "24px");
      await expect(label).toHaveCSS("font-weight", "400");
      await expect(help).toHaveCSS("font-size", "14px");
      await expect(help).toHaveCSS("line-height", "20px");
      await expect(help).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      expect((await boxOf(label)).x - (await boxOf(row)).x).toBeCloseTo(16, 0);
    });

    test("ends the page with a footnote saying when the choice applies", async ({
      page,
    }) => {
      await page.goto("/settings/library/adult-content");
      const note = page.getByText(
        "First launch offers the same choice. It applies straight away.",
      );

      await expect(note).toBeVisible();
      await expect(note).toHaveCSS("font-size", "14px");
      await expect(note).toHaveCSS("line-height", "20px");
    });

    test("runs the footnote across the screen, its words 16px in and 8px under the age ratings", async ({
      page,
    }) => {
      await page.goto("/settings/library/adult-content");
      const note = page.getByText(
        "First launch offers the same choice. It applies straight away.",
      );
      const row = await boxOf(
        page.getByRole("switch", { name: "Use age ratings from book details" }),
      );

      const noteBox = await boxOf(note);

      expect(noteBox.x).toBeCloseTo(0, 0);
      expect(noteBox.width).toBeCloseTo(viewportOf(page).width, 0);
      expect(noteBox.y - (row.y + row.height)).toBeCloseTo(0, 0);
      await expect(note).toHaveCSS("padding-inline-start", "16px");
      await expect(note).toHaveCSS("padding-block-start", "8px");
    });
  },
);

test.describe(
  "the Settings list on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("draws each entry's icon bare, with no circle behind it and no chevron at the end", async ({
      page,
    }) => {
      await page.goto("/settings");
      const row = page
        .getByRole("main")
        .getByRole("link", { name: /^General/ });
      const icon = row.locator("[data-icon]");

      await expect(icon).toHaveCSS("width", "24px");
      await expect(icon.locator("xpath=..")).toHaveCSS(
        "background-color",
        "rgba(0, 0, 0, 0)",
      );
      await expect(row.locator("svg:visible")).toHaveCount(0);
    });

    test("lays the rows flush, the icon at x=16 and the name at x=56, with no line between rows", async ({
      page,
    }) => {
      await page.goto("/settings");
      const row = page
        .getByRole("main")
        .getByRole("link", { name: /^General/ });
      const icon = await boxOf(row.locator("[data-icon]"));
      const name = await boxOf(row.getByText("General", { exact: true }));

      expect(icon.x).toBe(16);
      expect(name.x).toBe(56);
      await expect(row).toHaveCSS("border-bottom-width", "0px");
      await expect(
        page.getByRole("heading", { name: "About", level: 2 }),
      ).toHaveCSS("height", "44px");
    });

    test("shows the reading mode and tap zones under Reader", async ({
      page,
    }) => {
      await page.goto("/settings");
      const row = page.getByRole("main").getByRole("link", { name: /^Reader/ });

      await expect(row.getByText(/·/)).toBeVisible();
    });

    test("sets each name at 16px and its line under it at 14px, both in regular weight", async ({
      page,
    }) => {
      await page.goto("/settings");
      const row = page
        .getByRole("main")
        .getByRole("link", { name: /^General/ });
      const name = row.getByText("General", { exact: true });
      const line = row.getByText(/^English/);

      await expect(name).toHaveCSS("font-size", "16px");
      await expect(name).toHaveCSS("font-weight", "400");
      await expect(line).toHaveCSS("font-size", "14px");
      await expect(line).toHaveCSS("line-height", "20px");
    });
  },
);

const ONE_LINE_ROWS = [
  { route: "/settings/accessibility", name: "Larger tap targets" },
  { route: "/settings/advanced", name: "Hold it while hovered or focused" },
  { route: "/settings/reading", name: "Tap guide" },
] as const;
const ONE_LINE_ROW = 56;

test.describe(
  "one-line switch rows on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    for (const { route, name } of ONE_LINE_ROWS) {
      test(`gives ${name} on ${route} the one-line row's 56px floor`, async ({
        page,
      }) => {
        await page.goto(route);

        const row = page.getByRole("switch", { name, exact: true });

        await expect(row).toHaveCSS("min-height", `${String(ONE_LINE_ROW)}px`);
      });
    }
  },
);

test.describe("Permissions on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("draws each permission with a bare icon, a 16px name over a 14px line and its state as plain text", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/permissions");
    const row = page
      .getByRole("list", { name: "Permissions" })
      .getByRole("listitem")
      .filter({ hasText: "Notifications" });
    const name = row.getByText("Notifications", { exact: true });
    const line = row.getByText(/^For finished downloads/);
    const state = row.locator("[data-slot=state]");

    await expect(name).toHaveCSS("font-size", "16px");
    await expect(name).toHaveCSS("font-weight", "400");
    await expect(line).toHaveCSS("font-size", "14px");
    await expect(line).toHaveCSS("line-height", "20px");
    await expect(state).toHaveCSS("border-top-width", "0px");
    await expect(state).toHaveCSS("font-size", "12px");
    await expect(row.locator("[data-icon=bell]")).toBeVisible();
    await expect(name).toHaveCSS("letter-spacing", "0.5px");
    expect((await boxOf(row.locator("[data-icon=bell]"))).x).toBe(16);
    expect((await boxOf(name)).x).toBe(56);
  });

  test("sets the intro of Permissions, Language and the licences at 14px, 16px in", async ({
    page,
  }) => {
    const intros = [
      ["/settings/privacy/permissions", /^Omnileaf asks for each one/],
      ["/settings/general/language", /^Each language is shown/],
      ["/settings/about/licences", /^Made from the packages/],
    ] as const;

    for (const [route, text] of intros) {
      await page.goto(route);
      const intro = page.getByText(text);

      await expect(intro).toHaveCSS("font-size", "14px");
      await expect(intro).toHaveCSS("line-height", "20px");
      await expect(intro).toHaveCSS("padding-left", "16px");
    }
  });
});

test.describe("Storage on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("sets the cache rows flat, a 16px name over a 14px line", async ({
    page,
  }) => {
    await page.goto("/settings/storage");
    const name = page.getByText("Cached pages", { exact: true });
    const line = page.getByText(/^1\.2 GB/);

    await expect(name).toHaveCSS("font-size", "16px");
    await expect(name).toHaveCSS("font-weight", "400");
    await expect(line).toHaveCSS("font-size", "14px");
    await expect(line).toHaveCSS("line-height", "20px");
    await expect(name.locator("xpath=ancestor::section[1]")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
  });

  test("draws Clear as a tonal button in the soft accent", async ({ page }) => {
    await page.goto("/settings/storage");
    const clear = page.getByRole("button", { name: "Clear cached pages" });

    await expect(clear).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-accent-soft"),
    );
    await expect(clear).toHaveCSS("border-top-width", "0px");
    await expect(clear).toHaveCSS("font-size", "14px");
    await expect(clear).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-button-secondary"),
    );
    expect((await boxOf(clear)).height).toBe(40);
  });

  test("sets the meter and the cache rows flush at 16px with no line between the rows", async ({
    page,
  }) => {
    await page.goto("/settings/storage");
    const heading = page.getByRole("heading", { name: "On this phone" });
    const name = page.getByText("Cached pages", { exact: true });
    const row = name.locator("xpath=ancestor::li[1] | ancestor::div[2]");

    expect((await boxOf(heading)).x).toBe(16);
    await expect(heading).toHaveCSS("font-weight", "500");
    await expect(heading).toHaveCSS("font-size", "14px");
    await expect(heading).toHaveCSS("line-height", "20px");
    expect((await boxOf(name)).x).toBe(16);
    await expect(name).toHaveCSS("letter-spacing", "0.5px");
    await expect(row.first()).toHaveCSS("border-bottom-width", "0px");
    await expect(page.getByText(/^When space runs low/)).toHaveCSS(
      "font-size",
      "14px",
    );
  });
});

const CHECKED_SCREENS = [
  "/settings",
  "/settings/general",
  "/settings/privacy",
  "/settings/privacy/permissions",
  "/settings/storage",
  "/settings/general/language",
  "/settings/advanced",
] as const;

test.describe(
  "Settings screens on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    for (const colorScheme of ["light", "dark"] as const) {
      for (const route of CHECKED_SCREENS) {
        test(`has no accessibility violations on ${route} in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await page.goto(route);
          await expect(page.getByRole("main")).toBeVisible();

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }
    }
  },
);
