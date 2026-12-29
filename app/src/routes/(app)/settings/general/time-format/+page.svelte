<script lang="ts">
  import {
    getTimeFormatSetting,
    TIME_FORMATS,
    type TimeFormat,
  } from "#lib/general/time-format.svelte.ts";
  import ChoiceList from "#lib/settings/ChoiceList.svelte";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import { m } from "#lib/paraglide/messages.js";

  const timeFormat = getTimeFormatSetting();
</script>

<GroupedGround>
  <SectionHeading
    title={m.general_time_format()}
    parent={{ route: "/(app)/settings/general", title: m.general_title() }}
  />
  <div class="mbs-pane-gap flex flex-col gap-sm ios:max-medium:mbs-sm">
    <ChoiceList
      options={TIME_FORMATS}
      labels={timeFormat.labels}
      chosen={timeFormat.choice}
      onChoose={(choice: TimeFormat) => {
        timeFormat.choose(choice);
      }}
      label={m.general_time_format()}
    />
  </div>
</GroupedGround>
