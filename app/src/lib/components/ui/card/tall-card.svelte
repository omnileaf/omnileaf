<script lang="ts">
  import type { WithElementRef } from "bits-ui";
  import type { HTMLAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  import Card from "./card.svelte";
  import TallCardShadow from "./tall-card-shadow.svelte";

  let {
    rows,
    class: className,
    children: content,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    rows: number;
  } = $props();
</script>

<TallCardShadow {rows}>
  {#snippet children(shadow: string)}
    <Card class={cn(className, shadow)} {...restProps}>
      {@render content?.()}
    </Card>
  {/snippet}
</TallCardShadow>
