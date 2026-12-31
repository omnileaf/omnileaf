import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { hasNativeLook, isPhone } from "#lib/page/platform.ts";
import { NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";

import { RIPPLE, RIPPLE_IN_SHAPE } from "../ripple/press-ripple.ts";
import { androidButtonStates, isStandardIconButton } from "./android-button.ts";
import { macosButtonClasses } from "./macos-button.ts";
import { windowsButtonClasses } from "./windows-button.ts";

const FOCUS_RING = "focus-visible:focus-ring";

const LINUX_PILL = "linux:rounded-shadcn-button linux:font-medium";

const CONFIRM =
  "rounded-full px-lg text-body font-semibold transition-control min-block-touch-button ios:max-medium:rounded-ios-button medium:rounded-shadcn-button medium:text-label medium:font-medium medium:min-block-shadcn-button linux:medium:px-md macos:shadow-raised";

const DIALOG_BUTTON =
  "rounded-shadcn-button px-lg font-medium transition-control min-block-shadcn-button ios:max-medium:rounded-ios-button ios:max-medium:font-semibold medium:text-label linux:px-md macos:shadow-raised";

const SHADCN_BUTTON =
  "rounded-shadcn-button px-lg py-sm text-label font-medium transition-control min-block-shadcn-button macos:py-none windows:py-none linux:px-md linux:py-none macos:shadow-raised";

const OUTLINED =
  "border border-button-outline-edge bg-button-outline windows:border-be-windows-stroke-strong";

const NATIVE_HEADER_CONTROL = `flex items-center justify-center gap-sm transition-control not-disabled:active:opacity-50 ${NATIVE_TOP_BAR.barButton} ${FOCUS_RING}`;

export const ANDROID_HELD_HEADER_CONTROL =
  "not-disabled:data-pointer-down:rounded-android-sm not-disabled:data-pointer-down:tint-native-icon-button-plain-pressed";

const ANDROID_HEADER_CONTROL = `${RIPPLE} flex items-center justify-center gap-sm transition-shape not-disabled:hover:tint-native-icon-button-plain-hover not-disabled:active:rounded-android-sm not-disabled:active:tint-native-icon-button-plain-pressed ${ANDROID_HELD_HEADER_CONTROL} not-disabled:focus-visible:tint-native-icon-button-plain-pressed ${NATIVE_TOP_BAR.barButton} ${FOCUS_RING}`;

export const BUTTON_LOOKS = {
  text: `font-medium text-foreground android:text-accent ios:font-semibold ${FOCUS_RING}`,
  quiet: `font-semibold text-accent transition-control ${LINUX_PILL} not-disabled:hover:bg-hover not-disabled:active:bg-pressed ${FOCUS_RING}`,
  primary: `bg-accent text-on-accent transition-control ${LINUX_PILL} not-disabled:hover:bg-accent-hover not-disabled:active:bg-accent-pressed ${FOCUS_RING}`,
  filled: `bg-accent text-on-accent ${LINUX_PILL} ${FOCUS_RING}`,
  outline: `rounded-control border border-border bg-card font-semibold ${LINUX_PILL} linux:border-button-outline-edge ${FOCUS_RING}`,
  tinted: `transition-control ${LINUX_PILL} not-disabled:hover:tint-hover not-disabled:active:tint-pressed ${FOCUS_RING}`,
  icon: `flex items-center justify-center rounded-full ${FOCUS_RING}`,
  "header-control": `flex items-center justify-center gap-sm rounded-full transition-control large:rounded-shadcn-button large:border large:border-button-outline-edge large:bg-button-outline large:text-small large:font-medium large:block-shadcn-control windows:large:border-be-windows-stroke-strong macos:large:shadow-raised ${FOCUS_RING}`,
  "bar-button": NATIVE_HEADER_CONTROL,
  chip: `rounded-full border border-border bg-card font-semibold hover:bg-hover ${FOCUS_RING}`,
  command: `relative isolate flex shrink-0 flex-col items-center justify-center gap-2xs rounded-native-button px-xs text-native-on-top-bar transition-control min-block-native-command-button-block min-inline-native-command-button before:absolute before:z-behind before:rounded-native-button before:transition-control before:inset-x-native-command-hover-inline before:inset-y-native-command-hover-block not-disabled:not-aria-expanded:hover:before:bg-native-button-plain-hover not-disabled:not-aria-expanded:active:before:bg-native-button-plain-pressed disabled:text-native-on-button-disabled aria-expanded:text-native-on-button-primary aria-expanded:before:bg-native-button-primary focus-visible:ring-1 focus-visible:ring-native-focus-ring-inner ${FOCUS_RING}`,
  "bar-icon": `flex items-center justify-center gap-xs rounded-control text-foreground transition-control linux:rounded-shadcn-button not-disabled:hover:bg-hover not-disabled:active:bg-pressed ${FOCUS_RING}`,
  row: "flex items-center text-start transition-control hover:bg-hover active:bg-pressed",
  inverse: `rounded-full bg-accent font-medium text-on-accent transition-control hover:opacity-85 active:opacity-70 ${FOCUS_RING}`,
  dismiss: `${RIPPLE_IN_SHAPE} isolate flex items-center justify-center rounded-full opacity-70 transition-control before:absolute before:z-behind before:rounded-full before:transition-control hover:opacity-100 hover:before:bg-hover active:opacity-100 active:before:bg-pressed android:max-medium:active:before:transition-none ${FOCUS_RING}`,
  "row-action": `${RIPPLE_IN_SHAPE} isolate flex items-center justify-center rounded-full text-foreground transition-control before:absolute before:z-behind before:rounded-full before:transition-control not-disabled:hover:before:bg-hover not-disabled:active:before:bg-pressed disabled:opacity-60 android:max-medium:active:before:transition-none ${FOCUS_RING}`,
  "about-copy": `flex shrink-0 items-center justify-center rounded-full text-muted transition-control block-touch-target inline-touch-target hover:bg-hover hover:text-foreground active:bg-pressed macos:rounded-control windows:rounded-control desktop:block-pointer-button desktop:inline-pointer-button linux:rounded-shadcn-button ${FOCUS_RING}`,
  "confirm-cancel": `${CONFIRM} bg-chip hover:tint-hover active:tint-pressed medium:border medium:border-button-outline-edge medium:bg-button-outline windows:medium:border-be-windows-stroke-strong ${FOCUS_RING}`,
  "confirm-danger": `${CONFIRM} bg-danger-fill text-on-danger hover:bg-danger-hover active:bg-danger-pressed ${FOCUS_RING}`,
  "crash-phone-primary": `rounded-full bg-accent text-callout font-bold text-on-accent min-block-crash-screen-button ios:rounded-crash-screen-button ${FOCUS_RING}`,
  "crash-phone-secondary": `rounded-full border border-quiet-edge text-callout font-bold min-block-crash-screen-button ios:rounded-crash-screen-button ${FOCUS_RING}`,
  "dialog-secondary": `${DIALOG_BUTTON} ${OUTLINED} not-disabled:hover:tint-hover not-disabled:active:tint-pressed ${FOCUS_RING}`,
  "dialog-primary": `${DIALOG_BUTTON} bg-accent text-on-accent not-disabled:hover:bg-accent-hover not-disabled:active:bg-accent-pressed ${FOCUS_RING}`,
  "card-outline": `${SHADCN_BUTTON} ${OUTLINED} not-disabled:hover:tint-hover not-disabled:active:tint-pressed ${FOCUS_RING}`,
  "crash-dialog-copy": `rounded-shadcn-button px-md text-label font-semibold text-accent min-block-shadcn-button touch:min-block-touch-target ${FOCUS_RING}`,
} satisfies Record<string, string>;

export type ButtonLook = keyof typeof BUTTON_LOOKS;

export type ButtonVariant =
  "primary" | "secondary" | "outline" | "plain" | "destructive" | "link";

export type ButtonSize = "small" | "regular" | "large";

const NATIVE_VARIANT_OF: Partial<Record<ButtonLook, ButtonVariant>> = {
  "dialog-primary": "primary",
  "dialog-secondary": "secondary",
};

const WINDOWS_VARIANT_OF: Partial<Record<ButtonLook, ButtonVariant>> = {
  "dialog-primary": "primary",
  "dialog-secondary": "secondary",
  "confirm-danger": "primary",
  "confirm-cancel": "secondary",
};

const NATIVE_BUTTON = `native-target inline-flex items-center justify-center gap-sm rounded-native-button font-native-button ${FOCUS_RING}`;

const NATIVE_SIZES = {
  small:
    "px-native-button-small-inline text-native-button leading-native-button tracking-native-button min-block-native-button-small",
  regular:
    "px-native-button-inline text-native-button leading-native-button tracking-native-button min-block-native-button",
  large:
    "px-native-button-large-inline text-native-button-large leading-native-button-large tracking-native-button-large min-block-native-button-large",
} satisfies Record<ButtonSize, string>;

const NATIVE_ICON_ONLY = {
  small: "px-none block-native-button-small inline-native-button-small",
  regular: "px-none block-native-button inline-native-button",
  large: "px-none block-native-button-large inline-native-button-large",
} satisfies Record<ButtonSize, string>;

const PLAIN =
  "bg-transparent text-native-on-button-plain not-disabled:not-aria-disabled:hover:tint-native-button-plain-hover not-disabled:not-aria-disabled:active:tint-native-button-plain-pressed";

const NATIVE_VARIANTS = {
  primary:
    "bg-native-button-primary text-native-on-button-primary not-disabled:not-aria-disabled:hover:tint-native-button-primary-hover not-disabled:not-aria-disabled:active:tint-native-button-primary-pressed",
  secondary:
    "bg-native-button-secondary text-native-on-button-secondary not-disabled:not-aria-disabled:hover:tint-native-button-secondary-hover not-disabled:not-aria-disabled:active:tint-native-button-secondary-pressed",
  outline:
    "border border-native-button-outline-edge bg-native-button-outline text-native-on-button-outline not-disabled:not-aria-disabled:hover:tint-native-button-outline-hover not-disabled:not-aria-disabled:active:tint-native-button-outline-pressed",
  plain: PLAIN,
  link: PLAIN,
  destructive:
    "bg-native-button-destructive text-native-on-button-destructive not-disabled:not-aria-disabled:hover:tint-native-button-destructive-hover not-disabled:not-aria-disabled:active:tint-native-button-destructive-pressed",
} satisfies Record<ButtonVariant, string>;

const ANDROID_VARIANTS = {
  ...NATIVE_VARIANTS,
  outline:
    "inset-ring inset-ring-native-button-outline-edge bg-native-button-outline text-native-on-button-outline not-disabled:not-aria-disabled:hover:tint-native-button-outline-hover not-disabled:not-aria-disabled:active:tint-native-button-outline-pressed",
} satisfies Record<ButtonVariant, string>;

const NATIVE_STANDARD_ICON =
  "bg-transparent text-native-on-icon-button-plain not-disabled:not-aria-disabled:hover:tint-native-icon-button-plain-hover not-disabled:not-aria-disabled:active:tint-native-icon-button-plain-pressed";

const DESKTOP_VARIANTS = {
  primary: BUTTON_LOOKS["dialog-primary"],
  secondary: BUTTON_LOOKS["dialog-secondary"],
  outline: BUTTON_LOOKS["dialog-secondary"],
  plain: `${DIALOG_BUTTON} text-accent not-disabled:hover:bg-hover not-disabled:active:bg-pressed ${FOCUS_RING}`,
  link: BUTTON_LOOKS.quiet,
  destructive: `${DIALOG_BUTTON} bg-danger-fill text-on-danger not-disabled:hover:bg-danger-hover not-disabled:active:bg-danger-pressed ${FOCUS_RING}`,
} satisfies Record<ButtonVariant, string>;

const DESKTOP_ICON_ONLY =
  "inline-flex items-center justify-center px-none block-shadcn-button inline-shadcn-button";

export function variantClasses(
  variant: ButtonVariant,
  size: ButtonSize,
  isIconOnly: boolean,
  platform: Platform,
): string {
  if (platform === "macos") {
    return `${macosButtonClasses(variant, size, isIconOnly)} ${FOCUS_RING}`;
  }
  if (platform === "windows") {
    return `${windowsButtonClasses(variant, size, isIconOnly)} ${FOCUS_RING}`;
  }
  if (!hasNativeLook(platform)) {
    return isIconOnly
      ? `${DESKTOP_VARIANTS[variant]} ${DESKTOP_ICON_ONLY}`
      : DESKTOP_VARIANTS[variant];
  }
  const shape = isIconOnly ? NATIVE_ICON_ONLY[size] : "";
  const variants = platform === "android" ? ANDROID_VARIANTS : NATIVE_VARIANTS;
  const colours = isStandardIconButton(variant, isIconOnly)
    ? NATIVE_STANDARD_ICON
    : variants[variant];
  const states =
    platform === "android"
      ? androidButtonStates(variant, size, isIconOnly)
      : "transition-control";
  return `${NATIVE_BUTTON} ${NATIVE_SIZES[size]} ${shape} ${colours} ${states}`;
}

export function buttonClasses(
  look: ButtonLook,
  platform: Platform,
  phone: {
    variant?: ButtonVariant | undefined;
    size?: ButtonSize;
    isIconOnly?: boolean;
    width?: WidthClass;
  } = {},
): string {
  if (look === "bar-button") {
    return platform === "ios"
      ? NATIVE_HEADER_CONTROL
      : BUTTON_LOOKS["header-control"];
  }
  const windowsVariant = WINDOWS_VARIANT_OF[look];
  if (platform === "windows" && windowsVariant !== undefined) {
    return variantClasses(windowsVariant, "regular", false, platform);
  }
  if (!hasNativeLook(platform)) {
    return BUTTON_LOOKS[look];
  }
  if (look === "header-control") {
    if (phone.width === undefined || !isPhone(platform, phone.width)) {
      return BUTTON_LOOKS[look];
    }
    return platform === "android"
      ? ANDROID_HEADER_CONTROL
      : NATIVE_HEADER_CONTROL;
  }
  const variant = phone.variant ?? NATIVE_VARIANT_OF[look];
  if (variant === undefined) {
    return BUTTON_LOOKS[look];
  }
  return variantClasses(
    variant,
    phone.size ?? "regular",
    phone.isIconOnly ?? false,
    platform,
  );
}
