<script lang="ts">
  import type { WithElementRef } from "bits-ui";
  import type { HTMLAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import Card from "./card.svelte";

  const TALL_FROM_ROWS = 8;

  let {
    rows,
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    rows: number;
  } = $props();

  const isLinux = currentPlatform() === "linux";
  const isTall = $derived(rows >= TALL_FROM_ROWS);
</script>

{#if isLinux}
  <div class="relative isolate">
    {#if isTall}
      <div aria-hidden="true" class="tall-card-shadow"></div>
    {/if}
    <Card
      class={cn(className, isTall && "linux:shadow-card-ring")}
      {...restProps}
    >
      {@render children?.()}
    </Card>
  </div>
{:else}
  <Card class={className} {...restProps}>
    {@render children?.()}
  </Card>
{/if}
