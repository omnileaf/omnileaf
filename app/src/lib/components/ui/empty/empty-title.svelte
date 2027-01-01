<script lang="ts">
  import type { WithElementRef } from "bits-ui";
  import type { HTMLAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { emptyLook } from "./looks.ts";

  let {
    ref = $bindable(null),
    level = 2,
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> & {
    level?: 1 | 2;
  } = $props();

  const look = emptyLook(currentPlatform());
</script>

<svelte:element
  this={level === 1 ? "h1" : "h2"}
  bind:this={ref}
  tabindex={level === 1 ? -1 : undefined}
  data-slot="empty-title"
  class={cn(
    "mbs-sm font-medium tracking-tight wrap-break-word max-inline-full",
    look.title,
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</svelte:element>
