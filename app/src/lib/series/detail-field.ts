const MACOS_FIELD_LOOK =
  "rounded-native-button border-0 bg-native-field-fill px-sm text-native-button/native-button font-native-button text-foreground shadow-native-field-rim caret-accent placeholder:text-native-field-placeholder focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(--focus-ring-offset) focus-visible:outline-(--focus-ring-color) more-contrast:focus-visible:shadow-[0_0_0_1px_var(--native-color-focus-ring-inner)] more-contrast:focus-visible:outline-offset-1";

export const MACOS_ONE_LINE_FIELD = `col-start-2 ${MACOS_FIELD_LOOK} py-xs min-block-native-button`;

export const MACOS_TALL_FIELD = `col-start-2 ${MACOS_FIELD_LOOK} py-native-text-field-block-tall min-block-native-text-field-tall`;

export const MACOS_TYPING_FIELD = `${MACOS_FIELD_LOOK} flex-none block-native-button`;

export const MACOS_DETAIL_NOTE =
  "text-native-sheet-text leading-native-sheet-text text-muted";

export const MACOS_LINK =
  "rounded-native-link text-native-on-button-link underline-offset-2 hover:underline active:underline focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-3 focus-visible:outline-(--focus-ring-color)";

export const ANDROID_DETAIL_UNDO =
  "native-target flex shrink-0 items-center justify-center rounded-full text-muted transition-control block-native-button inline-native-button hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent active:bg-pressed";

export const ANDROID_EDITED_CHIP = "py-xs text-muted tracking-native-row-title";
