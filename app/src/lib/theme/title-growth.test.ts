import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

interface Screen {
  readonly width: number;
  readonly height: number;
}

interface TextSize {
  readonly app: number;
  readonly system: number;
}

const PHONE = { width: 390, height: 844 };
const PHONE_SIDEWAYS = { width: 844, height: 390 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1280, height: 800 };

const NORMAL: TextSize = { app: 1, system: 1 };
const SMALL: TextSize = { app: 1, system: 0.85 };
const APP_LARGEST: TextSize = { app: 1.3, system: 1 };
const SYSTEM_130: TextSize = { app: 1, system: 1.3 };
const SYSTEM_200: TextSize = { app: 1, system: 2 };
const LARGEST: TextSize = { app: 1.3, system: 2 };
const TABS_LAST_STEP = 1.5;

interface Title {
  readonly size: string;
  readonly shown: readonly number[];
}

/** Each title an Android phone draws, with its size on screen at 85%, 100%, 130%, 200% and 260% text. */
const TITLES: readonly Title[] = [
  { size: "text-title", shown: [17, 20, 23.6, 32, 39.2] },
  { size: "text-sheet-title", shown: [17, 20, 23.6, 32, 39.2] },
  { size: "text-native-sheet-title", shown: [17, 20, 23.6, 32, 39.2] },
  { size: "text-bar-title", shown: [18.7, 22, 25.6, 34, 41.2] },
  { size: "text-heading", shown: [18.7, 22, 25.6, 34, 41.2] },
  { size: "text-native-bar-title", shown: [18.7, 22, 25.6, 34, 41.2] },
  { size: "text-native-title-bar-title", shown: [18.7, 22, 25.6, 34, 41.2] },
  { size: "text-native-end-book", shown: [18.7, 22, 25.6, 34, 41.2] },
  { size: "text-native-end-card-title", shown: [18.7, 22, 25.6, 34, 41.2] },
  { size: "text-headline", shown: [20.4, 24, 27.6, 36, 43.2] },
  { size: "text-crash-screen-title", shown: [20.4, 24, 27.6, 36, 43.2] },
  { size: "text-series-title", shown: [20.4, 24, 27.6, 36, 43.2] },
  { size: "text-native-page-title", shown: [20.4, 24, 27.6, 36, 43.2] },
  { size: "text-native-large-title", shown: [20.4, 24, 27.6, 36, 43.2] },
  {
    size: "text-native-first-launch-title",
    shown: [23.8, 28, 31.6, 40, 47.2],
  },
  { size: "text-native-end-title", shown: [23.8, 28, 31.6, 40, 47.2] },
  { size: "text-page-title", shown: [25.5, 30, 33.6, 42, 49.2] },
];

/** A page's title starts smaller where the sidebar takes some of its room. */
const TITLES_BESIDE_THE_SIDEBAR: readonly Title[] = TITLES.map((title) =>
  title.size === "text-page-title"
    ? { size: title.size, shown: [23.8, 28, 31.6, 40, 47.2] }
    : title,
);

const BODY_SIZES = [
  { size: "text-body", normal: 16 },
  { size: "text-label", normal: 14 },
  { size: "text-caption", normal: 12 },
  { size: "text-timer", normal: 24 },
  { size: "text-native-row-title", normal: 16 },
  { size: "text-native-row-subtitle", normal: 14 },
] as const;

const OTHER_LOOKS: readonly {
  readonly name: string;
  readonly platform: Platform;
  readonly screen: Screen;
}[] = [
  { name: "an iPhone", platform: "ios", screen: PHONE },
  { name: "an iPad", platform: "ios", screen: TABLET },
  { name: "macOS", platform: "macos", screen: DESKTOP },
  { name: "Windows", platform: "windows", screen: DESKTOP },
  { name: "Linux", platform: "linux", screen: DESKTOP },
];

