import type { Platform } from "../src/lib/ipc/bindings.ts";
import { byCodePoint } from "../src/lib/licences/order.ts";
import {
  type Kind,
  type Mode,
  MODES,
  parseTokenSource,
  type PlatformValue,
  type Token,
} from "./token-source.ts";

const TAILWIND_NAME = {
  color: "color-native",
  radius: "radius-native",
  spacing: "spacing-native",
  duration: "transition-duration",
  delay: "delay",
  ease: "ease",
  text: "text-native",
  leading: "leading-native",
  weight: "font-weight-native",
  tracking: "tracking-native",
  shadow: "shadow-native",
  blur: "blur-native",
  scale: undefined,
} satisfies Record<Kind, string | undefined>;

type Scope = "every" | "light" | "dark";

const SCOPES: readonly Scope[] = ["every", "light", "dark"];

const DEFAULT_SELECTOR = ":root,\n[data-theme]";

const UNLESS_SYSTEM_KEEPS_MOTION = ':root:not([data-system-motion="kept"])';

const SYSTEM_REMOVED_MOTION = ':root[data-system-motion="removed"]';

function everyThemedPartUnder(root: string, indent: string): string {
  return [
    root,
    `${root}[data-platform]`,
    `${root} [data-theme]`,
    `${root}[data-platform] [data-theme]`,
  ]
    .map((selector) => `${indent}${selector}`)
    .join(",\n");
}

function nativeName(token: Token): string {
  return `--native-${token.kind}-${token.name}`;
}

function declaration(token: Token, value: string, indent = "  "): string {
  return `${indent}${nativeName(token)}: ${value};`;
}

function block(selector: string, declarations: readonly string[]): string {
  return `${selector} {\n${declarations.join("\n")}\n}\n`;
}

function valueIn(value: PlatformValue, scope: Scope): string | undefined {
  if (!value.themed) {
    return scope === "every" ? value.value : undefined;
  }
  return scope === "every" ? undefined : value[scope];
}

function platformSelector(
  platform: Platform,
  scope: Scope,
  modeAttribute = "",
): string {
  const root = `:root[data-platform="${platform}"]${modeAttribute}`;
  switch (scope) {
    case "every":
      return `${root},\n${root} [data-theme]`;
    case "light":
      return `${root},\n${root} [data-theme="light"]`;
    case "dark":
      return `${root}[data-theme="dark"],\n${root} [data-theme="dark"]`;
  }
}

type Theme = "light" | "dark";

const THEMES: readonly Theme[] = ["light", "dark"];

const MODE_ATTRIBUTE = {
  "contrast-medium": '[data-contrast="medium"]',
  "contrast-high": '[data-contrast="high"]',
  "contrast-more": '[data-contrast="more"]',
  "transparency-reduced": '[data-transparency="reduced"]',
  "reader-bars-solid": '[data-reader-bars="solid"]',
  "colours-wallpaper": '[data-colours="wallpaper"]',
  "tap-targets-larger": '[data-tap-targets="larger"]',
  "text-size-larger": '[data-text-size="larger"]',
  "text-size-largest": '[data-text-size="largest"]',
} satisfies Record<Mode, string>;

function modeBlocks(tokens: readonly Token[], platform: Platform): string[] {
  return MODES.flatMap((mode) =>
    THEMES.flatMap((theme) => {
      const declarations = tokens.flatMap((token) =>
        token.modes
          .filter((value) => value.platform === platform && value.mode === mode)
          .map((value) => declaration(token, value[theme])),
      );
      return declarations.length === 0
        ? []
        : [
            block(
              platformSelector(platform, theme, MODE_ATTRIBUTE[mode]),
              declarations,
            ),
          ];
    }),
  );
}

function platformFile(tokens: readonly Token[], platform: Platform): string {
  const blocks = SCOPES.flatMap((scope) => {
    const declarations = tokens.flatMap((token) => {
      const value = token.platforms.get(platform);
      const scopedValue =
        value === undefined ? undefined : valueIn(value, scope);
      return scopedValue === undefined ? [] : [declaration(token, scopedValue)];
    });
    return declarations.length === 0
      ? []
      : [block(platformSelector(platform, scope), declarations)];
  });
  return [...blocks, ...modeBlocks(tokens, platform)].join("\n");
}

function platformFileName(platform: Platform): string {
  return `tokens-${platform}.css`;
}

function indexFile(
  tokens: readonly Token[],
  platforms: readonly Platform[],
): string {
  const imports = ["tokens-default.css", ...platforms.map(platformFileName)]
    .map((file) => `@import "./${file}";`)
    .join("\n");
  const theme = block(
    "@theme inline",
    tokens.flatMap((token) => {
      const tailwindName = TAILWIND_NAME[token.kind];
      return tailwindName === undefined
        ? []
        : [`  --${tailwindName}-${token.name}: var(${nativeName(token)});`];
    }),
  );
  const stilled = tokens.flatMap((token) =>
    token.reducedMotion === undefined
      ? []
      : [declaration(token, token.reducedMotion, "    ")],
  );
  const reducedMotion =
    stilled.length === 0
      ? []
      : [
          `@media (prefers-reduced-motion: reduce) {\n${everyThemedPartUnder(UNLESS_SYSTEM_KEEPS_MOTION, "  ")} {\n${stilled.join("\n")}\n  }\n}\n`,
        ];
  const removed = tokens.flatMap((token) => {
    const value = token.reducedMotion ?? token.removedMotion;
    return value === undefined ? [] : [declaration(token, value)];
  });
  const removedMotion =
    removed.length === 0
      ? []
      : [block(everyThemedPartUnder(SYSTEM_REMOVED_MOTION, ""), removed)];
  return [`${imports}\n`, theme, ...reducedMotion, ...removedMotion].join("\n");
}

export function renderPlatformTokens(
  source: unknown,
): ReadonlyMap<string, string> {
  const { tokens, platforms } = parseTokenSource(source);
  const files = new Map<string, string>([
    ["index.css", indexFile(tokens, platforms)],
    [
      "tokens-default.css",
      block(
        DEFAULT_SELECTOR,
        tokens.map((token) => declaration(token, token.defaultValue)),
      ),
    ],
    ...platforms.map(
      (platform) =>
        [platformFileName(platform), platformFile(tokens, platform)] as const,
    ),
  ]);
  return new Map([...files].sort(([a], [b]) => byCodePoint(a, b)));
}
