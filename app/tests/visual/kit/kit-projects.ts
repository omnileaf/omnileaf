import { type PlaywrightTestProject, test as base } from "@playwright/test";

import { KIT_PROJECTS } from "../../../playwright.kit.config.ts";

export type KitPlatform = (typeof KIT_PROJECTS)[number]["name"];

export const KIT_SECTIONS = [
  "Buttons",
  "Controls",
  "Lists",
  "Top bar",
  "Covers",
  "Overlays",
  "Tab bar",
] as const;

export type KitSection = (typeof KIT_SECTIONS)[number];

export const KIT_OVERLAY_NAMES = ["sheet", "menu"] as const;

export type KitOverlayName = (typeof KIT_OVERLAY_NAMES)[number];

export function kitBaselineName(subject: string, theme: string): string {
  return `kit-${subject.toLowerCase().replaceAll(" ", "-")}-${theme}.png`;
}

export interface DisplayMode {
  readonly name: string;
  readonly setting: "contrast" | "transparency";
  readonly value: string;
  readonly token: string;
  readonly leavesAlone?: {
    readonly sections: readonly KitSection[];
    readonly reason: string;
  };
}

const DISPLAY_MODES = {
  ios: [
    {
      name: "more-contrast",
      setting: "contrast",
      value: "more",
      token: "--native-color-button-primary",
    },
    {
      name: "reduced-transparency",
      setting: "transparency",
      value: "reduced",
      token: "--native-color-tab-bar",
      leavesAlone: {
        sections: ["Buttons", "Controls", "Lists", "Covers"],
        reason: "these sections have no translucent surface to make solid",
      },
    },
  ],
  android: [
    {
      name: "medium-contrast",
      setting: "contrast",
      value: "medium",
      token: "--native-color-button-primary",
    },
    {
      name: "high-contrast",
      setting: "contrast",
      value: "high",
      token: "--native-color-button-primary",
    },
  ],
} as const satisfies Record<KitPlatform, readonly DisplayMode[]>;

export interface KitOptions {
  readonly kitPlatform: KitPlatform | undefined;
  readonly displayMode: DisplayMode | undefined;
}

export function displayModeSetting({ setting, value }: DisplayMode): string {
  return `${setting}=${value}`;
}

export function displayModeAttribute({ setting }: DisplayMode): string {
  return `data-${setting}`;
}

const PLAIN_PROJECTS = KIT_PROJECTS.map((project) => ({
  ...project,
  use: { ...project.use, kitPlatform: project.name, displayMode: undefined },
}));

const DISPLAY_MODE_PROJECTS = KIT_PROJECTS.flatMap((project) =>
  DISPLAY_MODES[project.name].map((displayMode: DisplayMode) => ({
    name: `${project.name}-${displayMode.name}`,
    use: { ...project.use, kitPlatform: project.name, displayMode },
  })),
);

export const KIT_SURFACE_PROJECTS = [
  ...PLAIN_PROJECTS,
  ...DISPLAY_MODE_PROJECTS,
] satisfies PlaywrightTestProject<KitOptions>[];

export const test = base.extend<KitOptions>({
  kitPlatform: [undefined, { option: true }],
  displayMode: [undefined, { option: true }],
});
