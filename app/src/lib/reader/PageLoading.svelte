<script lang="ts">
  import { ActivityIndicator } from "#lib/components/ui/activity-indicator/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { LoadingIndicator } from "#lib/components/ui/loading-indicator/index.ts";
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { type PageSurface, SURFACE_THEMES } from "./page-surface.ts";

  const ACTIVITY_SIZE = 35;
  const SPINNER_SIZE = 20;
  const INDICATOR_SIZE = 48;
  const TODAYS_LOOK = {
    isOnSurface: false,
    indicator: "spinner",
    gap: "gap-sm",
    label: "text-small text-muted",
  };
  const ANDROID_PHONE_LOOK = {
    isOnSurface: true,
    indicator: "loading",
    gap: "gap-lg",
    label: "text-small text-foreground",
  };
  const IPHONE_LOOK = {
    isOnSurface: true,
    indicator: "activity",
    gap: "gap-md",
    label: `${ROW_SUBTITLE_TYPE} text-muted`,
  };
  const PHONE_LOOKS = { android: ANDROID_PHONE_LOOK, ios: IPHONE_LOOK };

  let { label, surface }: { label: string; surface: PageSurface } = $props();

  const width = lookWidth();
  const phone = $derived(phoneOf(currentPlatform(), width.current));
  const look = $derived(phone === undefined ? TODAYS_LOOK : PHONE_LOOKS[phone]);
</script>

<div
  data-theme={look.isOnSurface ? SURFACE_THEMES[surface] : undefined}
  class={["flex flex-col items-center text-center", look.gap]}
>
  {#if look.indicator === "loading"}
    <LoadingIndicator size={INDICATOR_SIZE} />
  {:else if look.indicator === "activity"}
    <ActivityIndicator size={ACTIVITY_SIZE} class="text-muted" />
  {:else}
    <Spinner size={SPINNER_SIZE} class="text-muted" />
  {/if}
  <p class={look.label}>{label}</p>
</div>
