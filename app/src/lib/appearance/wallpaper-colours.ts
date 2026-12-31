import {
  type AccentColours,
  type ColourRoles,
  commands,
  type Platform,
  type WallpaperColours,
} from "#lib/ipc/bindings.ts";

import type { ColoursChoice } from "./colours.svelte";
import { BLACK, type Label, labelOn, WHITE } from "./label-on-accent";

export type ColourReaders = Pick<
  typeof commands,
  "wallpaperColours" | "accentColours"
>;

type Theme = keyof WallpaperColours;

const THEMES: readonly Theme[] = ["light", "dark"];

const ROLE_NAMES = {
  primary: "primary",
  onPrimary: "on-primary",
  primaryContainer: "primary-container",
  secondary: "secondary",
  secondaryContainer: "secondary-container",
  onSecondaryContainer: "on-secondary-container",
  tertiaryContainer: "tertiary-container",
  onTertiaryContainer: "on-tertiary-container",
  surface: "surface",
  surfaceContainerLow: "surface-container-low",
  surfaceContainer: "surface-container",
  surfaceContainerHighest: "surface-container-highest",
  onSurface: "on-surface",
  onSurfaceVariant: "on-surface-variant",
  outline: "outline",
  outlineVariant: "outline-variant",
  inverseSurface: "inverse-surface",
  inverseOnSurface: "inverse-on-surface",
  inversePrimary: "inverse-primary",
} satisfies Record<keyof ColourRoles, string>;

const ROLES = Object.keys(ROLE_NAMES).filter(
  (role): role is keyof ColourRoles => role in ROLE_NAMES,
);

type ColourProperties = ReadonlyMap<string, string>;
export type WallpaperSurfaces = Readonly<Record<Theme, number>>;
export interface WallpaperResolution {
  readonly request: number;
  readonly surfaces: WallpaperSurfaces | null;
}
interface SystemColours {
  readonly properties: ColourProperties;
  readonly wallpaperSurfaces?: WallpaperSurfaces;
}

type ReadSystemColours = (
  readers: ColourReaders,
) => Promise<SystemColours | null>;

let latestRequest = 0;

const HEX_DIGITS = 6;
const HEX = 16;

function wallpaperPropertyOf(theme: Theme, role: keyof ColourRoles): string {
  return `--android-wallpaper-${theme}-${ROLE_NAMES[role]}`;
}

const WINUI_LABEL = { light: WHITE, dark: BLACK } satisfies Record<
  Theme,
  Label
>;

interface AccentProperties {
  readonly fill: string;
  readonly text: string;
  readonly label: string;
}

function accentPropertiesOf(theme: Theme): AccentProperties {
  return {
    fill: `--windows-accent-${theme}`,
    text: `--windows-accent-text-${theme}`,
    label: `--windows-on-accent-${theme}`,
  };
}

const SYSTEM_PROPERTIES = THEMES.flatMap((theme) => {
  const { fill, text, label } = accentPropertiesOf(theme);
  return [
    ...ROLES.map((role) => wallpaperPropertyOf(theme, role)),
    fill,
    text,
    label,
  ];
});

function hexOf(rgb: number): string {
  return `#${rgb.toString(HEX).padStart(HEX_DIGITS, "0")}`;
}

function wallpaperProperties(colours: WallpaperColours): ColourProperties {
  return new Map(
    THEMES.flatMap((theme) =>
      ROLES.map((role) => [
        wallpaperPropertyOf(theme, role),
        hexOf(colours[theme][role]),
      ]),
    ),
  );
}

const TEXT_SHADE = {
  light: "lightText",
  dark: "darkText",
} satisfies Record<Theme, keyof AccentColours>;

function accentProperties(accent: AccentColours): ColourProperties {
  return new Map(
    THEMES.flatMap((theme) => {
      const { fill, text, label } = accentPropertiesOf(theme);
      const fillColour = accent[theme];
      return [
        [fill, hexOf(fillColour)],
        [text, hexOf(accent[TEXT_SHADE[theme]])],
        [label, hexOf(labelOn(fillColour, WINUI_LABEL[theme]))],
      ];
    }),
  );
}

export type WallpaperSwatch = Record<
  Theme,
  Record<"primary" | "surfaceContainerLow" | "surface", string>
>;

/** The Android command times out after two seconds, with extra time here for its reply to reach the WebView. */
const WALLPAPER_REPLY_WINDOW_MS = 2_500;

async function loadWallpaper(
  readers: Pick<ColourReaders, "wallpaperColours">,
): Promise<WallpaperColours | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const missing = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
    }, WALLPAPER_REPLY_WINDOW_MS);
  });
  try {
    const result = await Promise.race([readers.wallpaperColours(), missing]);
    return result?.status === "ok" ? result.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function readWallpaperSwatch(
  readers: Pick<ColourReaders, "wallpaperColours"> = commands,
): Promise<WallpaperSwatch | null> {
  const wallpaper = await loadWallpaper(readers);
  if (wallpaper === null) {
    return null;
  }
  const { light, dark } = wallpaper;
  const swatchOf = (roles: ColourRoles): WallpaperSwatch[Theme] => ({
    primary: hexOf(roles.primary),
    surfaceContainerLow: hexOf(roles.surfaceContainerLow),
    surface: hexOf(roles.surface),
  });
  return { light: swatchOf(light), dark: swatchOf(dark) };
}

async function readWallpaper(
  readers: ColourReaders,
): Promise<SystemColours | null> {
  const wallpaper = await loadWallpaper(readers);
  return wallpaper === null
    ? null
    : {
        properties: wallpaperProperties(wallpaper),
        wallpaperSurfaces: {
          light: wallpaper.light.surface,
          dark: wallpaper.dark.surface,
        },
      };
}

async function readAccent(
  readers: ColourReaders,
): Promise<SystemColours | null> {
  const accent = await readers.accentColours().catch(() => null);
  return accent === null ? null : { properties: accentProperties(accent) };
}

const SYSTEM_COLOURS = {
  android: readWallpaper,
  ios: null,
  linux: null,
  macos: null,
  windows: readAccent,
} satisfies Record<Platform, ReadSystemColours | null>;

function showOmnileafColours(root: HTMLElement): void {
  delete root.dataset.colours;
  for (const property of SYSTEM_PROPERTIES) {
    root.style.removeProperty(property);
  }
}

function showSystemColours(root: HTMLElement, colours: ColourProperties): void {
  for (const [property, value] of colours) {
    root.style.setProperty(property, value);
  }
  root.dataset.colours = "wallpaper";
}

export async function followWallpaperColours(
  platform: Platform,
  choice: ColoursChoice,
  readers: ColourReaders = commands,
): Promise<WallpaperResolution | undefined> {
  const root = document.documentElement;
  latestRequest += 1;
  const request = latestRequest;
  const read = SYSTEM_COLOURS[platform];
  if (choice === "omnileaf" || read === null) {
    showOmnileafColours(root);
    return { request, surfaces: null };
  }
  const colours = await read(readers);
  if (request !== latestRequest) {
    return;
  }
  if (colours === null) {
    showOmnileafColours(root);
    return { request, surfaces: null };
  }
  showSystemColours(root, colours.properties);
  return { request, surfaces: colours.wallpaperSurfaces ?? null };
}
