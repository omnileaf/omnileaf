<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";
  import { getSkipUpNextSetting } from "#lib/up-next/skip-up-next.svelte.ts";

  import type { SheetSwitchRowLook } from "./sheet-switch-row-look.ts";
  import SheetSwitchRow from "./SheetSwitchRow.svelte";

  let { look }: { look: SheetSwitchRowLook } = $props();

  const skipUpNext = getSkipUpNextSetting();
</script>

<SheetSwitchRow
  label={m.reading_skip_up_next()}
  line={m.reading_skip_up_next_help()}
  isOn={skipUpNext.isOn}
  {look}
  onToggle={(isOn: boolean) => {
    skipUpNext.turn(isOn);
  }}
/>
