<script lang="ts">
  import { ChevronRight, ExternalLink } from "@lucide/svelte";

  import {
    ROW_FOCUS_RING,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { commands } from "#lib/ipc/bindings.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { contrastChoice } from "#lib/page/contrast-choice.svelte.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { phoneOrTablet } from "#lib/page/this-device.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { IOS_PRESSED_ROW, IOS_ROW } from "#lib/settings/ios-group-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import { openSettingsOrWarn } from "#lib/settings/open-settings.ts";
  import RowLead from "#lib/settings/RowLead.svelte";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";
  import SettingWords from "#lib/settings/SettingWords.svelte";

  import { boldTextChoice } from "./bold-text-choice.svelte.ts";
  import { LONG_PRESS_NAMES, TEXT_SIZE_NAMES } from "./choice-names.ts";
  import { MotionChoice } from "./motion-choice.svelte.ts";
  import { solidReaderBars } from "./solid-reader-bars.svelte.ts";
  import {
    TEXT_SIZES,
    type TextSize,
    textSizeChoice,
  } from "./text-size-choice.svelte.ts";
  import {
    LONG_PRESSES,
    type LongPressLength,
    touchChoices,
  } from "./touch-choices.svelte.ts";

  const ICON_SIZE = 22;
  const CHEVRON_SIZE = 18;
  const SEGMENTS_ROW = "flex flex-col gap-lg p-lg";

  const motion = new MotionChoice();
  const notices = getNotices();
  const pageId = $props.id();
  const textSizeId = `${pageId}-text-size`;
  const longPressId = `${pageId}-long-press`;

  function openSystemSettings(): Promise<void> {
    return openSettingsOrWarn(
      commands.openSystemSettings,
      notices,
      m.permissions_open_failed(),
    );
  }
</script>

<div class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm">
  <IosGroup heading={m.accessibility_text()}>
    <div class={SEGMENTS_ROW}>
      <SettingWords
        id={textSizeId}
        label={m.accessibility_text_size()}
        description={phoneOrTablet(
          m.accessibility_text_size_help_iphone,
          m.accessibility_text_size_help_ipad,
        )}
      />
      <SegmentedControl
        options={TEXT_SIZES}
        labels={TEXT_SIZE_NAMES}
        chosen={textSizeChoice.size}
        labelledBy="{textSizeId}-label"
        describedBy="{textSizeId}-description"
        isFullWidth
        onChoose={(size: TextSize) => {
          textSizeChoice.choose(size);
        }}
      />
    </div>
    <SettingSwitch
      label={m.accessibility_bold_text()}
      description={phoneOrTablet(
        m.accessibility_bold_text_help_iphone,
        m.accessibility_bold_text_help_ipad,
      )}
      isOn={boldTextChoice.isBold}
      onToggle={() => {
        boldTextChoice.choose(!boldTextChoice.isBold);
      }}
    />
  </IosGroup>
  <IosGroup heading={m.accessibility_motion_and_contrast()}>
    <SettingSwitch
      label={m.accessibility_reduce_motion()}
      description={phoneOrTablet(
        m.accessibility_reduce_motion_help_iphone,
        m.accessibility_reduce_motion_help_ipad,
      )}
      isOn={motion.isReduced}
      disabled={motion.isHeldBySystem}
      onToggle={() => {
        motion.toggle();
      }}
    />
    <SettingSwitch
      label={m.accessibility_solid_reader_bars()}
      description={phoneOrTablet(
        m.accessibility_solid_reader_bars_help_iphone,
        m.accessibility_solid_reader_bars_help_ipad,
      )}
      isOn={solidReaderBars.isChosen}
      onToggle={() => {
        solidReaderBars.choose(!solidReaderBars.isChosen);
      }}
    />
    <SettingSwitch
      label={m.accessibility_higher_contrast()}
      description={phoneOrTablet(
        m.accessibility_higher_contrast_help_iphone,
        m.accessibility_higher_contrast_help_ipad,
      )}
      isOn={contrastChoice.isHigher}
      onToggle={() => {
        contrastChoice.choose(!contrastChoice.isHigher);
      }}
    />
  </IosGroup>
  <IosGroup heading={m.accessibility_touch()}>
    <SettingSwitch
      label={m.accessibility_larger_tap_targets()}
      isOn={touchChoices.hasLargerTargets}
      onToggle={() => {
        touchChoices.chooseLargerTargets(!touchChoices.hasLargerTargets);
      }}
    />
    <div class={SEGMENTS_ROW}>
      <SettingWords
        id={longPressId}
        label={m.accessibility_long_press()}
        description={undefined}
      />
      <SegmentedControl
        options={LONG_PRESSES}
        labels={LONG_PRESS_NAMES}
        chosen={touchChoices.longPress}
        labelledBy="{longPressId}-label"
        isFullWidth
        onChoose={(length: LongPressLength) => {
          touchChoices.chooseLongPress(length);
        }}
      />
    </div>
  </IosGroup>
  <IosGroup>
    <button
      type="button"
      class={[
        "flex items-center text-start inline-full",
        IOS_ROW,
        IOS_PRESSED_ROW,
        ROW_FOCUS_RING,
      ]}
      onclick={openSystemSettings}
    >
      <RowLead
        icon={ExternalLink}
        iconName="external-link"
        size={ICON_SIZE}
        tile=""
      />
      <span class={["flex-1 min-inline-none", ROW_TITLE_TYPE]}>
        {m.accessibility_open_ios_settings()}
      </span>
      <ChevronRight
        size={CHEVRON_SIZE}
        aria-hidden="true"
        class="shrink-0 text-muted rtl:-scale-x-100"
      />
    </button>
  </IosGroup>
</div>
