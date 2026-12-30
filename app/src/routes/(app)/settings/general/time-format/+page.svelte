<script lang="ts">
  import {
    getTimeFormatSetting,
    TIME_FORMATS,
    type TimeFormat,
  } from "#lib/general/time-format.svelte.ts";
  import ChoicePage from "#lib/settings/ChoicePage.svelte";
  import { m } from "#lib/paraglide/messages.js";

  const timeFormat = getTimeFormatSetting();
</script>

<ChoicePage
  title={m.general_time_format()}
  parent={{ route: "/(app)/settings/general", title: m.general_title() }}
  options={TIME_FORMATS}
  labels={timeFormat.labels}
  chosen={timeFormat.choice}
  onChoose={(choice: TimeFormat) => {
    timeFormat.choose(choice);
  }}
/>
