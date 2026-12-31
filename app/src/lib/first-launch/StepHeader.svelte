<script lang="ts">
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";

  import { usesSetupPages } from "./setup-pages.ts";

  const SCALES = {
    welcome: "text-welcome-title",
    step: "text-headline",
  } as const;

  const IOS_PHONE_LOOKS = {
    welcome: {
      intro: "gap-md",
      title:
        "text-first-launch-welcome-phone/native-large-title font-native-large-title tracking-native-large-title",
    },
    step: {
      intro: "gap-step-intro pbe-xs pbs-sm",
      title:
        "text-native-first-launch-title/native-first-launch-title font-native-first-launch-title tracking-native-first-launch-title",
    },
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
  const iosPhone = new IosPhone();
  const textScale = new TextScale();
</script>

{#if iosPhone.isOn}
  {const look = $derived(IOS_PHONE_LOOKS[scale])}
  <div
    data-step-intro
    class={cn(
      "flex flex-col items-center text-center",
      look.intro,
      !textScale.isLarge && "px-lg",
    )}
  >
    {@render badge()}
    <h1
      tabindex="-1"
      class={["text-balance wrap-break-word max-inline-full", look.title]}
    >
      {@render children()}
    </h1>
    {#if lead !== undefined}
      <p
        class="text-native-first-launch-lede/native-first-launch-lede font-native-first-launch-lede tracking-native-first-launch-lede text-pretty wrap-break-word text-muted max-inline-full"
      >
        {@render lead()}
      </p>
    {/if}
  </div>
{:else}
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
{/if}
