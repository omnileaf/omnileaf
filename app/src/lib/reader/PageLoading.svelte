<script lang="ts">
  import { ActivityIndicator } from "#lib/components/ui/activity-indicator/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { LoadingIndicator } from "#lib/components/ui/loading-indicator/index.ts";
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import { emptyPageWidth } from "#lib/page/action-group.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { type PageSurface, SURFACE_THEMES } from "./page-surface.ts";

  const ACTIVITY_SIZE = 35;
  const SPINNER_SIZE = 20;
  const INDICATOR_SIZE = 48;
  const TODAYS_LOOK = {
    indicator: "spinner",
    gap: "gap-sm",
    label: "text-small text-muted",
  };
  const ANDROID_LOOK = {
    indicator: "loading",
    gap: "gap-lg",
    label: "text-small text-foreground",
  };
  const IPHONE_LOOK = {
    indicator: "activity",
    gap: "gap-md",
    label: `${ROW_SUBTITLE_TYPE} text-muted`,
  };
  const PHONE_LOOKS = { android: ANDROID_LOOK, ios: IPHONE_LOOK };

  let {
    label,
    surface,
    class: className = "",
  }: { label: string; surface: PageSurface; class?: string } = $props();

  const width = lookWidth();
  const platform = currentPlatform();
  const phone = $derived(
    platform === "android"
      ? platform
      : phoneOf(platform, emptyPageWidth(platform, width.current)),
  );
  const look = $derived(phone === undefined ? TODAYS_LOOK : PHONE_LOOKS[phone]);
</script>

<div
  data-theme={SURFACE_THEMES[surface]}
  class={["flex flex-col items-center text-center", look.gap, className]}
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