afterEach(() => {
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

async function styleOf(
  { platform, screen }: { platform: Platform; screen: Screen },
  { app, system }: TextSize,
  className: string,
): Promise<{ shown: number; tracking: number }> {
  await page.viewport(screen.width, screen.height);
  followCorePlatform(platform);
  const root = document.documentElement.style;
  root.setProperty("--text-scale", String(app));
  root.setProperty("--system-font-scale", String(system));
  const text = document.createElement("p");
  text.className = className;
  text.textContent = "Sample Series 04";
  document.body.replaceChildren(text);
  const { fontSize, letterSpacing } = getComputedStyle(text);
  return {
    shown: Number.parseFloat(fontSize) * system,
    tracking: Number.parseFloat(letterSpacing),
  };
}

const ANDROID_PHONE = { platform: "android", screen: PHONE } as const;

describe.each([
  { name: "an Android phone", android: ANDROID_PHONE, titles: TITLES },
  {
    name: "an Android tablet",
    android: { platform: "android", screen: TABLET } as const,
    titles: TITLES,
  },
  {
    name: "an Android tablet on its side",
    android: { platform: "android", screen: DESKTOP } as const,
    titles: TITLES_BESIDE_THE_SIDEBAR,
  },
])("on $name", ({ android, titles }) => {
  test.each(titles)(
    "grows $size less than the words under it once text is large",
    async ({ size, shown }) => {
      const steps = [SMALL, NORMAL, SYSTEM_130, SYSTEM_200, LARGEST];
      for (const [at, step] of steps.entries()) {
        const drawn = await styleOf(android, step, size);

        expect(drawn.shown, JSON.stringify(step)).toBeCloseTo(
          shown[at] ?? Number.NaN,
          1,
        );
      }
    },
  );

  test.each(TITLES)(
    "draws $size alike at 130%, whether the phone or the app asks for it",
    async ({ size }) => {
      const bySystem = await styleOf(android, SYSTEM_130, size);
      const byApp = await styleOf(android, APP_LARGEST, size);

      expect(byApp.shown).toBeCloseTo(bySystem.shown, 1);
    },
  );

  test.each(BODY_SIZES)("grows $size in full", async ({ size, normal }) => {
    for (const step of [NORMAL, SYSTEM_130, SYSTEM_200, LARGEST]) {
      const drawn = await styleOf(android, step, size);

      expect(drawn.shown, JSON.stringify(step)).toBeCloseTo(
        normal * step.app * step.system,
        1,
      );
    }
  });
});

describe("on an Android phone", () => {
  test("grows the title beside the Settings list as its other titles grow, once turned on its side", async () => {
    const sideways = { platform: "android", screen: PHONE_SIDEWAYS } as const;
    const upright = TITLES.find(({ size }) => size === "text-bar-title");
    const steps = [SMALL, NORMAL, SYSTEM_130, SYSTEM_200, LARGEST];
    for (const [at, step] of steps.entries()) {
      const drawn = await styleOf(sideways, step, "text-pane-title");

      expect(drawn.shown, JSON.stringify(step)).toBeCloseTo(
        upright?.shown[at] ?? Number.NaN,
        1,
      );
    }
  });

  test("stops the bottom bar's labels at one and a half times their size", async () => {
    for (const [step, growth] of [
      [NORMAL, 1],
      [SYSTEM_130, 1.3],
      [SYSTEM_200, TABS_LAST_STEP],
      [LARGEST, TABS_LAST_STEP],
    ] as const) {
      const label = await styleOf(
        ANDROID_PHONE,
        step,
        "text-native-tab-bar-label tracking-native-tab-bar-label",
      );

      expect(label.shown, JSON.stringify(step)).toBeCloseTo(12 * growth, 1);
      expect(label.tracking, JSON.stringify(step)).toBeCloseTo(0.5 * growth, 2);
    }
  });
});

describe.each(OTHER_LOOKS)("on $name", (look) => {
  test("grows every title in full", async () => {
    for (const { size } of TITLES) {
      const normal = await styleOf(look, NORMAL, size);
      const large = await styleOf(look, { app: 2, system: 1 }, size);

      expect(large.shown, size).toBeCloseTo(normal.shown * 2, 1);
    }
  });
});

test.each([
  { name: "an Android tablet", platform: "android", screen: TABLET } as const,
  ...OTHER_LOOKS,
])(
  "keeps the bottom bar's labels at the size other tab labels have on $name",
  async (look) => {
    for (const step of [NORMAL, { app: 2, system: 1 }]) {
      expect(
        await styleOf(
          look,
          step,
          "text-native-tab-bar-label tracking-native-tab-bar-label",
        ),
      ).toEqual(
        await styleOf(look, step, "text-native-tab tracking-native-tab"),
      );
    }
  },
);
