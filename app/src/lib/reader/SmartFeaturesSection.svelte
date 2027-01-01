<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
    ROW_FOCUS_RING,
  } from "#lib/components/ui/item/looks.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    FLUSH_BLEED,
    FLUSH_LIST_HEADING,
  } from "#lib/settings/android-flush-look.ts";
  import {
    IOS_GROUP_HEADING,
    IOS_PLATE,
    IOS_PRESSED_ROW,
    IOS_ROW,
    IOS_TWO_LINE_ROW,
  } from "#lib/settings/ios-group-look.ts";
  import {
    DISABLED_ICON,
    DISABLED_ROW,
    LINUX_GROUP_HEADING,
    LINUX_SETTING_LINE,
    LINUX_SETTING_NAME,
    TINTED,
  } from "#lib/settings/setting-row-look.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import {
    IOS_SHEET_NOTE,
    SETTING_LABEL,
    SHEET_ROW,
    SHEET_ROW_HEADING,
    SHEET_ROW_ICON_SIZE,
  } from "./sheet-row-look.ts";
  import {
    ANDROID_SHEET_SWITCH_ROW,
    type SheetSwitchRowLook,
    TODAYS_SWITCH_ROW,
  } from "./sheet-switch-row-look.ts";
  import {
    IPHONE_SHEET_CARD,
    IPHONE_SHEET_HEADING,
    IPHONE_SHEET_SWITCH_ROW,
  } from "./iphone-sheet-look.ts";
  import SheetSwitchRow from "./SheetSwitchRow.svelte";
  import {
    getSmartFeatures,
    type SmartFeature,
  } from "./smart-features.svelte.ts";

  type HeadingLevel = "h2" | "h3";
  type Size = "small" | "regular" | "flat" | "cards";

  let {
    heading,
    size = "small",
    class: className,
  }: { heading: HeadingLevel; size?: Size; class?: ClassValue } = $props();

  type Look = Record<
    "section" | "heading" | "rows" | "label" | "description",
    string
  >;

  const ROW =
    "flex items-center py-setting-grid-pad text-start min-block-setting-grid-row focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  const FLUSH_ACTION_ROW = `${FLUSH_BLEED} flex items-center gap-lg ps-lg pe-xl py-sm text-start text-body min-block-native-row`;

  const SHEET_ACTION_ROW = `${SHEET_ROW} text-start ${ROW_FOCUS_RING}`;

  const LOOKS = {
    small: {
      section: "gap-sm",
      heading: "text-small font-semibold",
      rows: "divide-y divide-border",
      label: SETTING_LABEL,
      description: `text-caption text-muted ${IOS_SHEET_NOTE}`,
    },
    regular: {
      section: "gap-sm linux:gap-none",
      heading: `font-semibold ${LINUX_GROUP_HEADING}`,
      rows: "divide-y divide-border",
      label: `font-medium expanded:font-semibold ${LINUX_SETTING_NAME} ${IOS_ROW_TITLE_TYPE}`,
      description: `text-detail text-muted ${LINUX_SETTING_LINE} ${IOS_ROW_SUBTITLE_TYPE}`,
    },
    flat: {
      section: "",
      heading: SHEET_ROW_HEADING,
      rows: "",
      label: ANDROID_SHEET_SWITCH_ROW.label,
      description: ANDROID_SHEET_SWITCH_ROW.line,
    },
    cards: {
      section: "",
      heading: IPHONE_SHEET_HEADING,
      rows: IPHONE_SHEET_CARD,
      label: IPHONE_SHEET_SWITCH_ROW.label,
      description: IPHONE_SHEET_SWITCH_ROW.line,
    },
  } satisfies Record<Size, Look>;

  const SWITCH_ROWS = {
    small: TODAYS_SWITCH_ROW,
    regular: {
      ...TODAYS_SWITCH_ROW,
      words: `${TODAYS_SWITCH_ROW.words} linux:gap-xs`,
      label: LOOKS.regular.label,
      line: LOOKS.regular.description,
    },
    flat: ANDROID_SHEET_SWITCH_ROW,
    cards: IPHONE_SHEET_SWITCH_ROW,
  } satisfies Record<Size, SheetSwitchRowLook>;

  const IOS_GROUP_LOOK = {
    section: "gap-sm",
    heading: IOS_GROUP_HEADING,
    rows: IOS_PLATE,
    label: IOS_ROW_TITLE_TYPE,
    description: "",
  } satisfies Look;

  const IOS_GROUP_SWITCH_ROW: SheetSwitchRowLook = {
    row: `flex items-center text-start ${IOS_ROW} ${ROW_FOCUS_RING}`,
    words: "flex flex-1 flex-col min-inline-none",
    label: IOS_ROW_TITLE_TYPE,
    line: `text-muted ${IOS_ROW_SUBTITLE_TYPE}`,
    disabledRow: "text-muted",
    disabledWords: "",
  };

  const FLUSH_LOOK = {
    section: "",
    heading: FLUSH_LIST_HEADING,
    rows: "",
    label: "tracking-native-row-title",
    description: "",
  } satisfies Look;

  const platform = currentPlatform();
  const isIos = platform === "ios";
  const android = androidListLook();
  const isIosGroup = $derived(isIos && size === "regular");
  const isFlush = $derived(android.isOn && size === "regular");
  const look = $derived(
    isIosGroup ? IOS_GROUP_LOOK : isFlush ? FLUSH_LOOK : LOOKS[size],
  );

  const features = getSmartFeatures();
  const id = $props.id();
  const offersTurnAllOff = !isPointer(platform);
  const allOff = $derived(features.areAllOff);
  const fadesWhenOff = $derived(isFlush || size === "flat");
  const iosColour = $derived(allOff ? "text-faint" : "text-accent");
  const allOffColour = $derived(
    isIos ? iosColour : allOff && !fadesWhenOff && "text-muted",
  );
  const allOffRow = $derived(
    isFlush
      ? [FLUSH_ACTION_ROW, !allOff && TINTED, ROW_FOCUS_RING]
      : size === "flat"
        ? [SHEET_ACTION_ROW, allOffColour]
        : size === "cards"
          ? [
              IPHONE_SHEET_SWITCH_ROW.row,
              allOff ? "text-faint" : "text-native-on-button-plain",
            ]
          : isIosGroup
            ? [
                "flex items-center text-start inline-full",
                IOS_ROW,
                ROW_FOCUS_RING,
                !allOff && IOS_PRESSED_ROW,
                allOffColour,
              ]
            : [ROW, "inline-full", "gap-md", allOffColour],
  );
  const fade = $derived(allOff && fadesWhenOff && DISABLED_ROW);
  const iconFade = $derived(allOff && fadesWhenOff && DISABLED_ICON);
  const allOffIcon = $derived([
    !isIos && size !== "flat" && "text-muted",
    iconFade,
  ]);
  const allOffLabel = $derived(["flex-1 min-inline-none", look.label, fade]);

  function iosSwitchRow(line: string | undefined): SheetSwitchRowLook {
    return line === undefined
      ? IOS_GROUP_SWITCH_ROW
      : {
          ...IOS_GROUP_SWITCH_ROW,
          row: `${IOS_GROUP_SWITCH_ROW.row} ${IOS_TWO_LINE_ROW}`,
        };
  }

  function turnAllOff(): void {
    if (!allOff) {
      features.turnAllOff();
    }
  }

  const rows = $derived([
    {
      feature: "choosesReadingMode",
      label: m.reader_choose_mode(),
      description: m.reader_choose_mode_help(),
      isOn: features.choosesReadingMode,
      isDisabled: false,
    },
    {
      feature: "learnsReadingSpeed",
      label: m.reader_learn_speed(),
      description: m.reader_learn_speed_help(),
      isOn: features.learnsReadingSpeed,
      isDisabled: false,
    },
    {
      feature: "showsTimeLeft",
      label: m.reader_show_time_left(),
      description: features.learnsReadingSpeed
        ? m.reader_show_time_left_help()
        : m.reader_needs_learn_speed(),
      isOn: features.showsTimeLeft,
      isDisabled: !features.learnsReadingSpeed,
    },
    {
      feature: "showsBookSummary",
      label: m.reader_book_summary(),
      description: m.reader_book_summary_help(),
      isOn: features.showsBookSummary,
      isDisabled: false,
    },
    {
      feature: "autoScrollsAtMyPace",
      label: m.reader_auto_scroll_pace(),
      description: features.learnsReadingSpeed
        ? undefined
        : m.reader_needs_learn_speed(),
      isOn: features.autoScrollsAtMyPace,
      isDisabled: !features.learnsReadingSpeed,
    },
    {
      feature: "showsPagePreviews",
      label: m.reader_page_previews(),
      description: undefined,
      isOn: features.showsPagePreviews,
      isDisabled: false,
    },
  ] satisfies {
    feature: SmartFeature;
    label: string;
    description: string | undefined;
    isOn: boolean;
    isDisabled: boolean;
  }[]);
