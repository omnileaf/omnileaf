<script lang="ts">
  import type { WithElementRef } from "bits-ui";
  import type { HTMLAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  import { windowsKeyHint } from "./looks.ts";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> = $props();
</script>

<kbd
  bind:this={ref}
  data-slot="kbd"
  class={cn(
    "inline-block shrink-0 rounded-badge bg-key px-key-inline py-2xs text-center font-ui text-caption font-medium text-on-key shadow-key min-inline-key linux:rounded-tile",
    windowsKeyHint(className),
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</kbd>
