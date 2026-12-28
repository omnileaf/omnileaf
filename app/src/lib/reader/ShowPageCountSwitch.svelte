<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";

  import type { ReaderSettings } from "./reader-settings.svelte.ts";
  import type { SheetSwitchRowLook } from "./sheet-switch-row-look.ts";
  import SheetSwitchRow from "./SheetSwitchRow.svelte";

  let {
    settings,
    look,
  }: { settings: ReaderSettings; look: SheetSwitchRowLook } = $props();
</script>

<SheetSwitchRow
  label={m.reader_show_page_count()}
  isOn={settings.look.showsPageCount}
  {look}
  onToggle={(isOn: boolean) => {
    settings.change("showsPageCount", isOn);
  }}
/>