</script>

<section
  data-settings-group
  aria-labelledby="{id}-title"
  class={["flex flex-col", look.section, className]}
>
  <svelte:element this={heading} id="{id}-title" class={look.heading}>
    {m.reader_smart_features()}
  </svelte:element>
  <div class={["flex flex-col", look.rows]}>
    {#each rows as { feature, label, description, isOn, isDisabled } (feature)}
      {#if isFlush}
        <SettingSwitch
          {label}
          {description}
          {isOn}
          onToggle={() => {
            features.turn(feature, !isOn);
          }}
          disabled={isDisabled}
          bleeds
        />
      {:else}
        <SheetSwitchRow
          {label}
          line={description}
          {isOn}
          disabled={isDisabled}
          look={isIosGroup ? iosSwitchRow(description) : SWITCH_ROWS[size]}
          onToggle={(turnedOn: boolean) => {
            features.turn(feature, turnedOn);
          }}
        />
      {/if}
    {/each}
    {#if offersTurnAllOff}
      <button
        type="button"
        class={allOffRow}
        aria-disabled={allOff || undefined}
        onclick={turnAllOff}
      >
        <span
          class={[
            "flex shrink-0 justify-center",
            isIos && "inline-native-row-lead",
            size === "flat" && "order-last",
          ]}
        >
          <Icon
            name="power"
            size={size === "flat" ? SHEET_ROW_ICON_SIZE : undefined}
            class={allOffIcon}
          />
        </span>
        <span class={allOffLabel}>
          {allOff ? m.reader_smart_features_all_off() : m.reader_turn_all_off()}
        </span>
      </button>
    {/if}
  </div>
</section>
