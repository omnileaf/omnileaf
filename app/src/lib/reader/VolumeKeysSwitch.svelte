<script lang="ts">
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { ReaderSettings } from "./reader-settings.svelte.ts";
  import type { SheetSwitchRowLook } from "./sheet-switch-row-look.ts";
  import SheetSwitchRow from "./SheetSwitchRow.svelte";
  import { hasVolumeKeys } from "./volume-keys.ts";

  let {
    settings,
    look,
  }: { settings: ReaderSettings; look: SheetSwitchRowLook } = $props();
</script>

{#if hasVolumeKeys(currentPlatform())}
  <SheetSwitchRow
    label={m.reader_volume_keys()}
    line={m.reader_volume_keys_help()}
    isOn={settings.look.turnsPagesWithVolumeKeys}
    {look}
    onToggle={(isOn: boolean) => {
      settings.change("turnsPagesWithVolumeKeys", isOn);
    }}
  />
{/if}
