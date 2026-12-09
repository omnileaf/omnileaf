<script lang="ts">
  import { Tooltip } from "./index.ts";

  let {
    label,
    keys = [],
    onclick,
    onpointerup,
    class: className,
  }: {
    label: string | undefined;
    keys?: readonly string[];
    onclick: () => void;
    onpointerup?: (() => void) | undefined;
    class?: string | undefined;
  } = $props();
</script>

<Tooltip
  {label}
  {keys}
  aria-label="Rescan Sample Comics"
  {onclick}
  {onpointerup}
  class={className}
>
  R
</Tooltip>
