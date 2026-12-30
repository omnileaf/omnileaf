<script lang="ts">
  import type { Snippet } from "svelte";

  import { currentPlatform } from "#lib/page/platform.ts";

  import { usesSetupPages } from "./setup-pages.ts";

  const SCALES = {
    welcome: "text-welcome-title",
    step: "text-headline",
  } as const;

  let {
    scale = "step",
    badge,
    children,
    lead,
  }: {
    scale?: keyof typeof SCALES;
    badge: Snippet;
    children: Snippet;
    lead?: Snippet;
  } = $props();

  const isSetupPage = usesSetupPages(currentPlatform());
</script>

<div
  data-step-intro
  class={[
    "flex flex-col",
    isSetupPage
      ? "items-start gap-sm"
      : "gap-step-intro text-center android:gap-lg",
  ]}
>
  <div class={["flex", !isSetupPage && "justify-center"]}>
    {@render badge()}
  </div>
  <h1
    tabindex="-1"
    class={isSetupPage
      ? "text-welcome-title font-semibold"
      : [
          "font-bold tracking-tight android:font-regular",
          SCALES[scale],
          "android:text-native-first-launch-title/native-first-launch-title android:font-native-first-launch-title android:tracking-native-first-launch-title",
        ]}
  >
    {@render children()}
  </h1>
  {#if lead !== undefined}
    <p
      class={[
        "text-muted",
        isSetupPage ? "text-label" : "text-step-body",
        "android:self-center android:text-native-first-launch-lede/native-first-launch-lede android:font-native-first-launch-lede android:tracking-native-first-launch-lede android:max-inline-first-launch-lede android:medium:max-inline-first-launch-lede-wide",
      ]}
    >
      {@render lead()}
    </p>
  {/if}
</div>
