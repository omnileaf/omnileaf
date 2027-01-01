<script lang="ts">
  import type { WithElementRef } from "bits-ui";
  import type { HTMLAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { CARD_PLATE } from "#lib/page/plates.ts";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
  bind:this={ref}
  data-slot="card"
  class={cn(
    "rounded-shadcn-card border border-border bg-card text-foreground linux:border-0 linux:shadow-card-rest",
    CARD_PLATE,
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</div>
