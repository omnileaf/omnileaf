<script lang="ts">
  import { Tooltip } from "./index.ts";
  import { letTooltipsWait } from "./tooltips-wait.ts";

  let {
    isWaiting,
    onclick,
  }: {
    isWaiting: boolean;
    onclick: () => void;
  } = $props();

  letTooltipsWait(() => isWaiting);
</script>

<button type="button">Before</button>
<Tooltip label="Rescan" aria-label="Rescan Sample Comics" {onclick}>R</Tooltip>
