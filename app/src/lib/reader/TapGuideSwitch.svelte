<script lang="ts">
  import type { ComponentProps } from "svelte";

  import { m } from "#lib/paraglide/messages.js";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import { readerHints } from "./reader-hints.svelte.ts";

  let look: Pick<
    ComponentProps<typeof SettingSwitch>,
    "bleeds" | "class"
  > = $props();

  const hints = readerHints();
</script>

<SettingSwitch
  {...look}
  label={m.reading_tap_guide()}
  isOn={hints.showsTapGuide}
  onToggle={() => {
    hints.turnTapGuide(!hints.showsTapGuide);
  }}
/>
