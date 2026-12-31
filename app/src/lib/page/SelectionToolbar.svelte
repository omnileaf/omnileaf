<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import { Card } from "#lib/components/ui/card/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  let {
    label,
    count,
    countRoom,
    children,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLDivElement> & {
    label: string;
    count: string;
    countRoom?: string | undefined;
    children: Snippet;
  } = $props();

  const hasRuleAfterCount = currentPlatform() === "linux";
</script>

<Card
  {...rest}
  role="group"
  aria-label={label}
  class={[
    "sticky inset-be-lg flex items-center gap-2xs self-center p-xs shadow-popover ios:rounded-full ios:border-transparent ios:bg-native-glass ios:shadow-native-shadow-glass ios:backdrop-blur-native-glass macos:rounded-full macos:border-transparent macos:bg-native-glass macos:shadow-native-shadow-glass macos:backdrop-blur-native-glass linux:shadow-popover",
    className,
  ]}
>
  <span
    class="relative me-xs rounded-control bg-accent-soft px-sm text-detail font-bold whitespace-nowrap tabular-nums linux:text-small linux:font-semibold desktop:bg-transparent"
  >
    {#if countRoom === undefined}
      {count}
    {:else}
      <span
        aria-hidden="true"
        data-label={countRoom}
        class="invisible measured-label"
      ></span>
      <span class="absolute inset-none truncate px-sm">{count}</span>
    {/if}
  </span>
  {#if hasRuleAfterCount}
    <span aria-hidden="true" class="me-xs self-stretch border-s border-border"
    ></span>
  {/if}
  {@render children()}
</Card>
