import type { Platform } from "#lib/ipc/bindings.ts";

import { RIPPLE } from "./ripple/press-ripple.ts";

export interface MenuLook {
  readonly surface: string;
  readonly item: string;
  readonly leadingIcon: string;
  readonly leadingIconInk: string;
  readonly dangerItem: string;
  readonly chosenItem: string;
  readonly check: string;
  readonly uncheckedCheck: string;
  readonly rule: string;
}

const TODAYS_LOOK: MenuLook = {
  surface: "",
  item: "",
  leadingIcon: "",
  leadingIconInk: "",
  dangerItem: "",
  chosenItem: "",
  check: "",
  uncheckedCheck: "",
  rule: "",
};

const NATIVE_SURFACE =
  "max-medium:rounded-native-menu max-medium:border-0 max-medium:bg-native-menu max-medium:px-native-menu-inline max-medium:py-native-menu-block max-medium:text-native-on-menu max-medium:shadow-native-menu-lift";

const NATIVE_LOOK: MenuLook = {
  surface: NATIVE_SURFACE,
  item: "max-medium:rounded-native-menu-item max-medium:px-native-menu-item-inline max-medium:text-native-row-title max-medium:leading-native-row-title max-medium:font-native-row-title max-medium:tracking-native-row-title max-medium:min-block-native-menu-item max-medium:first:rounded-t-native-menu-item-end max-medium:last:rounded-b-native-menu-item-end max-medium:[[role=separator]+&]:rounded-t-native-menu-item-end max-medium:[&:has(+[role=separator])]:rounded-b-native-menu-item-end max-medium:data-highlighted:bg-native-row-pressed max-medium:data-highlighted:text-native-on-menu",
  leadingIcon: "",
  leadingIconInk: "",
  dangerItem:
    "max-medium:text-native-on-button-destructive max-medium:data-highlighted:text-native-on-button-destructive",
  chosenItem:
    "max-medium:data-[state=checked]:rounded-native-menu-item-end max-medium:data-[state=checked]:bg-native-menu-chosen max-medium:data-[state=checked]:text-native-on-menu-chosen max-medium:data-[state=checked]:data-highlighted:tint-native-row-pressed",
  check: "max-medium:order-first",
  uncheckedCheck: "",
  rule: "max-medium:mx-native-menu-rule-inline max-medium:my-native-menu-rule-block max-medium:border-native-menu-rule",
};

const WINDOWS_LOOK: MenuLook = {
  surface:
    "rounded-native-menu border-native-menu-edge bg-native-menu px-native-menu-inline py-native-menu-block text-native-on-menu shadow-native-menu-lift",
  item: "mx-xs my-2xs gap-md rounded-native-menu-item px-native-menu-item-inline font-regular text-native-on-menu min-block-native-menu-item active:bg-native-row-pressed data-disabled:text-native-on-menu-disabled data-disabled:[&>[data-slot=kbd]]:text-native-on-menu-disabled data-highlighted:bg-native-menu-item-hover data-highlighted:text-native-on-menu [&>[data-slot=kbd]]:ms-auto [&>[data-slot=kbd]]:ps-xl",
  leadingIcon: "",
  leadingIconInk: "",
  dangerItem: "text-native-on-menu data-highlighted:text-native-on-menu",
  chosenItem: "",
  check: "order-first",
  uncheckedCheck: "",
  rule: "mx-native-menu-rule-inline my-native-menu-rule-block border-native-menu-rule",
};

const MENU_LOOKS = {
  ios: {
    ...NATIVE_LOOK,
    surface: `${NATIVE_SURFACE} max-medium:inset-ring max-medium:inset-ring-glass-edge max-medium:backdrop-saturate-120`,
    item: `${NATIVE_LOOK.item} data-disabled:text-native-on-menu-disabled aria-disabled:text-native-on-menu-disabled`,
    chosenItem: `${NATIVE_LOOK.chosenItem} data-disabled:data-[state=checked]:text-native-on-menu-disabled`,
  },
  android: {
    ...NATIVE_LOOK,
    item: `${RIPPLE} ${NATIVE_LOOK.item} max-medium:gap-md max-medium:data-disabled:text-native-on-control-disabled`,
    leadingIcon:
      "max-medium:[&>:is(svg,[data-icon]):first-child]:block-native-menu-icon max-medium:[&>:is(svg,[data-icon]):first-child]:inline-native-menu-icon max-medium:[[role=menu]:has([role=menuitem]>:is(svg,[data-icon]):first-child)_&:not(:has(>:is(svg,[data-icon]):first-child))]:ps-[calc(var(--spacing-native-menu-item-inline)+var(--spacing-native-menu-icon)+var(--spacing-md))]",
    leadingIconInk:
      "max-medium:[&>:is(svg,[data-icon]):first-child]:text-muted max-medium:data-disabled:[&>:is(svg,[data-icon]):first-child]:text-native-on-control-disabled",
    chosenItem: `${NATIVE_LOOK.chosenItem} medium:data-[state=checked]:bg-native-menu-chosen medium:data-[state=checked]:text-native-on-menu-chosen medium:data-[state=checked]:data-highlighted:tint-native-row-pressed`,
    check: `${NATIVE_LOOK.check} max-medium:block-native-menu-icon max-medium:inline-native-menu-icon`,
    uncheckedCheck: "max-medium:hidden",
  },
  linux: TODAYS_LOOK,
  macos: TODAYS_LOOK,
  windows: WINDOWS_LOOK,
} satisfies Record<Platform, MenuLook>;

export function menuLook(platform: Platform): MenuLook {
  return MENU_LOOKS[platform];
}
