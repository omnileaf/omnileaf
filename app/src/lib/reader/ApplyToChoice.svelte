<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";

  import type {
    ReaderSettings,
    SettingsScope,
  } from "./reader-settings.svelte.ts";
  import SettingChoice from "./SettingChoice.svelte";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";

  let {
    settings,
    seriesTitle,
    control,
    helper,
    rowClass,
  }: {
    settings: ReaderSettings;
    seriesTitle: string;
    control: SettingChoiceControl;
    helper: string;
    rowClass?: string | undefined;
  } = $props();
</script>

<SettingChoice
  isStacked
  class={rowClass}
  {control}
  label={m.reader_apply_to()}
  choices={[
    { value: "series", label: m.reader_this_series() },
    { value: "all", label: m.reader_all_series() },
  ]}
  chosen={settings.scope}
  onChoose={(scope: SettingsScope) => {
    settings.applyTo(scope);
  }}
  note={settings.scope === "series"
    ? m.reader_applies_to_series({ series: seriesTitle })
    : undefined}
  noteClass={`${helper} expanded:hidden`}
/>
