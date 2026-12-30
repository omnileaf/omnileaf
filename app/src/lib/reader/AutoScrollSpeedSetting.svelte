<script lang="ts">
  import { SETTING_LABEL } from "./sheet-row-look.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    type ReaderSettings,
    SCREENS_PER_MINUTE,
    type SettingsScope,
  } from "./reader-settings.svelte.ts";
  import SettingChoice from "./SettingChoice.svelte";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import SettingSlider from "./SettingSlider.svelte";
  import { IPHONE_SHEET_ACTION } from "./iphone-sheet-look.ts";
  import { type SliderLayout, sliderLayoutLook } from "./slider-layout.ts";

  let {
    settings,
    seriesTitle,
    control,
    sliders,
    helper,
  }: {
    settings: ReaderSettings;
    seriesTitle: string;
    control: SettingChoiceControl;
    sliders: SliderLayout;
    helper: string;
  } = $props();

  const id = $props.id();
  const look = $derived(sliderLayoutLook(sliders));

  const range = {
    slowest: SCREENS_PER_MINUTE.slowest,
    fastest: SCREENS_PER_MINUTE.fastest,
  };
</script>

<div class={look.row}>
  <p id="{id}-rate" class={sliders === "atRowEnd" ? look.label : SETTING_LABEL}>
    {m.reader_auto_scroll_rate_value({ count: settings.speed })}
  </p>
  <SettingSlider
    labelledBy="{id}-rate"
    class={look.control}
    min={SCREENS_PER_MINUTE.slowest}
    max={SCREENS_PER_MINUTE.fastest}
    step={SCREENS_PER_MINUTE.step}
    value={settings.speed}
    onChange={(screens: number) => {
      settings.changeSpeed(screens);
    }}
  />
</div>
<SettingChoice
  isStacked
  {control}
  label={m.reader_save_speed_for()}
  choices={[
    { value: "series", label: m.reader_this_series() },
    { value: "all", label: m.reader_all_series() },
  ]}
  chosen={settings.speedSavedFor}
  onChoose={(scope: SettingsScope) => {
    settings.saveSpeedFor(scope);
  }}
>
  <p class={helper}>
    {settings.speedSavedFor === "series"
      ? m.reader_speed_saved_for_series({ series: seriesTitle, ...range })
      : m.reader_speed_saved_for_all(range)}
  </p>
</SettingChoice>
<Button
  type="button"
  variant="plain"
  class={control === "segments"
    ? IPHONE_SHEET_ACTION
    : "self-start android:max-medium:mbs-setting-grid-pad"}
  onclick={() => {
    settings.useDefaultSpeed();
  }}
>
  {m.reader_use_default_speed({ count: settings.defaultSpeed })}
</Button>
