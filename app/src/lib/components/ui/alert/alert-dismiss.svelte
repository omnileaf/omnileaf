<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  const ICON_SIZE = 16;

  let {
    label,
    onDismiss,
    class: className,
  }: {
    label: string;
    onDismiss: () => void;
    class?: ClassValue | undefined;
  } = $props();

  const platform = currentPlatform();
  const isWindows = platform === "windows";
  const isAndroid = platform === "android";
</script>

{#if isWindows}
  <Button
    variant="plain"
    iconOnly
    {label}
    class={cn(
      "absolute inset-e-native-info-bar-close-inset inset-bs-native-info-bar-close-inset block-native-info-bar-close inline-native-info-bar-close",
      className,
    )}
    onclick={onDismiss}
  >
    <X size={ICON_SIZE} aria-hidden="true" />
  </Button>
{:else}
  <Tooltip
    {label}
    type="button"
    data-alert-dismiss
    aria-label={label}
    onclick={onDismiss}
    class={cn(
      "isolate col-start-3 row-start-1 -my-sm -me-sm flex shrink-0 items-center justify-center self-start rounded-full opacity-70 transition-control block-touch-target inline-touch-target before:absolute before:z-behind before:rounded-full before:transition-control before:block-pointer-target before:inline-pointer-target hover:opacity-100 hover:before:bg-hover focus-visible:focus-ring active:opacity-100 active:before:bg-pressed android:absolute android:inset-e-xs android:inset-bs-xs android:m-none android:block-native-button android:inline-native-button desktop:-my-xs desktop:-me-xs desktop:block-dismiss desktop:inline-dismiss",
      className,
    )}
  >
    {#if isAndroid}
      <Icon name="x" class="relative" />
    {:else}
      <X size={ICON_SIZE} class="relative" />
    {/if}
  </Tooltip>
{/if}
