<script lang="ts">
  import { Tooltip } from "./index.ts";
  import SharedTooltips from "./SharedTooltips.svelte";

  let { onclick }: { onclick: () => void } = $props();
</script>

<SharedTooltips isShared>
  <Tooltip label="Rescan" aria-label="Rescan Sample Comics" {onclick}>
    R
  </Tooltip>
  <Tooltip label="Remove" aria-label="Remove Sample Comics" onclick={() => {}}>
    X
  </Tooltip>
</SharedTooltips>
