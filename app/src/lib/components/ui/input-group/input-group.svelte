<script lang="ts">
  import type { WithElementRef } from "bits-ui";
  import type { HTMLAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  /** The touch area a bar lays over its children would otherwise take the click meant for the field. */
  const FIELD_ABOVE_TARGET = "[&>input]:relative";

  let {
    ref = $bindable(null),
    as = "div",
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> & {
    /** A label lets a click anywhere in the group reach its field. */
    as?: "div" | "label";
  } = $props();
</script>

<svelte:element
  this={as}
  bind:this={ref}
  data-slot="input-group"
  class={cn("flex items-center", FIELD_ABOVE_TARGET, className)}
  {...restProps}
>
  {@render children?.()}
</svelte:element>
