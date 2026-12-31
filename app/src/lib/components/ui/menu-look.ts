import type { Platform } from "#lib/ipc/bindings.ts";

import { ROW_FOCUS_RING } from "./item/looks.ts";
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
  readonly dropDownSurface: string;
  readonly dropDownUncheckedCheck: string;
  readonly dropDownItem: string;
  /** Sets a name's own lines closer together than two rows, so two wrapped names still read as two. */
  readonly dropDownName: string;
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
  dropDownSurface: "",
  dropDownUncheckedCheck: "",
  dropDownItem: "",
  dropDownName: "truncate",
};

const IOS_LOOK: MenuLook = {
  ...TODAYS_LOOK,
  surface:
    "max-medium:rounded-native-menu max-medium:border-0 max-medium:bg-native-menu max-medium:px-native-menu-inline max-medium:py-native-menu-block max-medium:text-native-on-menu max-medium:shadow-native-menu-lift max-medium:inset-ring max-medium:inset-ring-glass-edge max-medium:backdrop-saturate-120",
  item: "max-medium:gap-lg max-medium:rounded-native-menu-item max-medium:px-native-menu-item-inline max-medium:text-native-row-title max-medium:leading-native-row-title max-medium:font-native-row-title max-medium:tracking-native-row-title max-medium:min-block-native-menu-item max-medium:first:rounded-t-native-menu-item-end max-medium:last:rounded-b-native-menu-item-end max-medium:[[role=separator]+&]:rounded-t-native-menu-item-end max-medium:[&:has(+[role=separator])]:rounded-b-native-menu-item-end max-medium:data-highlighted:bg-native-row-pressed max-medium:data-highlighted:text-native-on-menu data-disabled:text-native-on-menu-disabled aria-disabled:text-native-on-menu-disabled",
  leadingIcon:
    "max-medium:[&>:is(svg,[data-icon]):first-child]:block-ios-small-icon max-medium:[&>:is(svg,[data-icon]):first-child]:inline-ios-small-icon",
  dangerItem:
    "max-medium:text-native-on-button-destructive max-medium:data-highlighted:text-native-on-button-destructive",
  chosenItem:
    "max-medium:data-[state=checked]:rounded-native-menu-item-end max-medium:data-[state=checked]:bg-native-menu-chosen max-medium:data-[state=checked]:text-native-on-menu-chosen max-medium:data-[state=checked]:data-highlighted:tint-native-row-pressed data-disabled:data-[state=checked]:text-native-on-menu-disabled",
  check:
    "max-medium:order-first max-medium:block-ios-small-icon max-medium:inline-ios-small-icon",
  rule: "max-medium:mx-native-menu-rule-inline max-medium:my-native-menu-rule-block max-medium:border-native-menu-rule",
};

const ANDROID_LOOK: MenuLook = {
  surface:
    "rounded-native-menu border-0 bg-native-menu px-native-menu-inline py-native-menu-block text-native-on-menu shadow-native-menu-lift",
  item: `${RIPPLE} ${ROW_FOCUS_RING} focus-visible:outline-solid gap-md rounded-native-menu-item px-native-menu-item-inline text-native-row-title leading-native-row-title font-native-row-title tracking-native-row-title min-block-native-menu-item first:rounded-t-native-menu-item-end last:rounded-b-native-menu-item-end data-disabled:text-native-on-control-disabled data-highlighted:bg-native-row-pressed data-highlighted:text-native-on-menu [&:has(+[role=separator])]:rounded-b-native-menu-item-end [[role=separator]+&]:rounded-t-native-menu-item-end`,
  leadingIcon:
    "[&>:is(svg,[data-icon]):first-child]:block-native-menu-icon [&>:is(svg,[data-icon]):first-child]:inline-native-menu-icon [[role=menu]:has([role=menuitem]>:is(svg,[data-icon]):first-child)_&:not(:has(>:is(svg,[data-icon]):first-child))]:ps-[calc(var(--spacing-native-menu-item-inline)+var(--spacing-native-menu-icon)+var(--spacing-md))]",
  leadingIconInk:
    "[&>:is(svg,[data-icon]):first-child]:text-muted data-disabled:[&>:is(svg,[data-icon]):first-child]:text-native-on-control-disabled",
  dangerItem:
    "text-native-on-button-destructive data-highlighted:text-native-on-button-destructive",
  chosenItem:
    "data-[state=checked]:rounded-native-menu-item-end data-[state=checked]:bg-native-menu-chosen data-[state=checked]:text-native-on-menu-chosen data-[state=checked]:data-highlighted:tint-native-row-pressed",
  check: "order-first block-native-menu-icon inline-native-menu-icon",
  uncheckedCheck: "hidden",
  rule: "mx-native-menu-rule-inline my-native-menu-rule-block border-native-menu-rule",
  dropDownSurface: "medium:border medium:border-border",
  dropDownUncheckedCheck: "max-medium:hidden",
  dropDownItem: "shrink-0 py-2xs",
  dropDownName: "line-clamp-2 py-2xs leading-drop-down-name wrap-break-word",
};

const WINDOWS_LOOK: MenuLook = {
  ...TODAYS_LOOK,
  surface:
    "rounded-native-menu border-native-menu-edge bg-native-menu px-native-menu-inline py-native-menu-block text-native-on-menu shadow-native-menu-lift",
  item: "mx-xs my-2xs gap-md rounded-native-menu-item px-native-menu-item-inline font-regular text-native-on-menu min-block-native-menu-item active:bg-native-row-pressed data-disabled:text-native-on-menu-disabled data-disabled:[&>[data-slot=kbd]]:text-native-on-menu-disabled data-highlighted:bg-native-menu-item-hover data-highlighted:text-native-on-menu [&>[data-slot=kbd]]:ms-auto [&>[data-slot=kbd]]:ps-xl",
  dangerItem: "text-native-on-menu data-highlighted:text-native-on-menu",
  check: "order-first",
  rule: "mx-native-menu-rule-inline my-native-menu-rule-block border-native-menu-rule",
};

const MENU_LOOKS = {
  ios: IOS_LOOK,
  android: ANDROID_LOOK,
  linux: TODAYS_LOOK,
  macos: TODAYS_LOOK,
  windows: WINDOWS_LOOK,
} satisfies Record<Platform, MenuLook>;

export function menuLook(platform: Platform): MenuLook {
  return MENU_LOOKS[platform];
}
