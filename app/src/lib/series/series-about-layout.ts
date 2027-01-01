const ABOUT_GAP = "gap-xl expanded:gap-native-series-gap";

export const ABOUT_STACK = `flex flex-col ${ABOUT_GAP}`;

export const ABOUT_COLUMN = `${ABOUT_STACK} @series-split:shrink-0 @series-split:inline-native-series-aside`;

export const ABOUT_SUMMARY_AND_DETAILS = `flex flex-col ${ABOUT_GAP} android:max-medium:gap-md`;

export const ABOUT_HEAD =
  "flex flex-col items-center gap-native-series-gap text-center expanded:items-start expanded:text-start android:max-medium:flex-row android:max-medium:items-start android:max-medium:text-start ipad-upright:flex-row ipad-upright:gap-series-upright-gap ipad-upright:text-start ipad-upright:items-stretch";

export const ABOUT_HEAD_AND_CONTINUE = "flex flex-col gap-lg";

export const ABOUT_COVER =
  "aspect-cover shrink-0 inline-series-cover expanded:inline-native-series-cover-wide android:max-medium:inline-native-series-hero-cover android:rounded-native-cover ipad-upright:inline-series-cover-upright ipad-upright:self-start";

export const ABOUT_LINES =
  "flex flex-col items-center gap-xs max-inline-full expanded:items-start expanded:gap-native-series-lines-gap android:max-medium:min-inline-none android:max-medium:flex-1 android:max-medium:items-start android:max-medium:pbs-xs ipad-upright:min-inline-none ipad-upright:flex-1 ipad-upright:items-start ipad-upright:justify-end";

export const ABOUT_TITLE =
  "line-clamp-3 wrap-anywhere text-native-series-title/native-series-title font-bold tracking-native-series-title text-balance expanded:text-pretty android:max-medium:mbe-xs android:text-native-page-title/native-page-title android:font-native-page-title android:tracking-native-page-title ipad-upright:text-heading";

export const NOT_CONNECTED_META =
  "android:flex android:flex-wrap android:items-center android:gap-x-xs";

export const ABOUT_META =
  "text-native-series-meta/native-series-meta text-muted android:text-native-row-subtitle";

export const ABOUT_TAG =
  "android:rounded-native-segment android:border-0 android:inset-ring android:inset-ring-native-button-outline-edge android:px-lg android:text-native-button/native-button android:font-native-button android:tracking-native-button android:text-foreground android:min-block-native-button-small ios:rounded-full ios:border-0 ios:bg-native-button-secondary ios:px-md ios:py-none ios:text-native-row-subtitle ios:font-regular ios:text-foreground ios:block-native-button-small";

export const ABOUT_TAG_LINK =
  "android:flex android:native-target android:after:absolute android:after:inset-x-none android:after:-inset-bs-xs android:after:-inset-be-xs android:after:z-touch-target ios:flex ios:native-target ios:after:absolute ios:after:inset-x-none ios:after:inset-bs-none ios:after:inset-be-none ios:after:z-touch-target";

/** The one style Android's section titles share, whether a card or the page holds the section. */
export const ANDROID_SECTION_TITLE =
  "android:text-native-books-heading/native-books-heading android:font-native-books-heading android:tracking-native-books-heading";

export const ANDROID_WIDE_CARD =
  "android:border-0 android:bg-chip! android:shadow-none";

export const ABOUT_DETAILS_CARD =
  "android:max-medium:-ms-page-start android:max-medium:-me-page-end android:max-medium:rounded-none android:max-medium:border-0 android:max-medium:bg-transparent! android:max-medium:p-none android:max-medium:shadow-none";
