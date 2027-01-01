<script lang="ts">
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import SettingSelect from "#lib/settings/SettingSelect.svelte";

  import { RESCAN_SCHEDULE_NAMES, RESCAN_SCHEDULES } from "./rescan-schedules";
  import type { ScheduledRescansSetting } from "./scheduled-rescans.svelte.ts";

  let {
    schedule,
    platform,
  }: { schedule: ScheduledRescansSetting; platform: Platform } = $props();
</script>

<SettingSelect
  label={m.library_rescan_schedule_title()}
  options={RESCAN_SCHEDULES.map((value) => ({
    value,
    label: RESCAN_SCHEDULE_NAMES[value](),
  }))}
  value={schedule.isOnFor(platform) ? "everyDay" : "off"}
  onChoose={(value: string) => {
    schedule.turn(value === "everyDay");
  }}
/>
