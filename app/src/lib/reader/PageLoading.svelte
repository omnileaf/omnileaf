<script lang="ts">
  import { LoadingIndicator } from "#lib/components/ui/loading-indicator/index.ts";
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { type PageSurface, SURFACE_THEMES } from "./page-surface.ts";

  const SPINNER_SIZE = 20;
  const INDICATOR_SIZE = 48;
  const TODAYS_LOOK = {
    isOnSurface: false,
    hasIndicator: false,
    gap: "gap-sm",
    label: "text-muted",
  };
  const ANDROID_PHONE_LOOK = {
    isOnSurface: true,
    hasIndicator: true,
    gap: "gap-lg",
    label: "text-foreground",
  };

  let { label, surface }: { label: string; surface: PageSurface } = $props();

  const width = new WindowWidth();
  const look = $derived(
    phoneOf(currentPlatform(), width.current) === "android"
      ? ANDROID_PHONE_LOOK
      : TODAYS_LOOK,
  );
</script>

<div
  data-theme={look.isOnSurface ? SURFACE_THEMES[surface] : undefined}
  class={["flex flex-col items-center text-center", look.gap]}
>
  {#if look.hasIndicator}
    <LoadingIndicator size={INDICATOR_SIZE} />
  {:else}
    <Spinner size={SPINNER_SIZE} class="text-muted" />
  {/if}
  <p class={["text-small", look.label]}>{label}</p>
</div>
