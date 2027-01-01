import type { Platform } from "#lib/ipc/bindings.ts";

export interface ToastLook {
  readonly card: string;
  readonly oneLineCard: string;
  readonly tallCard: string;
  readonly oneLineWords: string;
  readonly icon: string;
  readonly title: string;
  readonly body: string;
  readonly action: string;
  readonly warningAction: string;
  readonly putsWarningActionUnderWords: boolean;
}

const WARNING_ACTION =
  "bg-on-warning px-lg text-label font-medium text-warning-soft min-block-touch-target desktop:rounded-toast-action desktop:px-toast-action desktop:text-caption desktop:min-block-xl";

const TODAYS_LOOK: ToastLook = {
  card: "",
  oneLineCard: "",
  tallCard: "",
  oneLineWords: "",
  icon: "",
  title: "",
  body: "",
  action: "",
  warningAction: WARNING_ACTION,
  putsWarningActionUnderWords: true,
};

const NATIVE_ACTION =
  "max-medium:native-target max-medium:rounded-full max-medium:border-0 max-medium:bg-native-notice-action max-medium:px-native-notice-action-inline max-medium:text-native-notice-label max-medium:leading-native-notice-label max-medium:font-native-notice-label max-medium:tracking-native-notice-label max-medium:text-native-on-notice-action max-medium:min-block-native-notice-action";

const NATIVE_LOOK: ToastLook = {
  card: "max-medium:border-0 max-medium:bg-native-notice max-medium:ps-native-notice-start max-medium:pe-native-notice-end max-medium:text-native-on-notice max-medium:shadow-native-notice-lift max-medium:min-block-native-notice",
  oneLineCard:
    "max-medium:rounded-native-notice max-medium:py-native-notice-block max-medium:data-action-under-words:rounded-native-notice-tall max-medium:data-action-under-words:py-native-notice-tall-block",
  tallCard:
    "max-medium:rounded-native-notice-tall max-medium:py-native-notice-tall-block",
  oneLineWords: "max-medium:py-native-notice-one-line-words-block",
  icon: "",
  title:
    "max-medium:text-native-notice-title max-medium:leading-native-notice-title max-medium:font-native-notice-title max-medium:tracking-native-notice-title",
  body: "max-medium:text-native-notice-body max-medium:leading-native-notice-body max-medium:font-native-notice-body max-medium:tracking-native-notice-body max-medium:text-native-on-notice",
  action: NATIVE_ACTION,
  warningAction: `${WARNING_ACTION} ${NATIVE_ACTION}`,
  putsWarningActionUnderWords: true,
};

/** The snackbar's type, colours and buttons, the same in every Android window. */
const ANDROID_ACTION =
  "native-target rounded-full border-0 bg-native-notice-action px-native-notice-action-inline text-native-notice-label leading-native-notice-label font-native-notice-label tracking-native-notice-label text-native-on-notice-action min-block-native-notice-action hover:tint-hover hover:opacity-100 active:tint-pressed active:opacity-100";

const ANDROID_LOOK: ToastLook = {
  card: "border-0 bg-native-notice ps-native-notice-start pe-native-notice-end text-native-on-notice shadow-native-notice-lift min-block-native-notice",
  oneLineCard: "",
  tallCard: "",
  oneLineWords: "",
  icon: "hidden",
  title:
    "text-native-notice-title leading-native-notice-title font-native-notice-title tracking-native-notice-title",
  body: "text-native-notice-body leading-native-notice-body font-native-notice-body tracking-native-notice-body text-native-on-notice",
  action: ANDROID_ACTION,
  warningAction: `${WARNING_ACTION} ${ANDROID_ACTION}`,
  putsWarningActionUnderWords: true,
};

const TOAST_LOOKS = {
  ios: {
    ...NATIVE_LOOK,
    card: `${NATIVE_LOOK.card} max-medium:backdrop-blur-glass max-medium:backdrop-saturate-180`,
  },
  android: ANDROID_LOOK,
  linux: { ...TODAYS_LOOK, card: "linux:p-lg" },
  macos: TODAYS_LOOK,
  windows: { ...TODAYS_LOOK, putsWarningActionUnderWords: false },
} satisfies Record<Platform, ToastLook>;

export function toastLook(platform: Platform): ToastLook {
  return TOAST_LOOKS[platform];
}

const SNACKBAR_DISMISS =
  "shrink-0 opacity-100 block-pointer-target inline-pointer-target before:block-touch-target before:inline-touch-target";

export const SNACKBAR = {
  row: {
    card: "items-center gap-xs rounded-native-notice",
    words: "py-native-notice-tall-block",
    dismiss: SNACKBAR_DISMISS,
  },
  stacked: {
    card: "flex-wrap items-start gap-x-xs gap-y-none rounded-native-notice",
    words: "pbs-native-notice-tall-block pbe-xs",
    dismiss: `${SNACKBAR_DISMISS} self-start mbs-xs`,
  },
  wordsBeforeDismiss: "pe-xs",
  stackedActions: "flex basis-full justify-end pbe-xs",
} as const;
