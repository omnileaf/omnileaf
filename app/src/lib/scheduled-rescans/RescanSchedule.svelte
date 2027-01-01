<script lang="ts">
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemContent,
    ItemDescription,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import ChoiceDialog from "#lib/settings/ChoiceDialog.svelte";

  import {
    RESCAN_SCHEDULE_NAMES,
    RESCAN_SCHEDULES,
    type RescanScheduleName,
  } from "./rescan-schedules";
  import type { ScheduledRescansSetting } from "./scheduled-rescans.svelte.ts";

  let {
    schedule,
    platform,
  }: { schedule: ScheduledRescansSetting; platform: Platform } = $props();

  let isOpen = $state(false);

  const chosen: RescanScheduleName = $derived(
    schedule.isOnFor(platform) ? "everyDay" : "off",
  );
</script>

<Item look="row">
  {#snippet child({ props })}
    <button
      {...props}
      type="button"
      aria-haspopup="dialog"
      onclick={() => {
        isOpen = true;
      }}
    >
      <Icon name="refresh-cw" class="shrink-0 text-muted" />
      <ItemContent>
        <ItemTitle>{m.library_rescan_schedule_title()}</ItemTitle>
        <ItemDescription>{RESCAN_SCHEDULE_NAMES[chosen]()}</ItemDescription>
      </ItemContent>
    </button>
  {/snippet}
</Item>
<ChoiceDialog
  {isOpen}
  title={m.library_rescan_schedule_title()}
  choices={RESCAN_SCHEDULES.map((value) => ({
    value,
    label: RESCAN_SCHEDULE_NAMES[value](),
  }))}
  {chosen}
  onChoose={(value: RescanScheduleName) => {
    schedule.turn(value === "everyDay");
  }}
  onClose={() => {
    isOpen = false;
  }}
/>
