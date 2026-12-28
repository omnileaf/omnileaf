import { expect, test } from "vitest";

import tokens from "../src/lib/theme/tokens.json";
import { renderPlatformTokens } from "./platform-tokens.ts";

const COMMITTED = import.meta.glob<string>("../src/lib/theme/generated/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

const ACCENT = {
  name: "accent",
  kind: "color",
  value: {
    default: "var(--primary)",
    "ios-light": "#2f7d4f",
    "ios-dark": "#5cbf86",
    "android-light": "#2d6a46",
    "android-dark": "#93d5a7",
  },
};

const MOVE = {
  name: "move",
  kind: "duration",
  value: { default: "300ms", ios: "400ms", android: "450ms" },
  reducedMotion: "0ms",
};

const FADE = {
  name: "fade",
  kind: "duration",
  value: { default: "150ms", ios: "150ms", android: "150ms" },
};

const FADE_UNDER_REDUCED_MOTION = {
  name: "fade-reduced",
  kind: "duration",
  value: { default: "150ms", ios: "150ms", android: "150ms" },
  removedMotion: "0ms",
};

function render(...entries: readonly object[]): ReadonlyMap<string, string> {
  return renderPlatformTokens({ tokens: entries });
}

test("writes one file per platform in the source, plus the defaults and an index", () => {
  const files = render(ACCENT, MOVE);

  expect([...files.keys()]).toEqual([
    "index.css",
    "tokens-android.css",
    "tokens-default.css",
    "tokens-ios.css",
  ]);
});

test("keeps today's value as the default wherever a theme is set", () => {
  const files = render(ACCENT, MOVE);

  expect(files.get("tokens-default.css")).toBe(
    `:root,
[data-theme] {
  --native-color-accent: var(--primary);
  --native-duration-move: 300ms;
}
`,
  );
});

test("draws a platform's single values under every theme, and its light and dark values only under their theme", () => {
  const files = render(ACCENT, MOVE);

  expect(files.get("tokens-ios.css")).toBe(
    `:root[data-platform="ios"],
:root[data-platform="ios"] [data-theme] {
  --native-duration-move: 400ms;
}

:root[data-platform="ios"],
:root[data-platform="ios"] [data-theme="light"] {
  --native-color-accent: #2f7d4f;
}

:root[data-platform="ios"][data-theme="dark"],
:root[data-platform="ios"] [data-theme="dark"] {
  --native-color-accent: #5cbf86;
}
`,
  );
});

test("leaves out the light and dark blocks for a platform with no themed values", () => {
  const files = render(MOVE);

  expect(files.get("tokens-android.css")).toBe(
    `:root[data-platform="android"],
:root[data-platform="android"] [data-theme] {
  --native-duration-move: 450ms;
}
`,
  );
});

test("draws each contrast and transparency setting after the platform's own values, transparency last", () => {
  const glass = {
    name: "glass",
    kind: "color",
    value: {
      default: "transparent",
      "ios-light": "rgba(242, 242, 242, 0.55)",
      "ios-dark": "rgba(153, 153, 153, 0.17)",
      "ios-light-transparency-reduced": "#f7f7f7",
      "ios-dark-transparency-reduced": "#1c1c1e",
      "ios-light-contrast-more": "rgba(255, 255, 255, 0.92)",
      "ios-dark-contrast-more": "rgba(0, 0, 0, 0.85)",
    },
  };

  const files = render(glass);

  expect(files.get("tokens-ios.css")).toBe(
    `:root[data-platform="ios"],
:root[data-platform="ios"] [data-theme="light"] {
  --native-color-glass: rgba(242, 242, 242, 0.55);
}

:root[data-platform="ios"][data-theme="dark"],
:root[data-platform="ios"] [data-theme="dark"] {
  --native-color-glass: rgba(153, 153, 153, 0.17);
}

:root[data-platform="ios"][data-contrast="more"],
:root[data-platform="ios"][data-contrast="more"] [data-theme="light"] {
  --native-color-glass: rgba(255, 255, 255, 0.92);
}

:root[data-platform="ios"][data-contrast="more"][data-theme="dark"],
:root[data-platform="ios"][data-contrast="more"] [data-theme="dark"] {
  --native-color-glass: rgba(0, 0, 0, 0.85);
}

:root[data-platform="ios"][data-transparency="reduced"],
:root[data-platform="ios"][data-transparency="reduced"] [data-theme="light"] {
  --native-color-glass: #f7f7f7;
}

:root[data-platform="ios"][data-transparency="reduced"][data-theme="dark"],
:root[data-platform="ios"][data-transparency="reduced"] [data-theme="dark"] {
  --native-color-glass: #1c1c1e;
}
`,
  );
});

test("draws a macOS contrast-more block the same way as iOS's, with no code change needed for the new platform", () => {
  const accent = {
    ...ACCENT,
    value: {
      ...ACCENT.value,
      "macos-light": "#2f6f4f",
      "macos-dark": "#2e7d55",
      "macos-light-contrast-more": "#1f5a3c",
      "macos-dark-contrast-more": "#2e7d55",
    },
  };

  const macos = render(accent).get("tokens-macos.css") ?? "";

  expect(macos).toContain(
    `:root[data-platform="macos"][data-contrast="more"],
:root[data-platform="macos"][data-contrast="more"] [data-theme="light"] {
  --native-color-accent: #1f5a3c;
}
`,
  );
});

test("draws medium contrast before high contrast", () => {
  const accent = {
    ...ACCENT,
    value: {
      ...ACCENT.value,
      "android-light-contrast-high": "#002a18",
      "android-dark-contrast-high": "#c2f0d2",
      "android-light-contrast-medium": "#114c32",
      "android-dark-contrast-medium": "#a4d1b4",
    },
  };

  const android = render(accent).get("tokens-android.css") ?? "";

  expect(android.indexOf('[data-contrast="medium"]')).toBeLessThan(
    android.indexOf('[data-contrast="high"]'),
  );
  expect(android).toContain(
    `:root[data-platform="android"][data-contrast="high"][data-theme="dark"],
:root[data-platform="android"][data-contrast="high"] [data-theme="dark"] {
  --native-color-accent: #c2f0d2;
}
`,
  );
});

test("exposes colours under a native name and motion under the app's own motion roles", () => {
  const files = render(ACCENT, MOVE);

  expect(files.get("index.css")).toContain(
    `@theme inline {
  --color-native-accent: var(--native-color-accent);
  --transition-duration-move: var(--native-duration-move);
}
`,
  );
});

test("exposes type tokens under Tailwind's text, leading, weight and tracking names", () => {
  const typeTokens = ["text", "leading", "weight", "tracking"].map((kind) => ({
    name: "button",
    kind,
    value: { default: "1", ios: "2" },
  }));

  const files = render(...typeTokens);

  expect(files.get("index.css")).toContain(
    `@theme inline {
  --text-native-button: var(--native-text-button);
  --leading-native-button: var(--native-leading-button);
  --font-weight-native-button: var(--native-weight-button);
  --tracking-native-button: var(--native-tracking-button);
}
`,
  );
});

test("exposes delays under the name the app's animations read them by", () => {
  const check = {
    name: "ready-check",
    kind: "delay",
    value: { default: "300ms", android: "300ms" },
  };

  const files = render(check);

  expect(files.get("index.css")).toContain(
    "  --delay-ready-check: var(--native-delay-ready-check);\n",
  );
  expect(files.get("tokens-android.css")).toContain(
    "  --native-delay-ready-check: 300ms;\n",
  );
});

test("exposes shadows under Tailwind's shadow name", () => {
  const knob = {
    name: "knob",
    kind: "shadow",
    value: { default: "none", ios: "0 3px 8px rgba(0, 0, 0, 0.12)" },
  };

  const files = render(knob);

  expect(files.get("index.css")).toContain(
    "  --shadow-native-knob: var(--native-shadow-knob);\n",
  );
});

test("exposes blurs under Tailwind's blur name", () => {
  const glass = {
    name: "glass",
    kind: "blur",
    value: { default: "0px", ios: "30px" },
  };

  const files = render(glass);

  expect(files.get("index.css")).toContain(
    "  --blur-native-glass: var(--native-blur-glass);\n",
  );
  expect(files.get("tokens-ios.css")).toContain(
    "  --native-blur-glass: 30px;\n",
  );
});

test("keeps scales out of Tailwind's theme, which would make them transform utilities", () => {
  const text = {
    name: "text",
    kind: "scale",
    value: { default: "1", android: "1" },
  };

  const files = render(text);

  expect(files.get("index.css")).not.toContain("native-scale-text");
  expect(files.get("tokens-android.css")).toContain(
    "  --native-scale-text: 1;\n",
  );
});

test("writes a text size mode under the document's text size mark", () => {
  const text = {
    name: "text",
    kind: "scale",
    value: {
      default: "1",
      android: "1",
      "android-light-text-size-larger": "1.15",
      "android-dark-text-size-larger": "1.15",
    },
  };

  const files = render(text);

  expect(files.get("tokens-android.css")).toContain(
    `:root[data-platform="android"][data-text-size="larger"],
:root[data-platform="android"][data-text-size="larger"] [data-theme="light"] {
  --native-scale-text: 1.15;
}
`,
  );
});

test("imports the defaults before every platform file", () => {
  const files = render(ACCENT, MOVE);

  expect(files.get("index.css")).toMatch(
    /^@import "\.\/tokens-default\.css";\n@import "\.\/tokens-android\.css";\n@import "\.\/tokens-ios\.css";\n/,
  );
});

test("stops movement under reduced motion on every platform and every themed part, and keeps fades", () => {
  const files = render(FADE, MOVE);

  expect(files.get("index.css")).toContain(
    `@media (prefers-reduced-motion: reduce) {
  :root:not([data-system-motion="kept"]),
  :root:not([data-system-motion="kept"])[data-platform],
  :root:not([data-system-motion="kept"]) [data-theme],
  :root:not([data-system-motion="kept"])[data-platform] [data-theme] {
    --native-duration-move: 0ms;
  }
}
`,
  );
});

test("stops movement the same way once the system reports its animations removed", () => {
  const files = render(FADE, MOVE);

  expect(files.get("index.css")).toContain(
    `:root[data-system-motion="removed"],
:root[data-system-motion="removed"][data-platform],
:root[data-system-motion="removed"] [data-theme],
:root[data-system-motion="removed"][data-platform] [data-theme] {
  --native-duration-move: 0ms;
}
`,
  );
});

test("keeps a fade under the reduced motion media query and stops it with the rest once the system removes animations", () => {
  const index = render(FADE_UNDER_REDUCED_MOTION, MOVE).get("index.css");

  expect(index).toContain(
    `@media (prefers-reduced-motion: reduce) {
  :root:not([data-system-motion="kept"]),
  :root:not([data-system-motion="kept"])[data-platform],
  :root:not([data-system-motion="kept"]) [data-theme],
  :root:not([data-system-motion="kept"])[data-platform] [data-theme] {
    --native-duration-move: 0ms;
  }
}
`,
  );
  expect(index).toContain(
    `:root[data-system-motion="removed"],
:root[data-system-motion="removed"][data-platform],
:root[data-system-motion="removed"] [data-theme],
:root[data-system-motion="removed"][data-platform] [data-theme] {
  --native-duration-fade-reduced: 0ms;
  --native-duration-move: 0ms;
}
`,
  );
});

test("leaves out the media query when only removed animations stop a token", () => {
  const index = render(FADE_UNDER_REDUCED_MOTION).get("index.css") ?? "";

  expect(index).not.toContain("prefers-reduced-motion");
  expect(index).toContain(
    `:root[data-system-motion="removed"][data-platform] [data-theme] {
  --native-duration-fade-reduced: 0ms;
}
`,
  );
});

test("ports real macOS values for a colour, a size and a motion token", () => {
  const macos = renderPlatformTokens(tokens).get("tokens-macos.css") ?? "";

  expect(macos).toContain("--native-color-switch-on: #2f6f4f;");
  expect(macos).toContain(':root[data-platform="macos"][data-theme="dark"]');
  expect(macos).toContain("--native-radius-button: 6px;");
  expect(macos).toContain("--native-duration-fade: 150ms;");
});

test("ports real Windows values for a colour, a size and a motion token", () => {
  const windows = renderPlatformTokens(tokens).get("tokens-windows.css") ?? "";

  expect(windows).toContain("--native-color-switch-on: #2f6f4f;");
  expect(windows).toContain(
    ':root[data-platform="windows"][data-theme="dark"]',
  );
  expect(windows).toContain("--native-color-switch-on: #7fcb9d;");
  expect(windows).toContain("--native-radius-button: 4px;");
  expect(windows).toContain("--native-spacing-switch-length: 40px;");
  expect(windows).toContain("--native-duration-fade: 150ms;");
});

test("draws the Windows accent hover and pressed fills resolved against the accent", () => {
  const windows = renderPlatformTokens(tokens).get("tokens-windows.css") ?? "";

  expect(windows).toContain(
    "--native-color-accent-hover: rgba(47, 111, 79, 0.9);",
  );
  expect(windows).toContain(
    "--native-color-accent-pressed: rgba(47, 111, 79, 0.8);",
  );
  expect(windows).toContain(
    "--native-color-accent-hover: rgba(127, 203, 157, 0.9);",
  );
  expect(windows).toContain(
    "--native-color-accent-pressed: rgba(127, 203, 157, 0.8);",
  );
});

test("draws the Windows menu without transparency when the setting is off", () => {
  const windows = renderPlatformTokens(tokens).get("tokens-windows.css") ?? "";

  expect(windows).toContain(
    `:root[data-platform="windows"][data-transparency="reduced"],
:root[data-platform="windows"][data-transparency="reduced"] [data-theme="light"] {
  --native-color-menu: #f9f9f9;
  --native-color-info-bar-floating: #f9f9f9;
}
`,
  );
});

test("matches the committed files, so a change to the source is regenerated", () => {
  const committed = Object.fromEntries(
    Object.entries(COMMITTED).map(([path, css]) => [
      path.replace("../src/lib/theme/generated/", ""),
      css,
    ]),
  );

  const rendered = Object.fromEntries(renderPlatformTokens(tokens));

  expect(committed).toEqual(rendered);
});

test("draws the wallpaper's colours after the contrast settings, so they win when both are on", () => {
  const accent = {
    ...ACCENT,
    value: {
      ...ACCENT.value,
      "android-light-contrast-high": "#002a18",
      "android-dark-contrast-high": "#c2f0d2",
      "android-light-colours-wallpaper":
        "var(--android-wallpaper-light-primary)",
      "android-dark-colours-wallpaper": "var(--android-wallpaper-dark-primary)",
    },
  };

  const android = render(accent).get("tokens-android.css") ?? "";

  expect(android.indexOf('[data-contrast="high"]')).toBeLessThan(
    android.indexOf('[data-colours="wallpaper"]'),
  );
  expect(android).toContain(
    `:root[data-platform="android"][data-colours="wallpaper"][data-theme="dark"],
:root[data-platform="android"][data-colours="wallpaper"] [data-theme="dark"] {
  --native-color-accent: var(--android-wallpaper-dark-primary);
}
`,
  );
});
