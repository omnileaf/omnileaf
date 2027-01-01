<script lang="ts">
  import type { LucideIcon } from "@lucide/svelte";

  import { Icon as KitIcon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { TextScale } from "#lib/page/text-scale.svelte.ts";

  import { usesSetupPages } from "./setup-pages.ts";

  let {
    icon: Icon,
    androidIcon,
    iosIcon,
  }: {
    icon: LucideIcon;
    androidIcon?: IconName;
    iosIcon?: IconName;
  } = $props();

  const isSetupPage = usesSetupPages(currentPlatform());
  const isIos = currentPlatform() === "ios";
  const isAndroid = currentPlatform() === "android";
  const iosPhone = new IosPhone();
  const textScale = new TextScale();
</script>

{#if isIos && iosIcon !== undefined}
  {#if !iosPhone.isOn || !textScale.isLarge}
    <KitIcon
      name={iosIcon}
      class="mbe-icon-gap text-accent block-step-glyph-phone inline-step-glyph-phone"
    />
  {/if}
{:else}
  <span
    aria-hidden="true"
    class={[
      "flex items-center justify-center",
      isSetupPage
        ? "pbe-xs text-windows-accent block-setup-hero-icon inline-setup-hero-icon"
        : "rounded-full bg-step-tint text-accent block-step-badge inline-step-badge android:rounded-none android:bg-transparent android:text-native-on-button-plain android:block-android-hero-icon android:inline-android-hero-icon",
    ]}
  >
    {#if androidIcon !== undefined && isAndroid}
      <KitIcon
        name={androidIcon}
        class="block-android-hero-icon inline-android-hero-icon"
      />
    {:else}
      <Icon
        class={isSetupPage
          ? "block-setup-hero-icon inline-setup-hero-icon"
          : "block-step-badge-icon inline-step-badge-icon android:block-android-hero-icon android:inline-android-hero-icon"}
      />
    {/if}
  </span>
{/if}
