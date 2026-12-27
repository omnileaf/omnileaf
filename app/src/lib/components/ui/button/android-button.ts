import { RIPPLE } from "../ripple/press-ripple.ts";
import type { ButtonSize, ButtonVariant } from "./looks.ts";

export const ROUND_CORNER = "--button-round";

const RESTING_SHAPE = {
  small:
    "rounded-[var(--button-round,calc(var(--spacing-native-button-small)/2))]",
  regular: "rounded-[var(--button-round,calc(var(--spacing-native-button)/2))]",
  large:
    "rounded-[var(--button-round,calc(var(--spacing-native-button-large)/2))]",
} satisfies Record<ButtonSize, string>;

const PRESSED_SHAPE = {
  small: "not-disabled:not-aria-disabled:active:rounded-android-sm",
  regular: "not-disabled:not-aria-disabled:active:rounded-android-sm",
  large: "not-disabled:not-aria-disabled:active:rounded-android-md",
} satisfies Record<ButtonSize, string>;

const LABEL_ICON = {
  small:
    "[&>svg:not([data-slot=spinner])]:block-native-button-icon [&>svg:not([data-slot=spinner])]:inline-native-button-icon [&>[data-icon]:not([data-slot=spinner])]:block-native-button-icon [&>[data-icon]:not([data-slot=spinner])]:inline-native-button-icon",
  regular:
    "[&>svg:not([data-slot=spinner])]:block-native-button-icon [&>svg:not([data-slot=spinner])]:inline-native-button-icon [&>[data-icon]:not([data-slot=spinner])]:block-native-button-icon [&>[data-icon]:not([data-slot=spinner])]:inline-native-button-icon",
  large:
    "[&>svg:not([data-slot=spinner])]:block-native-button-large-icon [&>svg:not([data-slot=spinner])]:inline-native-button-large-icon [&>[data-icon]:not([data-slot=spinner])]:block-native-button-large-icon [&>[data-icon]:not([data-slot=spinner])]:inline-native-button-large-icon",
} satisfies Record<ButtonSize, string>;

const DISABLED_LABEL = "disabled:text-native-on-control-disabled";

export const ANDROID_DISABLED = {
  primary: `disabled:bg-native-control-disabled ${DISABLED_LABEL}`,
  secondary: `disabled:bg-native-control-disabled ${DISABLED_LABEL}`,
  outline: `disabled:inset-ring-native-control-disabled ${DISABLED_LABEL}`,
  plain: DISABLED_LABEL,
  link: DISABLED_LABEL,
  destructive: DISABLED_LABEL,
} satisfies Record<ButtonVariant, string>;

const FOCUSED_LAYER = {
  primary:
    "not-disabled:not-aria-disabled:focus-visible:tint-native-button-primary-pressed",
  secondary:
    "not-disabled:not-aria-disabled:focus-visible:tint-native-button-secondary-pressed",
  outline:
    "not-disabled:not-aria-disabled:focus-visible:tint-native-button-outline-pressed",
  plain:
    "not-disabled:not-aria-disabled:focus-visible:tint-native-button-plain-pressed",
  link: "not-disabled:not-aria-disabled:focus-visible:tint-native-button-plain-pressed",
  destructive:
    "not-disabled:not-aria-disabled:focus-visible:tint-native-button-destructive-pressed",
} satisfies Record<ButtonVariant, string>;

const FOCUSED_STANDARD_ICON_LAYER =
  "not-disabled:not-aria-disabled:focus-visible:tint-native-icon-button-plain-pressed";

export function isStandardIconButton(
  variant: ButtonVariant,
  isIconOnly: boolean,
): boolean {
  return isIconOnly && (variant === "plain" || variant === "link");
}

export function androidButtonStates(
  variant: ButtonVariant,
  size: ButtonSize,
  isIconOnly: boolean,
): string {
  const icon = isIconOnly ? "" : LABEL_ICON[size];
  const focusedLayer = isStandardIconButton(variant, isIconOnly)
    ? FOCUSED_STANDARD_ICON_LAYER
    : FOCUSED_LAYER[variant];
  return `${RIPPLE} transition-shape ${RESTING_SHAPE[size]} ${PRESSED_SHAPE[size]} ${ANDROID_DISABLED[variant]} ${focusedLayer} ${icon}`;
}

export const ANDROID_PHONE_OPEN_MENU_BUTTON =
  "aria-expanded:rounded-android-sm aria-expanded:tint-native-icon-button-plain-pressed";
